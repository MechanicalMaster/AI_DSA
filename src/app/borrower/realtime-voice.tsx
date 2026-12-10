"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Keyboard, Mic, MicOff, Pause, PhoneOff, Play } from "lucide-react";
import { Button } from "../../components/ui/button";
import type { VoiceCard } from "../../domain/borrower-voice/tools";

type Phase = "idle" | "connecting" | "listening" | "thinking" | "speaking" | "paused" | "reconnecting" | "text";
type Caption = { who: "You" | "CreditOS"; text: string };
type Media = {
  peer?: RTCPeerConnection;
  microphone?: MediaStream;
  sender?: RTCRtpSender;
  capture: number;
  channel?: RTCDataChannel;
  key?: string;
  controller: AbortController;
  timer?: ReturnType<typeof setInterval>;
  active: boolean;
  text: boolean;
  paused: boolean;
  muted: boolean;
  playing: boolean;
  lastSpeechEnd?: number;
  interruptedAt?: number;
  caption: string;
  captionResponse?: string;
  revision: number;
  retried: boolean;
};
const labels: Record<Phase, string> = {
  idle: "Ready to talk", connecting: "Connecting", listening: "Listening", thinking: "Thinking",
  speaking: "Speaking", paused: "Paused", reconnecting: "Reconnecting", text: "Keyboard mode",
};

function stopMedia(media: Media) {
  media.active = false;
  media.controller.abort();
  clearInterval(media.timer);
  media.capture++;
  media.microphone?.getTracks().forEach(track => track.stop());
  media.channel?.close();
  media.peer?.close();
}

