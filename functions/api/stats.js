// Cloudflare Pages Function: GET /api/stats?days=7&key=...
// Protected analytics dashboard API backed by Cloudflare D1 (binding: DB)
function cnDate(tsMs) {
  const d = new Date(tsMs + 8 * 3600 * 1000);
  return d.toISOString().slice(0, 10);
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  };

  const url = new URL(request.url);
  const key = (url.searchParams.get("key") || request.headers.get("x-admin-key") || "").trim();
  const expected = (env && env.ADMIN_KEY) ? String(env.ADMIN_KEY) : "";
  if (!expected || key !== expected) {
    return new Response(JSON.stringify({ ok: false, error: expected ? "unauthorized" : "ADMIN_KEY not configured" }), { status: 401, headers });
  }

  if (!env || !env.DB) {
    return new Response(
      JSON.stringify({
        ok: false,
        needsD1: true,
        error: "D1 database binding 'DB' is not configured yet in Cloudflare Pages.",
      }),
      { status: 200, headers }
    );
  }

  const days = Math.max(1, Math.min(90, parseInt(url.searchParams.get("days") || "7", 10) || 7));
  const now = Date.now();
  const today = cnDate(now);
  const sinceDay = cnDate(now - (days - 1) * 86400 * 1000);

  try {
    await env.DB.exec(`
      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ts INTEGER NOT NULL,
        day TEXT NOT NULL,
        event TEXT NOT NULL,
        label TEXT NOT NULL DEFAULT '',
        utm TEXT NOT NULL DEFAULT 'direct',
        ref TEXT NOT NULL DEFAULT '',
        country TEXT NOT NULL DEFAULT '',
        device TEXT NOT NULL DEFAULT 'desktop',
        sid TEXT NOT NULL DEFAULT ''
      );
    `);

    const summary = await env.DB.prepare(`
      SELECT
        SUM(CASE WHEN event='page_view' THEN 1 ELSE 0 END) AS pv,
        COUNT(DISTINCT CASE WHEN sid != '' THEN sid END) AS uv,
        SUM(CASE WHEN event='download_click' THEN 1 ELSE 0 END) AS downloads,
        SUM(CASE WHEN event='pet_try_3d' THEN 1 ELSE 0 END) AS tries,
        SUM(CASE WHEN event='hidden_capybara_click' THEN 1 ELSE 0 END) AS capybara,
        SUM(CASE WHEN event='ai_prompt_copy' THEN 1 ELSE 0 END) AS ai_copy,
        SUM(CASE WHEN event IN ('paw_test_click','yarn_toss') THEN 1 ELSE 0 END) AS interact
      FROM events
      WHERE day >= ?
    `).bind(sinceDay).first();

    const todayRow = await env.DB.prepare(`
      SELECT
        SUM(CASE WHEN event='page_view' THEN 1 ELSE 0 END) AS pv,
        COUNT(DISTINCT CASE WHEN sid != '' THEN sid END) AS uv,
        SUM(CASE WHEN event='download_click' THEN 1 ELSE 0 END) AS downloads,
        SUM(CASE WHEN event='pet_try_3d' THEN 1 ELSE 0 END) AS tries
      FROM events
      WHERE day = ?
    `).bind(today).first();

    const daily = await env.DB.prepare(`
      SELECT
        day,
        SUM(CASE WHEN event='page_view' THEN 1 ELSE 0 END) AS pv,
        COUNT(DISTINCT CASE WHEN sid != '' THEN sid END) AS uv,
        SUM(CASE WHEN event='download_click' THEN 1 ELSE 0 END) AS downloads,
        SUM(CASE WHEN event='pet_try_3d' THEN 1 ELSE 0 END) AS tries
      FROM events
      WHERE day >= ?
      GROUP BY day
      ORDER BY day ASC
    `).bind(sinceDay).all();

    const topPets = await env.DB.prepare(`
      SELECT label, COUNT(*) AS cnt
      FROM events
      WHERE day >= ? AND event IN ('pet_try_3d','hidden_capybara_click') AND label != ''
      GROUP BY label
      ORDER BY cnt DESC
      LIMIT 16
    `).bind(sinceDay).all();

    const channels = await env.DB.prepare(`
      SELECT utm, COUNT(*) AS pv, COUNT(DISTINCT sid) AS uv,
             SUM(CASE WHEN event='download_click' THEN 1 ELSE 0 END) AS downloads
      FROM events
      WHERE day >= ?
      GROUP BY utm
      ORDER BY uv DESC
      LIMIT 12
    `).bind(sinceDay).all();

    const recent = await env.DB.prepare(`
      SELECT ts, day, event, label, utm, country, device
      FROM events
      ORDER BY ts DESC
      LIMIT 30
    `).all();

    return new Response(
      JSON.stringify({
        ok: true,
        days,
        today,
        summary: summary || {},
        todaySummary: todayRow || {},
        daily: daily.results || [],
        topPets: topPets.results || [],
        channels: channels.results || [],
        recent: recent.results || [],
      }),
      { status: 200, headers }
    );
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: String(err) }), { status: 500, headers });
  }
}
