// 管理 API 身份校验：Cloudflare Access JWT（RS256 验签名/iss/aud/exp）为主，ADMIN_KEY 兜底。
// 密钥只从 env 读，代码不含任何真实密钥。
//
// 环境变量：
//   ACCESS_TEAM_DOMAIN  如 yourteam.cloudflareaccess.com（启用 Access 后填）
//   ACCESS_AUD          Access 应用的 Audience (AUD) Tag
//   ACCESS_ALLOWED_EMAILS  可选，逗号分隔邮箱白名单（Access 策略之外的第二道）
//   ADMIN_KEY           已有的管理密钥（只认请求头 x-admin-key，不认 URL 参数，避免进日志）
//   ALLOW_ADMIN_KEY_FALLBACK  Access 启用后是否仍允许 ADMIN_KEY 兜底："true" 才允许。
//                             Access 未启用时 ADMIN_KEY 是唯一通道（MVP 过渡期）。
import { ApiError, sha256Hex } from "./config-schema.js";

const jwksCache = new Map(); // teamDomain -> { keys, fetchedAt }
const JWKS_TTL_MS = 60 * 60 * 1000;

function b64urlToBytes(s) {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4);
  const bin = atob(b64);
  return Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
}
function b64urlToJson(s) {
  return JSON.parse(new TextDecoder().decode(b64urlToBytes(s)));
}

export function accessConfigured(env) {
  return Boolean(env && env.ACCESS_TEAM_DOMAIN && env.ACCESS_AUD);
}
function teamDomain(env) {
  return String(env.ACCESS_TEAM_DOMAIN).replace(/^https?:\/\//, "").replace(/\/$/, "");
}

async function fetchJwks(env, fetchImpl, force = false) {
  const team = teamDomain(env);
  const hit = jwksCache.get(team);
  if (!force && hit && Date.now() - hit.fetchedAt < JWKS_TTL_MS) return hit.keys;
  const res = await fetchImpl(`https://${team}/cdn-cgi/access/certs`);
  if (!res.ok) throw new ApiError(503, "access_jwks_unavailable", "无法获取 Access 公钥，稍后再试");
  const body = await res.json();
  const keys = Array.isArray(body.keys) ? body.keys : [];
  jwksCache.set(team, { keys, fetchedAt: Date.now() });
  return keys;
}

export async function verifyAccessJwt(token, env, { fetchImpl = fetch, nowSec = Math.floor(Date.now() / 1000) } = {}) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) throw new ApiError(401, "unauthorized", "Access 令牌格式无效");
  let header, payload;
  try { header = b64urlToJson(parts[0]); payload = b64urlToJson(parts[1]); }
  catch { throw new ApiError(401, "unauthorized", "Access 令牌无法解析"); }
  if (header.alg !== "RS256") throw new ApiError(401, "unauthorized", "Access 令牌算法不受支持");
  const team = teamDomain(env);
  if (payload.iss !== `https://${team}`) throw new ApiError(401, "unauthorized", "Access 令牌签发方不符");
  const auds = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!auds.includes(String(env.ACCESS_AUD))) throw new ApiError(401, "unauthorized", "Access 令牌受众不符");
  if (typeof payload.exp !== "number" || payload.exp <= nowSec) throw new ApiError(401, "unauthorized", "Access 令牌已过期");
  if (typeof payload.nbf === "number" && payload.nbf > nowSec + 60) throw new ApiError(401, "unauthorized", "Access 令牌尚未生效");

  let keys = await fetchJwks(env, fetchImpl);
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) { keys = await fetchJwks(env, fetchImpl, true); jwk = keys.find((k) => k.kid === header.kid); }
  if (!jwk) throw new ApiError(401, "unauthorized", "Access 令牌密钥不存在");
  let key;
  try {
    key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  } catch { throw new ApiError(503, "access_jwks_unavailable", "Access 公钥导入失败"); }
  const ok = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5", key, b64urlToBytes(parts[2]),
    new TextEncoder().encode(parts[0] + "." + parts[1])
  );
  if (!ok) throw new ApiError(401, "unauthorized", "Access 令牌签名无效");

  const email = typeof payload.email === "string" ? payload.email.toLowerCase() : "";
  const allow = String(env.ACCESS_ALLOWED_EMAILS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (allow.length && !allow.includes(email)) throw new ApiError(403, "forbidden", "该账号不在工作台白名单内");
  return { actor: email || String(payload.sub || "access-user"), authMethod: "access" };
}

async function adminKeyOk(request, env) {
  const expected = env && env.ADMIN_KEY ? String(env.ADMIN_KEY) : "";
  const given = (request.headers.get("x-admin-key") || "").trim();
  if (!expected || !given) return false;
  // 先哈希再定长比较，避免长度/时序泄漏。
  const [a, b] = await Promise.all([sha256Hex(given), sha256Hex(expected)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function accessTokenFrom(request) {
  const header = request.headers.get("cf-access-jwt-assertion");
  if (header) return header.trim();
  const cookie = request.headers.get("cookie") || "";
  const m = cookie.match(/(?:^|;\s*)CF_Authorization=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : "";
}

// 返回 { actor, authMethod }；失败抛 ApiError(401/403/503)。
export async function authenticate(request, env, opts = {}) {
  const hasAccess = accessConfigured(env);
  const hasKey = Boolean(env && env.ADMIN_KEY);
  if (!hasAccess && !hasKey) {
    throw new ApiError(503, "auth_not_configured", "服务端未配置 Access 或 ADMIN_KEY，管理 API 已锁定");
  }
  const token = accessTokenFrom(request);
  if (hasAccess && token) {
    try {
      return await verifyAccessJwt(token, env, opts);
    } catch (err) {
      // 令牌无效时仅在显式开启兜底且密钥正确时放行（防把自己锁在外面），审计里 authMethod 会如实记录。
      if (env.ALLOW_ADMIN_KEY_FALLBACK === "true" && (await adminKeyOk(request, env))) {
        return { actor: "admin-key", authMethod: "admin-key-fallback" };
      }
      throw err;
    }
  }
  const keyAllowed = !hasAccess || env.ALLOW_ADMIN_KEY_FALLBACK === "true";
  if (keyAllowed && (await adminKeyOk(request, env))) {
    return { actor: "admin-key", authMethod: hasAccess ? "admin-key-fallback" : "admin-key" };
  }
  throw new ApiError(401, "unauthorized", hasAccess && !keyAllowed
    ? "请通过 Cloudflare Access 登录后访问"
    : "身份校验失败：Access 令牌或管理密钥不正确");
}