export function RealtimeVoice({ id, business, onCard, onProgress, renderCard, fallback }: {
  id: string;
  business: string;
  onCard: (card: VoiceCard) => void;
  onProgress: () => void;
  renderCard?: React.ReactNode;
  fallback?: React.ReactNode;
}) {
  const endpoint = `/api/borrower/applications/${id}/realtime`;
  const [phase, setPhase] = useState<Phase>("idle");
  const [consent, setConsent] = useState(false);
  const [muted, setMuted] = useState(false);
  const [caption, setCaption] = useState("");
  const [transcript, setTranscript] = useState<Caption[]>([]);
  const [message, setMessage] = useState("");
  const [text, setText] = useState("");
  const [active, setActive] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [latency, setLatency] = useState<{ response?: number; interrupt?: number }>({});
  const mediaRef = useRef<Media>(null);
  const retryTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const player = useRef<HTMLAudioElement>(null);
  const mounted = useRef(true);
  const [micOn, setMicOn] = useState(false);
  const callbacks = useRef({ onCard, onProgress });
  callbacks.current = { onCard, onProgress };

  async function request(payload?: object, key?: string, signal?: AbortSignal, keepalive = false) {
    const response = await fetch(endpoint, payload ? {
      method: "POST", headers: { "Content-Type": "application/json", ...(key ? { "X-Borrower-Voice": key } : {}) },
      body: JSON.stringify(payload), signal, keepalive,
    } : { headers: { "X-Borrower-Voice": key! }, signal, cache: "no-store" });
    const result = await response.json();
    if (!response.ok) throw Error(result.error?.message ?? "Voice is unavailable.");
    return result.data;
  }

  function disconnect(media: Media) {
    stopMedia(media);
    if (player.current) player.current.srcObject = null;
    if (media.key) void request({ action: "END" }, media.key, undefined, true).catch(() => {});
    if (mediaRef.current === media) mediaRef.current = null;
  }

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(retryTimer.current);
      if (mediaRef.current) disconnect(mediaRef.current);
    };
  }, [id]);

  function addCaption(who: Caption["who"], text: string) {
    if (!text.trim()) return;
    setTranscript(previous => [...previous.slice(-39), { who, text }]);
  }

  function updateAudio(media: Media) {
    if (player.current) player.current.muted = media.paused || media.text;
  }

  function openMicrophone() {
    return navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  }

  async function syncCapture(media: Media) {
    const capture = ++media.capture;
    if (media.muted || media.paused || media.text) {
      media.microphone?.getTracks().forEach(track => track.stop());
      media.microphone = undefined;
      setMicOn(false);
      await media.sender?.replaceTrack(null);
      return;
    }
    if (media.microphone || !media.sender) return;
    const microphone = await openMicrophone();
    if (!media.active || capture !== media.capture) {
      microphone.getTracks().forEach(track => track.stop());
      return;
    }
    media.microphone = microphone;
    await media.sender.replaceTrack(microphone.getAudioTracks()[0]);
    if (media.active && capture === media.capture) setMicOn(true);
  }

  function updateCapture(media: Media) {
    void syncCapture(media).catch(() => {
      if (!media.active) return;
      media.microphone?.getTracks().forEach(track => track.stop());
      media.microphone = undefined;
      media.muted = true;
      setMuted(true);
      setMicOn(false);
      setMessage("Microphone unavailable. You can switch to your keyboard.");
    });
  }

  function onRealtimeEvent(media: Media, event: MessageEvent) {
    if (!media.active) return;
    let data;
    try { data = JSON.parse(event.data); } catch { return; }
    const responseId: string | undefined = data.response_id ?? data.response?.id;
    if (responseId && responseId !== media.captionResponse && data.type.endsWith(".delta")) {
      media.captionResponse = responseId;
      media.caption = "";
    }
    switch (data.type) {
      case "input_audio_buffer.speech_started":
        if (media.text || media.paused || media.muted) return;
        if (media.playing) {
          media.interruptedAt = performance.now();
          // Provider VAD also cancels the response. Locally mute before the
          // server's buffer-cleared event so device playback cannot trail it.
          if (player.current) player.current.muted = true;

        }
        setPhase("listening");
        setCaption("");
        break;
      case "input_audio_buffer.speech_stopped":
        if (media.text || media.paused) return;
        media.lastSpeechEnd = performance.now();
        setPhase("thinking");
        break;
      case "conversation.item.input_audio_transcription.completed":
        if (typeof data.transcript === "string") addCaption("You", data.transcript);
        break;
      case "response.created":
        media.caption = "";
        if (!media.text && !media.paused) setPhase("thinking");
        break;
      case "output_audio_buffer.started":
        media.playing = true;
        updateAudio(media);
        if (media.lastSpeechEnd !== undefined) {
          const elapsed = Math.round(performance.now() - media.lastSpeechEnd);
          media.lastSpeechEnd = undefined;
          setLatency(previous => ({ ...previous, response: elapsed }));
        }
        if (!media.text && !media.paused) setPhase("speaking");
        break;
      case "output_audio_buffer.stopped":
      case "output_audio_buffer.cleared":
        if (media.interruptedAt !== undefined) {
          const elapsed = Math.round(performance.now() - media.interruptedAt);
          media.interruptedAt = undefined;
          setLatency(previous => ({ ...previous, interrupt: elapsed }));
        }
        media.playing = false;
        if (!media.text && !media.paused) setPhase("listening");
        break;
      case "response.output_audio_transcript.delta":
      case "response.output_text.delta":
        if (typeof data.delta === "string") {
          media.caption += data.delta;
          setCaption(media.caption);
        }
        break;
      case "response.output_audio_transcript.done":
      case "response.output_text.done":
        addCaption("CreditOS", typeof (data.transcript ?? data.text) === "string" ? data.transcript ?? data.text : media.caption);
        break;
      case "response.done":
        if (data.response?.status === "failed") {
          setMessage("The assistant missed that turn. Try again or use your keyboard.");
          if (!media.text && !media.paused) setPhase("listening");
        }
        break;
    }
  }

  function lost(media: Media) {
    if (!media.active) return;
    disconnect(media);
    if (!mounted.current) return;
    setActive(false);
    setMicOn(false);
    setMuted(false);
    setPhase("reconnecting");
    if (!media.retried && !media.muted && !media.paused && !media.text && navigator.onLine && document.visibilityState === "visible") {
      setMessage("Connection dropped. Reconnecting to your saved application…");
      retryTimer.current = setTimeout(() => void start(true), 900);
    } else {
      setMessage("The connection ended. Reconnect to pick up from your saved answers.");
    }
  }

  async function start(retrying = false) {
    clearTimeout(retryTimer.current);
    if (!consent || mediaRef.current) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === "undefined") {
      setPhase("text");
      setMessage("This browser can’t connect a microphone. You can continue by typing.");
      return;
    }
    setPhase(retrying ? "reconnecting" : "connecting");
    setMessage("");
    setCaption("");
    const media: Media = { controller: new AbortController(), active: true, text: false, paused: false, muted: false,
      playing: false, revision: 0, caption: "", capture: 0, retried: retrying };
    mediaRef.current = media;
    try {
      const microphone = await openMicrophone();
      if (!media.active) {
        microphone.getTracks().forEach(track => track.stop());
        return;
      }
      media.microphone = microphone;
      const peer = new RTCPeerConnection();
      media.peer = peer;
      media.sender = peer.addTrack(microphone.getAudioTracks()[0], microphone);
      setMicOn(true);
      peer.ontrack = event => {
        if (!player.current || !media.active) return;
        player.current.srcObject = event.streams[0] ?? new MediaStream([event.track]);
        void player.current.play().catch(() => setMessage("Tap Enable sound to hear your assistant."));
      };
      peer.onconnectionstatechange = () => {
        if (peer.connectionState === "failed" || peer.connectionState === "closed") lost(media);
      };
      const channel = peer.createDataChannel("oai-events");
      media.channel = channel;
      channel.onmessage = event => onRealtimeEvent(media, event);
      channel.onclose = () => lost(media);
      channel.onopen = () => {
        if (!media.active) return;
        setActive(true);
        setPhase("listening");
        void request({ action: "READY" }, media.key).catch(() => lost(media));
      };
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      const reply = await request({ action: "START", consent: "borrower-realtime-v1", sdp: offer.sdp },
        undefined, AbortSignal.any([media.controller.signal, AbortSignal.timeout(38000)]));
      media.key = reply.key;
      if (!media.active) {
        disconnect(media);
        return;
      }
      await peer.setRemoteDescription({ type: "answer", sdp: reply.sdp });
      let polling = false;
      let consecutiveFailures = 0;
      const connectedBy = Date.now() + 15_000;
      media.timer = setInterval(async () => {
        if (!media.active || polling) return;
        if (channel.readyState !== "open" && Date.now() > connectedBy) return lost(media);
        if (peer.connectionState === "disconnected" && ++consecutiveFailures >= 4) return lost(media);
        if (peer.connectionState === "disconnected") return;
        polling = true;
        try {
          const status = await request(undefined, media.key, AbortSignal.any([media.controller.signal, AbortSignal.timeout(4000)]));
          if (!media.active) return;
          if (status.revision !== media.revision) {
            media.revision = status.revision;
            if (status.card) callbacks.current.onCard(status.card);
            callbacks.current.onProgress();
          }
          consecutiveFailures = 0;
        } catch {
          if (++consecutiveFailures >= 3) lost(media);
        } finally {
          polling = false;
        }
      }, 1500);
    } catch (error) {
      if (!media.active) return;
      disconnect(media);
      setMicOn(false);
      setPhase("text");
      setMessage(error instanceof Error ? error.message : "Voice is unavailable. You can continue by typing.");
    }
  }

  function end() {
    clearTimeout(retryTimer.current);
    if (mediaRef.current) disconnect(mediaRef.current);
    setActive(false);
    setMicOn(false);
    setMuted(false);
    setPhase("idle");
    setConsent(false);
    setCaption("");
    setMessage("Voice session ended. Your saved answers are still here.");
    callbacks.current.onProgress();
  }

  function changeMode(mode: "voice" | "paused" | "text") {
    clearTimeout(retryTimer.current);
    const media = mediaRef.current;
    if (!media?.key) {
      if (media) disconnect(media);
      setMicOn(false);
      setPhase(mode === "text" ? "text" : "idle");
      return;
    }
    media.text = mode === "text";
    media.paused = mode === "paused";
    updateAudio(media);
    updateCapture(media);
    setPhase(mode === "voice" ? "listening" : mode);
    void request({ action: "PAUSE", paused: mode !== "voice" }, media.key).catch(() => lost(media));
  }

  async function sendText(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const media = mediaRef.current;
    if (!media?.key || !text.trim() || submitting) return;
    setSubmitting(true);
    try {
      await request({ action: "TEXT", text }, media.key);
      addCaption("You", text);
      setText("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The message could not be sent.");
    } finally {
      setSubmitting(false);
    }
  }

  const connecting = !active && (phase === "connecting" || phase === "reconnecting" && Boolean(mediaRef.current));
  return <section className="ux-live-voice" data-state={phase} data-response-ms={latency.response}
    data-interrupt-ms={latency.interrupt} aria-label="Conversational voice">
    <header><span>{business}</span><span className="ux-mic-state" data-live={micOn}>{micOn ? "Microphone on" : "Microphone off"}</span></header>
    <div className="ux-live-orb" aria-hidden="true"><i/><i/><i/><i/><i/></div>
    <h1>{labels[phase]}</h1>
    <p className="ux-live-caption" aria-live={phase === "text" ? "polite" : "off"}>
      {caption || (active ? "Speak naturally in Hindi, English, or both." : "Talk through your financing in Hindi, English, or Hinglish.")}
    </p>
    <audio ref={player} autoPlay playsInline />
    {active ? <>
      <div className="ux-live-actions">
        <Button type="button" variant="outline" disabled={phase === "text" || phase === "paused"} aria-pressed={muted}
          onClick={() => {
            const media = mediaRef.current;
            if (!media) return;
            media.muted = !media.muted;
            updateCapture(media);
            setMuted(media.muted);
          }}>{muted ? <MicOff aria-hidden="true"/> : <Mic aria-hidden="true"/>}{muted ? "Unmute" : "Mute"}</Button>
        <Button type="button" variant="outline" onClick={() => changeMode(phase === "text" ? "voice" : "text")}>
          <Keyboard aria-hidden="true"/>{phase === "text" ? "Use voice" : "Keyboard"}
        </Button>
        <Button type="button" variant="outline" onClick={() => changeMode(phase === "paused" ? "voice" : "paused")}>
          {phase === "paused" ? <Play aria-hidden="true"/> : <Pause aria-hidden="true"/>}{phase === "paused" ? "Resume" : "Pause"}
        </Button>
        <Button type="button" onClick={end}><PhoneOff aria-hidden="true"/> End session</Button>
      </div>
      {phase === "text" && <form onSubmit={sendText}>
        <label>Message your assistant<input required maxLength={1000} value={text} onChange={event => setText(event.target.value)} /></label>
        <Button disabled={submitting}>Send</Button>
      </form>}
    </> : <>
      <label className="check-label"><input type="checkbox" checked={consent} disabled={connecting} onChange={event => setConsent(event.target.checked)} />
        I agree to OpenAI processing my microphone audio while we talk. CreditOS saves my draft answers and keeps no audio recording or conversation transcript.
      </label>
      <div className="ux-live-actions">
        <Button disabled={!consent || connecting} onClick={() => void start(phase === "reconnecting")}>
          <Mic aria-hidden="true"/>{connecting ? "Connecting…" : phase === "reconnecting" ? "Reconnect voice" : "Start conversation"}
        </Button>
        <Button type="button" variant="outline" onClick={() => changeMode("text")}><Keyboard aria-hidden="true"/> Continue by typing</Button>
      </div>
    </>}
    <p role="status">{message}</p>
    {message.startsWith("Tap Enable sound") && <Button variant="outline" onClick={() => void player.current?.play().then(() => setMessage("")).catch(() => {})}>Enable sound</Button>}
    {transcript.length > 0 && <details className="ux-proof"><summary>Conversation captions</summary>
      <ol>{transcript.map((entry, index) => <li key={index}><strong>{entry.who}</strong> {entry.text}</li>)}</ol>
    </details>}
    {phase === "text" && !active && <div className="ux-voice-card">{fallback}</div>}
    {renderCard}
  </section>;
}
