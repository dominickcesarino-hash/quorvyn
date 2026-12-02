// Daily AI allowances for Quorvyn (messages with other people never count; they don't use the AI).
// Counts live in a free Cloudflare D1 database bound to the Pages project as "DB".
// Change the numbers here to give people more or less.

export const LIMITS = {
  guest:  { chat: 15, extra: 5,  voice: 5  },  // not signed in (counted per device)
  member: { chat: 40, extra: 20, voice: 20 }   // signed in (counted per account, on every device)
};
// Extra cap per network for guests, so clearing the browser over and over doesn't give unlimited AI.
// Generous because a whole school or office can share one network.
const NETWORK_CAP = { chat: 300, extra: 100, voice: 100 };

const FIREBASE_WEB_KEY = "AIzaSyAYbOHkDHruMjlQEbOizq_8_Ylihfj09C0"; // public web config key
const PROJECT = "quorvyn1";

// Quorvyn's "day" is New York time (matches the stats in the app)
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });

async function sha(s) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].slice(0, 12).map(x => x.toString(16).padStart(2, "0")).join("");
}

// ---------- Who is asking? ----------
const seen = new Map(); // idToken -> { who, until }
async function lookup(idToken, env) {
  const hit = seen.get(idToken);
  if (hit && hit.until > Date.now()) return hit.who;
  let who = null;
  try {
    const r = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + (env.FIREBASE_API_KEY || FIREBASE_WEB_KEY), {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ idToken })
    });
    const u = r.ok ? ((await r.json()).users || [])[0] : null;
    if (u && u.localId) {
      // The admin is whoever Firebase's security rules let read adminCheck/me (same check the app uses)
      const a = await fetch(`https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT || PROJECT}/databases/(default)/documents/adminCheck/me`,
        { headers: { Authorization: "Bearer " + idToken } });
      who = { uid: u.localId, admin: a.ok };
    }
  } catch {}
  if (seen.size > 1000) seen.clear();
  seen.set(idToken, { who, until: Date.now() + 10 * 60 * 1000 });
  return who;
}

export async function identify(request, body, env) {
  const idToken = body && typeof body.auth === "string" && body.auth.length < 4000 ? body.auth : "";
  if (idToken) {
    const u = await lookup(idToken, env);
    if (u) return { tier: "member", admin: u.admin, keys: ["u:" + u.uid] };
  }
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const dev = String(request.headers.get("X-Quorvyn-Device") || "").replace(/[^a-z0-9-]/gi, "").slice(0, 64);
  const net = "n:" + await sha("qv-net:" + ip);
  return { tier: "guest", admin: false, keys: [dev ? "d:" + await sha("qv-dev:" + dev) : net], net };
}

// ---------- Counting ----------
let ready = null;
async function db(env) {
  if (!env.DB) return null;
  if (!ready) ready = env.DB.prepare(
    "CREATE TABLE IF NOT EXISTS usage (who TEXT NOT NULL, day TEXT NOT NULL, kind TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (who, day, kind))"
  ).run().catch(e => { ready = null; throw e; });
  await ready;
  return env.DB;
}

// Try to use one of today's allowance. Returns { ok, used, max } (max null = unlimited).
export async function take(env, id, kind) {
  if (id.admin) return { ok: true, used: 0, max: null, admin: true };
  const max = (LIMITS[id.tier] || LIMITS.guest)[kind];
  const d = await db(env).catch(() => null);
  if (!d) return { ok: true, used: 0, max, untracked: true };       // database not added yet: don't block anyone
  const day = today();
  const checks = [[id.keys[0], max]];
  if (id.net && id.net !== id.keys[0]) checks.push([id.net, NETWORK_CAP[kind]]);
  const rows = await Promise.all(checks.map(([who]) =>
    d.prepare("SELECT n FROM usage WHERE who = ?1 AND day = ?2 AND kind = ?3").bind(who, day, kind).first()));
  const used = rows.map(r => (r ? r.n : 0));
  if (used.some((n, i) => n >= checks[i][1])) return { ok: false, used: used[0], max, network: used[0] < max };
  await d.batch(checks.map(([who]) => d.prepare(
    "INSERT INTO usage (who, day, kind, n) VALUES (?1, ?2, ?3, 1) ON CONFLICT (who, day, kind) DO UPDATE SET n = n + 1"
  ).bind(who, day, kind)));
  if (Math.random() < 0.02) d.prepare("DELETE FROM usage WHERE day < ?1").bind(new Date(Date.now() - 3 * 864e5).toLocaleDateString("en-CA", { timeZone: "America/New_York" })).run().catch(() => {});
  return { ok: true, used: used[0] + 1, max };
}

// Give one back (when Google failed, so a failed reply doesn't cost anything)
export async function refund(env, id, kind) {
  if (id.admin) return;
  const d = await db(env).catch(() => null); if (!d) return;
  const day = today();
  const keys = [id.keys[0]].concat(id.net && id.net !== id.keys[0] ? [id.net] : []);
  await d.batch(keys.map(who => d.prepare("UPDATE usage SET n = MAX(n - 1, 0) WHERE who = ?1 AND day = ?2 AND kind = ?3").bind(who, day, kind))).catch(() => {});
}

// Everything left today, for the app's "AI left today" display
export async function remaining(env, id) {
  const lim = LIMITS[id.tier] || LIMITS.guest;
  if (id.admin) return { tier: id.tier, admin: true, chat: null, extra: null, voice: null };
  const d = await db(env).catch(() => null);
  const out = { tier: id.tier };
  for (const kind of Object.keys(lim)) {
    const r = d ? await d.prepare("SELECT n FROM usage WHERE who = ?1 AND day = ?2 AND kind = ?3").bind(id.keys[0], today(), kind).first() : null;
    out[kind] = { used: r ? r.n : 0, max: lim[kind] };
  }
  out.tracked = !!d;
  return out;
}

export const limitMessage = (kind, id) => {
  const what = kind === "chat" ? "AI messages" : kind === "voice" ? "natural-voice replies" : "AI extras (photos, flashcards, quizzes, writing helper, translator)";
  const more = id.tier === "guest" ? " Sign in to get more, or add" : " Add";
  return `You've used today's free ${what}.${more} your own free Gemini key (⚡ AI left today & your own key) to keep going. It resets at midnight Eastern. Messages with friends are always unlimited.`;
};
