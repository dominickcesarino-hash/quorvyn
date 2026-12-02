// How much of today's AI allowance is left (for the "AI left today" line in the app)
import { identify, remaining } from "../../lib/limits.js";

const json = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

export async function onRequestPost({ request, env }) {
  let body = {};
  try { body = await request.json(); } catch {}
  return json(200, await remaining(env, await identify(request, body, env)));
}
