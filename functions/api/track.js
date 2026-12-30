// Cloudflare Pages Function: POST /api/track
// Zero-cost privacy-friendly event tracker backed by Cloudflare D1 (binding: DB)
// D1.exec() splits statements by newline, so keep each DDL statement strictly on ONE line via prepare().run()
const CREATE_TABLE_SQL = "CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, day TEXT NOT NULL, event TEXT NOT NULL, label TEXT NOT NULL DEFAULT '', utm TEXT NOT NULL DEFAULT 'direct', ref TEXT NOT NULL DEFAULT '', country TEXT NOT NULL DEFAULT '', device TEXT NOT NULL DEFAULT 'desktop', sid TEXT NOT NULL DEFAULT '')";
const CREATE_IDX1_SQL = "CREATE INDEX IF NOT EXISTS idx_events_day_event ON events(day, event)";
const CREATE_IDX2_SQL = "CREATE INDEX IF NOT EXISTS idx_events_ts ON events(ts)";

let schemaReady = false;

function cnDate(tsMs) {
  const d = new Date(tsMs + 8 * 3600 * 1000);
  return d.toISOString().slice(0, 10);
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const headers = {
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": "no-store",
  };
  if (!env || !env.DB) {
    return new Response(JSON.stringify({ ok: false, reason: "D1 binding DB not configured" }), {
      status: 202,
      headers: { ...headers, "Content-Type": "application/json" },
    });
  }

  let body = {};
  try {
    body = await request.json();
  } catch {
    return new Response(null, { status: 400, headers });
  }

  const event = String(body.event || "").trim().slice(0, 48);
  if (!event) return new Response(null, { status: 400, headers });

  const label = String(body.label || "").trim().slice(0, 80);
  const utm = String(body.utm || "direct").trim().slice(0, 48) || "direct";
  const ref = String(body.ref || "").trim().slice(0, 120);
  const sid = String(body.sid || "").trim().slice(0, 40);
  const ua = request.headers.get("user-agent") || "";
  const device = /mobile|android|iphone|ipad/i.test(ua) ? "mobile" : "desktop";
  const country = (request.cf && request.cf.country) ? String(request.cf.country) : "";
  const ts = Date.now();
  const day = cnDate(ts);

  try {
    if (!schemaReady) {
      await env.DB.prepare(CREATE_TABLE_SQL).run();
      await env.DB.prepare(CREATE_IDX1_SQL).run();
      await env.DB.prepare(CREATE_IDX2_SQL).run();
      schemaReady = true;
    }
    await env.DB.prepare(
      "INSERT INTO events (ts, day, event, label, utm, ref, country, device, sid) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
    )
      .bind(ts, day, event, label, utm, ref, country, device, sid)
      .run();
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: String(err) }), {
      status: 500,
      headers: { ...headers, "Content-Type": "application/json" },
    });
  }

  return new Response(null, { status: 204, headers });
}

export async function onRequestOptions() {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    },
  });
}
