// Quorvyn natural voice (Cloudflare Pages Function): turns text into a spoken audio clip with Google's Gemini TTS.
// Uses the same GEMINI_API_KEY as the chat. Optional: GEMINI_TTS_MODEL or GEMINI_TTS_VOICE in Cloudflare.
// Counts against the daily "voice" allowance in lib/limits.js.
import { TTS_MODELS, buildTtsPayload } from "../../lib/prompt.js";
import { identify, take, refund } from "../../lib/limits.js";

const json = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export async function onRequestPost({ request, env }) {
  const key = env.GEMINI_API_KEY;
  if (!key) return json(500, { error: "missing key" });
  let body;
  try { body = await request.json(); } catch { return json(400, { error: "bad request" }); }
  const text = typeof body.text === "string" ? body.text.trim().slice(0, 1200) : "";
  if (!text) return json(400, { error: "no text" });

  const id = await identify(request, body, env);
  const allow = await take(env, id, "voice");
  if (!allow.ok) return json(429, { error: "limit", limit: true, kind: "voice" });   // the app switches to the device voice

  const payload = JSON.stringify(buildTtsPayload(text, env.GEMINI_TTS_VOICE));
  const models = env.GEMINI_TTS_MODEL ? [env.GEMINI_TTS_MODEL] : TTS_MODELS;
  for (let i = 0; i < models.length; i++) {
    let r;
    try {
      r = await fetch(`${env.GEMINI_BASE || "https://generativelanguage.googleapis.com"}/v1beta/models/${encodeURIComponent(models[i])}:generateContent`, {
        method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key }, body: payload
      });
    } catch { await refund(env, id, "voice"); return json(502, { error: "unreachable" }); }
    // Model not available on this key: try the next one
    if ((r.status === 404 || r.status === 400) && i < models.length - 1) continue;
    if (!r.ok) { await refund(env, id, "voice"); return json(r.status === 429 ? 429 : 502, { error: r.status === 429 ? "limit" : "tts failed" }); }
    // Pass Google's answer straight through (the app turns it into sound)
    return new Response(r.body, { status: 200, headers: { "Content-Type": "application/json" } });
  }
  await refund(env, id, "voice");
  return json(502, { error: "no model" });
}

export const onRequestGet = () => json(405, { error: "Method not allowed" });
