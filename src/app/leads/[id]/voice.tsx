"use client";
import { dialogueVersion, prompt, faq } from "../../../domain/voice/dialogue";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "../../../components/ui/button";
import { Mic, PhoneOff } from "lucide-react";
export function WebCall({
  leadId,
  version,
  suppressed,
  active,
}: {
  leadId: string;
  version: number;
  suppressed: boolean;
  active: {
    id: string;
    mode: string;
    status: string;
    stage: string;
    prompt: string;
  } | null;
}) {
  const [call, setCall] = useState(active),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [line, setLine] = useState(active?.prompt ?? ""),
    [done, setDone] = useState(active?.status === "COMPLETED");
  const router = useRouter();
  const liveSeen = useRef(false);
  const pc = useRef<RTCPeerConnection | null>(null),
    stream = useRef<MediaStream | null>(null),
    audio = useRef<HTMLAudioElement | null>(null),
    timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const close = () => {
    if (timer.current) clearTimeout(timer.current);
    pc.current?.close();
    pc.current = null;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    if (audio.current) audio.current.srcObject = null;
  };
  useEffect(() => () => close(), []);
  useEffect(() => {
    if (active?.id === call?.id && active?.mode === "live")
      liveSeen.current = true;
    else if (!active && call?.mode === "live" && liveSeen.current) {
      close();
      setDone(true);
    }
  }, [active?.id, active?.status]);
  useEffect(() => {
    if (!call || done) return;
    const refresh = setInterval(() => router.refresh(), 3000);
    return () => clearInterval(refresh);
  }, [call?.id, done, router]);
  async function post(path: string, body: unknown) {
    const response = await fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
      result = await response.json();
    if (!response.ok)
      throw new Error(result.error?.message ?? "Action unavailable.");
    return result.data;
  }
  async function end(id = call?.id) {
    close();
    if (id) {
      try {
        await post("/api/voice/" + id + "/end", {});
        setDone(true);
        router.refresh();
      } catch {
        setMessage(
          "Session closed locally. Refresh to check the recorded outcome.",
        );
      }
    }
  }
  return (
    <section className="workspace-panel">
      <h2>Web voice demo</h2>
      <p>
        No telephone number is dialled. The consenting test participant speaks
        through this browser's microphone. Live audio is processed by OpenAI;
        raw audio is not stored by CreditOS. Transcript retention is requested
        separately during the conversation.
      </p>
      {!call || done ? (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            setBusy(true);
            setMessage("");
            let id: string | undefined;
            try {
              const result = await post("/api/leads/" + leadId + "/call", {
                requestId: crypto.randomUUID(),
                expectedVersion: version,
                language: form.get("language"),
                processingConsent: form.get("processingConsent") === "on",
                scriptApproved: form.get("scriptApproved") === "on",
                contactNote: String(form.get("contactNote")),
              });
              id = result.callId;
              setCall({
                id: result.callId,
                mode: result.mode,
                status: "ACTIVE",
                stage: "PERMISSION",
                prompt: "",
              });
              setDone(false);
              if (result.mode === "replay") {
                setLine(
                  form.get("language") === "hi"
                    ? "AI परिचय और अनुमति: हाँ या नहीं कहें (लिखित replay)।"
                    : "AI introduction and permission: enter yes or no (text replay).",
                );
                setMessage("Replay only — no microphone or provider session.");
                router.refresh();
                return;
              }
              stream.current = await navigator.mediaDevices.getUserMedia({
                audio: true,
              });
              const connection = new RTCPeerConnection();
              pc.current = connection;
              connection.ontrack = (e) => {
                if (audio.current) {
                  audio.current.srcObject =
                    e.streams[0] ?? new MediaStream([e.track]);
                  void audio.current
                    .play()
                    .catch(() =>
                      setMessage(
                        "Use the audio player's Play control to enable the speaker.",
                      ),
                    );
                }
              };
              for (const track of stream.current.getTracks())
                connection.addTrack(track, stream.current);
              const channel = connection.createDataChannel("oai-events");
              channel.onmessage = (e) => {
                try {
                  const event = JSON.parse(e.data);
                  if (event.type === "response.output_audio_transcript.done")
                    setLine(String(event.transcript));
                  if (event.type === "error")
                    setMessage(
                      "Provider session error. End this call and check its outcome.",
                    );
                } catch {
                  /* Ignore unsupported caption events. No client transcript mutates state. */
                }
              };
              connection.onconnectionstatechange = () => {
                if (["failed", "closed"].includes(connection.connectionState)) {
                  close();
                  setDone(true);
                  router.refresh();
                }
              };
              await connection.setLocalDescription(
                await connection.createOffer(),
              );
              if (connection.iceGatheringState !== "complete")
                await new Promise<void>((resolve, reject) => {
                  const timeout = setTimeout(
                    () => reject(new Error("Microphone connection timed out.")),
                    10000,
                  );
                  connection.addEventListener("icegatheringstatechange", () => {
                    if (connection.iceGatheringState === "complete") {
                      clearTimeout(timeout);
                      resolve();
                    }
                  });
                });
              const response = await fetch("/api/voice/" + id + "/session", {
                  method: "POST",
                  headers: { "Content-Type": "application/sdp" },
                  body: connection.localDescription!.sdp,
                }),
                body = await response.json();
              if (!response.ok)
                throw new Error(
                  body.error?.message ?? "Voice connection failed.",
                );
              await connection.setRemoteDescription({
                type: "answer",
                sdp: body.data.sdp,
              });
              setMessage(
                "Live web call connecting. Keep the worker running for the voice dialogue.",
              );
              timer.current = setTimeout(() => {
                void end(id);
              }, 240000);
              router.refresh();
            } catch (error) {
              close();
              setMessage(
                error instanceof Error
                  ? error.message
                  : "Unable to start voice.",
              );
              if (id) await end(id);
              setDone(true);
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            Conversation language
            <select name="language">
              <option value="en">English</option>
              <option value="hi">Hindi</option>
            </select>
          </label>
          <label>
            Prior contact permission source
            <textarea
              name="contactNote"
              required
              minLength={10}
              maxLength={1000}
            />
          </label>
          <label>
            <input name="processingConsent" type="checkbox" required />
            The test participant is present and explicitly agrees to this AI
            conversation and processing microphone audio.
          </label>
          <details>
            <summary>
              Review introductory script and FAQ · {dialogueVersion}
            </summary>
            {(["en", "hi"] as const).map((language) => (
              <div key={language}>
                <p>
                  {prompt({
                    stage: "PERMISSION",
                    language,
                    record_consent: false,
                    candidate_email: null,
                    confirmed_email: null,
                    invite_consent: false,
                    callback_at: null,
                    disposition: null,
                  })}
                </p>
                <p>{faq("rates and eligibility", language)}</p>
                <p>{faq("OTP", language)}</p>
                <p>{faq("who", language)}</p>
              </div>
            ))}
          </details>
          <label>
            <input type="checkbox" name="scriptApproved" required />I reviewed
            and approve this versioned introductory script and FAQ for the
            synthetic demo.
          </label>
          <Button disabled={busy || suppressed}>
            <Mic size={16} aria-hidden="true" />
            {busy ? "Starting…" : "Start web call"}
          </Button>
          {suppressed && <p>This lead opted out. Calls are suppressed.</p>}
        </form>
      ) : (
        <>
          <p>
            <strong>
              {call.mode === "replay"
                ? "Replay · no live audio"
                : "Live browser audio"}
            </strong>
          </p>
          {line && <blockquote>{line}</blockquote>}
          {call.mode === "replay" && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const form = e.currentTarget;
                setBusy(true);
                try {
                  const result = await post("/api/voice/" + call.id + "/turn", {
                    eventId: crypto.randomUUID(),
                    text: String(new FormData(form).get("text")),
                  });
                  setLine(result.text);
                  setDone(result.done);
                  form.reset();
                  router.refresh();
                } catch (error) {
                  setMessage(
                    error instanceof Error ? error.message : "Replay failed.",
                  );
                } finally {
                  setBusy(false);
                }
              }}
            >
              <label>
                Replay participant utterance
                <input name="text" required maxLength={2000} disabled={busy} />
              </label>
              <Button disabled={busy}>Send replay utterance</Button>
            </form>
          )}
          <Button variant="outline" onClick={() => end()}>
            <PhoneOff size={16} aria-hidden="true" />
            End web call
          </Button>
        </>
      )}
      {call?.mode === "live" && !done && (
        <audio
          ref={audio}
          autoPlay
          controls
          aria-label="AI voice audio"
          className="my-4 max-w-full"
        />
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
