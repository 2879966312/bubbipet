// 官网埋点与工作台数据统计：复用既有 D1 `events` 表（旧 /api/track、/api/stats 同表），
// 只做向后兼容扩列，历史数据不丢。隐私口径：不存 IP、不存完整 referrer（只存域名）、
// sid 为浏览器本地随机串且按日轮换（UV=当日独立浏览器，跨天不去重，页面已明示）。
export const ALLOWED_EVENTS = new Set([
  "page_view", "section_view", "download_section_view", "download_click", "download_start",
  "ai_install_copy", "github_click", "pet_try_3d", "hidden_capybara_click",
  "photo_pick_click", "skin_save", "faq_open", "share_click", "outbound_click",
  "paw_test_click", "yarn_toss",
]);
const EXTRA_COLUMNS = {
  path: "TEXT NOT NULL DEFAULT ''",
  utm_medium: "TEXT NOT NULL DEFAULT ''",
  utm_campaign: "TEXT NOT NULL DEFAULT ''",
  platform: "TEXT NOT NULL DEFAULT ''",
  version: "TEXT NOT NULL DEFAULT ''",
  placement: "TEXT NOT NULL DEFAULT ''",
};
let schemaReady = false;
export const cnDate = (ts) => new Date(ts + 8 * 3600 * 1000).toISOString().slice(0, 10);
const clean = (v, n) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, n);
export function refHost(ref) {
  try { return new URL(String(ref || "")).hostname.slice(0, 80); } catch { return clean(ref, 80).replace(/^https?:\/\//, "").split("/")[0]; }
}
export async function ensureAnalyticsSchema(db) {
  if (schemaReady || !db) return;
  await db.prepare("CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, day TEXT NOT NULL, event TEXT NOT NULL, label TEXT NOT NULL DEFAULT '', utm TEXT NOT NULL DEFAULT 'direct', ref TEXT NOT NULL DEFAULT '', country TEXT NOT NULL DEFAULT '', device TEXT NOT NULL DEFAULT 'desktop', sid TEXT NOT NULL DEFAULT '')").run();
  const cols = await db.prepare("PRAGMA table_info(events)").all();
  const have = new Set((cols.results || []).map((c) => c.name));
  for (const [name, def] of Object.entries(EXTRA_COLUMNS))
    if (!have.has(name)) await db.prepare(`ALTER TABLE events ADD COLUMN ${name} ${def}`).run();
  await db.prepare("CREATE INDEX IF NOT EXISTS idx_events_day_event ON events(day, event)").run();
  await db.prepare("CREATE INDEX IF NOT EXISTS idx_events_ts ON events(ts)").run();
  schemaReady = true;
}
export function normalizeEvent(body = {}, request) {
  const event = clean(body.event, 48);
  if (!ALLOWED_EVENTS.has(event)) return null;
  const ua = request?.headers?.get("user-agent") || "";
  return {
    event, label: clean(body.label, 80), path: clean(body.path, 120) || "/",
    utm: clean(body.utm || body.utm_source, 48) || "direct",
    utm_medium: clean(body.utm_medium, 48), utm_campaign: clean(body.utm_campaign, 64),
    ref: refHost(body.ref), sid: clean(body.sid, 40),
    platform: clean(body.platform, 24).toLowerCase(), version: clean(body.version, 24),
    placement: clean(body.placement, 48),
    device: /mobile|android|iphone|ipad/i.test(ua) ? "mobile" : "desktop",
    country: clean(request?.cf?.country, 8), isBot: /bot|crawler|spider|headless|lighthouse/i.test(ua),
  };
}
export async function recordEvent(env, body, request) {
  if (!env?.DB) return { recorded: false, reason: "no-db" };
  const e = normalizeEvent(body, request);
  if (!e) return { recorded: false, reason: "event-not-allowed" };
  if (e.isBot) return { recorded: false, reason: "bot" };
  await ensureAnalyticsSchema(env.DB);
  const ts = Date.now();
  await env.DB.prepare("INSERT INTO events (ts,day,event,label,utm,ref,country,device,sid,path,utm_medium,utm_campaign,platform,version,placement) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .bind(ts, cnDate(ts), e.event, e.label, e.utm, e.ref, e.country, e.device, e.sid, e.path, e.utm_medium, e.utm_campaign, e.platform, e.version, e.placement).run();
  return { recorded: true };
}
const SUMMARY_SQL = `SELECT
  SUM(event='page_view') AS pv,
  COUNT(DISTINCT CASE WHEN sid!='' THEN sid END) AS uv,
  SUM(event='download_section_view') AS downloadSectionViews,
  SUM(event='download_click') AS downloadClicks,
  SUM(event='download_start') AS downloadStarts,
  COUNT(DISTINCT CASE WHEN event IN ('download_click','download_start') AND sid!='' THEN sid END) AS uniqueDownloaders,
  SUM(event='ai_install_copy') AS aiCopy, SUM(event='github_click') AS githubClicks,
  SUM(event IN ('pet_try_3d','hidden_capybara_click')) AS petTries,
  SUM(event='photo_pick_click') AS photoPicks, SUM(event='skin_save') AS skinSaves
  FROM events WHERE day>=?`;
const num = (row) => Object.fromEntries(Object.entries(row || {}).map(([k, v]) => [k, Number(v || 0)]));
export async function analyticsSummary(env, daysRaw) {
  const days = Math.max(1, Math.min(90, parseInt(daysRaw, 10) || 7));
  if (!env?.DB) return { available: false, reason: "D1 绑定 DB 未配置", days };
  await ensureAnalyticsSchema(env.DB);
  const now = Date.now(), today = cnDate(now), sinceDay = cnDate(now - (days - 1) * 86400000);
  const all = async (sql, ...binds) => (await env.DB.prepare(sql).bind(...binds).all()).results || [];
  const [summary, todaySummary, daily, channels, downloads, devices, topLabels, recent] = await Promise.all([
    env.DB.prepare(SUMMARY_SQL).bind(sinceDay).first().then(num),
    env.DB.prepare(SUMMARY_SQL.replace("day>=?", "day=?")).bind(today).first().then(num),
    all(`SELECT day, SUM(event='page_view') pv, COUNT(DISTINCT CASE WHEN sid!='' THEN sid END) uv,
      SUM(event='download_click') downloadClicks, SUM(event='download_start') downloadStarts
      FROM events WHERE day>=? GROUP BY day ORDER BY day`, sinceDay),
    all(`SELECT utm, utm_medium, utm_campaign, SUM(event='page_view') pv,
      COUNT(DISTINCT CASE WHEN sid!='' THEN sid END) uv,
      SUM(event IN ('download_click','download_start')) downloads,
      COUNT(DISTINCT CASE WHEN event IN ('download_click','download_start') AND sid!='' THEN sid END) uniqueDownloaders
      FROM events WHERE day>=? GROUP BY utm,utm_medium,utm_campaign ORDER BY uv DESC, pv DESC LIMIT 15`, sinceDay),
    all(`SELECT platform, version, placement, event, COUNT(*) cnt FROM events
      WHERE day>=? AND event IN ('download_click','download_start')
      GROUP BY platform,version,placement,event ORDER BY cnt DESC LIMIT 20`, sinceDay),
    all(`SELECT device, country, COUNT(DISTINCT CASE WHEN sid!='' THEN sid END) uv, SUM(event='page_view') pv
      FROM events WHERE day>=? GROUP BY device,country ORDER BY uv DESC LIMIT 15`, sinceDay),
    all(`SELECT event,label,COUNT(*) cnt FROM events WHERE day>=? AND label!=''
      AND event IN ('pet_try_3d','hidden_capybara_click','faq_open','share_click','outbound_click')
      GROUP BY event,label ORDER BY cnt DESC LIMIT 15`, sinceDay),
    all(`SELECT ts,event,label,utm,platform,version,placement,device,country FROM events ORDER BY ts DESC LIMIT 30`),
  ]);
  const rate = (a, b) => b > 0 ? Math.round((a / b) * 1000) / 10 : 0;
  summary.downloadConversionPct = rate(summary.uniqueDownloaders, summary.uv);
  todaySummary.downloadConversionPct = rate(todaySummary.uniqueDownloaders, todaySummary.uv);
  return { available: true, days, today, sinceDay, summary, todaySummary, daily, channels, downloads, devices, topLabels, recent,
    definitions: { pv: "页面浏览次数", uv: "当日独立浏览器数（sid 按日轮换，跨天不去重）",
      downloadClicks: "点击下载按钮次数", downloadStarts: "经 /api/download 跳转真正发起下载次数（不等于下载完成）",
      uniqueDownloaders: "点过下载的独立浏览器数" } };
}
