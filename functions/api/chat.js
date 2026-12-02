// Quorvyn chat (Cloudflare Pages Function): keeps your Gemini API key secret and talks to Google's Gemini AI.
// Set GEMINI_API_KEY in Cloudflare: your Pages project > Settings > Variables and Secrets.
// Optional: GEMINI_MODEL to choose the main model. Daily allowances: lib/limits.js (needs the "DB" D1 binding).
import { buildChatRequest, allowanceKind, readChatReply } from "../../lib/prompt.js";
import { identify, take, refund, limitMessage } from "../../lib/limits.js";

// Admin pause switch (read from Firebase, cached for 30 seconds)
let FIREBASE_PROJECT = "quorvyn1";
let cfgCache = { at: 0, paused: false, msg: "" };
async function siteStatus(){
  if (Date.now() - cfgCache.at < 30000) return cfgCache;
  try {
    const r = await fetch(`https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT}/databases/(default)/documents/config/site`);
    if (r.ok) {
      const f = ((await r.json()).fields) || {};
      cfgCache = { at: Date.now(), paused: !!(f.paused && f.paused.booleanValue), msg: (f.pauseMsg && f.pauseMsg.stringValue) || "" };
    } else cfgCache = { at: Date.now(), paused: false, msg: "" };
  } catch { cfgCache.at = Date.now(); }
  return cfgCache;
}

const json = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function handle(req, env) {
  if (env.FIREBASE_PROJECT) FIREBASE_PROJECT = env.FIREBASE_PROJECT;
  const key = env.GEMINI_API_KEY;
  if (!key) return json(500, { error: "Quorvyn isn't set up yet: the API key is missing." });

  let body;
  try { body = await req.json(); } catch { return json(400, { error: "Bad request" }); }

  const st = await siteStatus();
  if (st.paused) return json(503, { error: st.msg || "Quorvyn is taking a quick break. Back soon!" });

  const built = buildChatRequest(body, env.GEMINI_MODEL);
  if (built.error) return json(built.status || 400, { error: built.error });

  // Daily allowance (admin is unlimited; chatting with people never goes through here)
  const id = await identify(req, body, env);
  const kind = allowanceKind(body);
  const allow = await take(env, id, kind);
  if (!allow.ok) return json(429, { error: limitMessage(kind, id), limit: true, kind, used: allow.used, max: allow.max, tier: id.tier });
  const usage = { kind, used: allow.used, max: allow.max };

  const call = (m) => fetch(
    `${env.GEMINI_BASE || "https://generativelanguage.googleapis.com"}/v1beta/models/${encodeURIComponent(m)}:generateContent`,
    { method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key }, body: built.payload, signal: AbortSignal.timeout(30000) }
  );
  // Try each model; if Google is overloaded (5xx/timeout) wait a moment and retry; skip models that are
  // out of free quota (429) or not available on this key (404/400).
  let models = built.models, errs = [];
  const started = Date.now();
  try {
    for (let round = 0; round < 3 && models.length; round++) {
      if (round) await sleep(1500 * round);
      const next = [];
      for (const m of models) {
        if (Date.now() - started > 45000) break;
        let r, data;
        try { r = await call(m); data = await r.json().catch(() => ({})); }
        catch { errs.push(m + ": timeout"); next.push(m); continue; }
        if (r.ok) return json(200, { ...readChatReply(data), usage });
        console.error("Gemini API error", m, r.status, JSON.stringify(data).slice(0, 300));
        const raw = JSON.stringify(data);
        errs.push(`${m}: ${r.status}${/PerDay/i.test(raw) ? " perday" : ""}`);
        if (r.status >= 500) next.push(m);
      }
      models = next;
    }
  } catch (e) { console.error(e); }
  await refund(env, id, kind);   // a failed reply doesn't use up the allowance
  if (errs.length && errs.every(e => / 429/.test(e)))
    return json(429, { error: errs.some(e => /perday/.test(e)) ? "Quorvyn has used up today's free AI for everyone. It resets at 3 AM Eastern, or add your own free Gemini key in Settings to keep going." : "Quorvyn is getting a lot of messages right now. Wait about 30 seconds and try again." });
  if (errs.some(e => / 5\d\d|timeout/.test(e)))
    return json(503, { busy: true, error: "Google's AI is very busy right now. Please try again in a minute." });
  return json(502, { error: "Quorvyn couldn't reply just now. Please try again." });
}

// Cloudflare Pages Functions: this file answers requests to /api/chat
export const onRequestPost = ({ request, env }) => handle(request, env);
export const onRequestGet = () => json(405, { error: "Method not allowed" });
