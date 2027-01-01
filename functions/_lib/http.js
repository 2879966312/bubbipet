import { ApiError } from "./config-schema.js";

export function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extraHeaders },
  });
}

export function errorResponse(err) {
  if (err instanceof ApiError) {
    return json({ ok: false, error: err.code, message: err.message, details: err.details || undefined }, err.status);
  }
  return json({ ok: false, error: "internal_error", message: String(err && err.message || err) }, 500);
}

export async function readJsonBody(request) {
  const text = await request.text();
  if (!text) return {};
  if (text.length > 512 * 1024) throw new ApiError(413, "body_too_large", "请求体过大");
  try { return JSON.parse(text); }
  catch { throw new ApiError(400, "bad_json", "请求体不是合法 JSON"); }
}
