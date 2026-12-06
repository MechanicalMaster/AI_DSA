import { hangupVoice, voiceMode } from "../../adapters/voice";
import WebSocket from "ws";
import { randomUUID } from "node:crypto";
import { transaction } from "../cam/service";
import { prompt } from "./dialogue";
import { voiceTurn } from "./service";
const sockets = new Map<string, WebSocket>();
export async function pollVoiceControllers() {
  await transaction(async (db) => {
    await db.query(
      "UPDATE leads SET status='ERROR',version=version+1 WHERE id IN (SELECT lead_id FROM voice_calls WHERE status='ACTIVE' AND (expires_at<=now() OR (controller_token IS NOT NULL AND lease_until<=now()))) AND suppressed_at IS NULL",
    );
    await db.query(
      "UPDATE voice_calls SET status='ERROR',disposition=COALESCE(disposition,'ERROR'),issue='Voice session expired or controller interrupted. Manual action required.',ended_at=now() WHERE status='ACTIVE' AND (expires_at<=now() OR (controller_token IS NOT NULL AND lease_until<=now()))",
    );
  });
  if (sockets.size >= 1 || voiceMode() !== "live") return;
  const call = await transaction(async (db) => {
    const c = (
      await db.query(
        "SELECT * FROM voice_calls WHERE mode='live' AND status='ACTIVE' AND provider_id IS NOT NULL AND controller_token IS NULL AND expires_at>now() ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1",
      )
    ).rows[0];
    if (!c) return null;
    c.controller_token = randomUUID();
    await db.query(
      "UPDATE voice_calls SET controller_token=$2,lease_until=now()+interval '30 seconds' WHERE id=$1",
      [c.id, c.controller_token],
    );
    return c;
  });
  if (!call) return;
  const socket = new WebSocket(
    "wss://api.openai.com/v1/realtime?call_id=" +
      encodeURIComponent(call.provider_id),
    {
      headers: { Authorization: "Bearer " + process.env.LLM_API_KEY },
      maxPayload: 1024 * 1024,
      handshakeTimeout: 15000,
    },
  );
  sockets.set(call.id, socket);
  let chain = Promise.resolve(),
    done = false,
    closing = false;
  const say = (text: string) =>
    socket.send(
      JSON.stringify({
        type: "response.create",
        response: {
          output_modalities: ["audio"],
          instructions:
            "Read this exact sentence aloud, without adding anything: " +
            JSON.stringify(text),
        },
      }),
    );
  const fail = async () => {
    if (closing) return;
    closing = true;
    await transaction(async (db) => {
      await db.query(
        "UPDATE leads SET status='ERROR',version=version+1 WHERE id=$1 AND status='CALLING' AND suppressed_at IS NULL",
        [call.lead_id],
      );
      await db.query(
        "UPDATE voice_calls SET status='ERROR',disposition='ERROR',ended_at=now(),issue='Voice controller closed before completion. No automatic reconnect or invitation.' WHERE id=$1 AND status='ACTIVE' AND controller_token=$2",
        [call.id, call.controller_token],
      );
    }).catch(() => {});
    await hangupVoice(call.provider_id).catch(() => {});
    socket.close();
  };
  const heartbeat = setInterval(() => {
    void transaction(async (db) => {
      const row = (
        await db.query(
          "UPDATE voice_calls SET lease_until=now()+interval '30 seconds' WHERE id=$1 AND status='ACTIVE' AND controller_token=$2 AND lease_until>now() AND expires_at>now() RETURNING id",
          [call.id, call.controller_token],
        )
      ).rows[0];
      if ((!row || voiceMode() !== "live") && !done) void fail();
    }).catch(() => {
      socket.close();
    });
  }, 10000);
  socket.on("open", () => say(prompt(call)));
  socket.on("message", (data) => {
    // Only authenticated provider events reach this handler. Browser captions have no mutation endpoint.
    chain = chain
      .then(async () => {
        const message = JSON.parse(data.toString());
        if (
          message.type ===
            "conversation.item.input_audio_transcription.completed" &&
          !done
        ) {
          const result = await voiceTurn(
            call.id,
            String(message.item_id ?? message.event_id),
            String(message.transcript),
            "provider",
            call.controller_token,
          );
          if (!result.duplicate) {
            say(result.text);
            done = result.done;
          }
        }
        if (message.type === "output_audio_buffer.stopped" && done) {
          await hangupVoice(call.provider_id).catch(() => {});
          socket.close();
        }
        if (message.type === "response.done" && done) {
          setTimeout(() => {
            void hangupVoice(call.provider_id)
              .catch(() => {})
              .finally(() => socket.close());
          }, 10000).unref();
        }
        if (message.type === "error") await fail();
      })
      .catch(() => fail());
  });
  socket.on("error", () => {
    void fail();
  });
  socket.on("close", () => {
    clearInterval(heartbeat);
    sockets.delete(call.id);
    if (!done) void fail();
  });
}
export function stopVoiceControllers() {
  for (const socket of sockets.values()) socket.close();
}
