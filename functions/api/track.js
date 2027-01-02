// POST /api/track —— 官网埋点入口（同源 sendBeacon）。事件白名单见 _lib/analytics.js。
import { recordEvent } from "../_lib/analytics.js";
export async function onRequestPost({ request, env }) {
  const origin = request.headers.get("origin");
  if (origin) { try { if (new URL(origin).host !== new URL(request.url).host) return new Response(null, { status: 403 }); } catch { return new Response(null, { status: 403 }); } }
  let body; try { body = await request.json(); } catch { return new Response(null, { status: 400 }); }
  try { await recordEvent(env, body, request); } catch { /* 埋点失败绝不影响用户浏览/下载 */ }
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}
