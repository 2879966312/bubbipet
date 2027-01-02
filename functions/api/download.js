// GET /api/download?platform=windows|mac&placement=hero&utm_source=xhs&sid=...
// 先记 download_start 再 302 到白名单目标：这是“真正发起下载”的可信口径（仍不等于下载完成）。
import { recordEvent } from "../_lib/analytics.js";
const TARGETS = {
  windows: (env) => env.WINDOWS_DOWNLOAD_URL || "/downloads/GuluDesk-Windows-x64.exe",
  mac: (env) => env.MAC_DOWNLOAD_URL || "https://github.com/2879966312/guludesk/releases/download/v2.1.1/GuluDesk-macOS-AppleSilicon.zip",
};
export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const platform = (url.searchParams.get("platform") || "").toLowerCase();
  if (!TARGETS[platform]) return new Response("platform 须为 windows 或 mac", { status: 400 });
  try { await recordEvent(env, { event: "download_start", platform,
    version: url.searchParams.get("version") || "", placement: url.searchParams.get("placement") || "",
    utm_source: url.searchParams.get("utm_source") || "", utm_medium: url.searchParams.get("utm_medium") || "",
    utm_campaign: url.searchParams.get("utm_campaign") || "", sid: url.searchParams.get("sid") || "",
    label: platform, path: "/download" }, request); } catch {}
  const target = new URL(TARGETS[platform](env), url.origin);
  const ver = url.searchParams.get("version"); if (ver && target.origin === url.origin) target.searchParams.set("v", ver);
  return Response.redirect(target.toString(), 302);
}
