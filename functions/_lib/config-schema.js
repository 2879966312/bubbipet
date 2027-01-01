// 配置 schema 校验与规范化（服务端权威校验；客户端拉取时也应做同样的防御性校验）。
// schemaVersion=1。旧客户端不认识的 schemaVersion 必须忽略整份配置、保留本地旧配置。
export const SCHEMA_VERSION = 1;
export const MAX_CONFIG_BYTES = 256 * 1024;

export class ApiError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    Object.assign(this, extra); // e.g. { audit: true, details: [...] }
  }
}

const TOP_KEYS = new Set(["schemaVersion", "announcement", "activity", "limited", "update", "presets", "features"]);
const HEX6 = /^[0-9A-Fa-f]{6}$/;
const PRESET_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{1,63}$/;

function isObj(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }
function str(v, max) { return typeof v === "string" && v.length <= max; }
function httpsUrl(v) {
  if (v === "" || v == null) return true;
  if (typeof v !== "string" || v.length > 512) return false;
  try { return new URL(v).protocol === "https:"; } catch { return false; }
}

export function defaultConfig() {
  return {
    schemaVersion: SCHEMA_VERSION,
    announcement: { enabled: false, title: "", text: "", url: "" },
    activity: { enabled: false, name: "", startsAt: "", endsAt: "" },
    limited: { enabled: false, note: "" },
    update: { latestVersion: "", downloadUrl: "", releaseNotes: "", sha256: "" },
    presets: [],
    features: {},
  };
}

// 把缺失的段补成默认值（编辑器可只传部分段），未知顶层键直接报错防笔误静默生效。
export function normalizeConfig(input) {
  if (!isObj(input)) throw new ApiError(400, "config_invalid", "config 必须是 JSON 对象");
  const errors = [];
  for (const k of Object.keys(input)) if (!TOP_KEYS.has(k)) errors.push(`未知顶层字段: ${k}`);
  const d = defaultConfig();
  const out = {
    schemaVersion: input.schemaVersion ?? SCHEMA_VERSION,
    announcement: { ...d.announcement, ...(isObj(input.announcement) ? input.announcement : {}) },
    activity: { ...d.activity, ...(isObj(input.activity) ? input.activity : {}) },
    limited: { ...d.limited, ...(isObj(input.limited) ? input.limited : {}) },
    update: { ...d.update, ...(isObj(input.update) ? input.update : {}) },
    presets: Array.isArray(input.presets) ? input.presets : [],
    features: isObj(input.features) ? input.features : {},
  };
  if (input.announcement !== undefined && !isObj(input.announcement)) errors.push("announcement 必须是对象");
  if (input.activity !== undefined && !isObj(input.activity)) errors.push("activity 必须是对象");
  if (input.limited !== undefined && !isObj(input.limited)) errors.push("limited 必须是对象");
  if (input.update !== undefined && !isObj(input.update)) errors.push("update 必须是对象");
  if (input.presets !== undefined && !Array.isArray(input.presets)) errors.push("presets 必须是数组");
  if (input.features !== undefined && !isObj(input.features)) errors.push("features 必须是对象");
  if (errors.length) throw new ApiError(400, "config_invalid", "配置校验失败", { details: errors });
  validateConfig(out);
  return out;
}

export function validateConfig(c) {
  const errors = [];
  if (c.schemaVersion !== SCHEMA_VERSION) errors.push(`schemaVersion 必须为 ${SCHEMA_VERSION}，收到 ${JSON.stringify(c.schemaVersion)}`);
  const a = c.announcement || {};
  if (typeof a.enabled !== "boolean") errors.push("announcement.enabled 必须是布尔");
  if (!str(a.title, 80)) errors.push("announcement.title 须为 ≤80 字字符串");
  if (!str(a.text, 500)) errors.push("announcement.text 须为 ≤500 字字符串");
  if (!httpsUrl(a.url)) errors.push("announcement.url 须为空或 https 链接");
  const act = c.activity || {};
  if (typeof act.enabled !== "boolean") errors.push("activity.enabled 必须是布尔");
  if (!str(act.name, 80)) errors.push("activity.name 须为 ≤80 字字符串");
  for (const k of ["startsAt", "endsAt"]) {
    if (act[k] !== "" && (typeof act[k] !== "string" || Number.isNaN(Date.parse(act[k])))) errors.push(`activity.${k} 须为空或 ISO 时间`);
  }
  if (act.startsAt && act.endsAt && Date.parse(act.startsAt) > Date.parse(act.endsAt)) errors.push("activity 开始时间晚于结束时间");
  const lim = c.limited || {};
  if (typeof lim.enabled !== "boolean") errors.push("limited.enabled 必须是布尔");
  if (!str(lim.note, 200)) errors.push("limited.note 须为 ≤200 字字符串");
  const u = c.update || {};
  if (!str(u.latestVersion, 32) || (u.latestVersion && !/^\d+\.\d+\.\d+([-.][0-9A-Za-z.-]+)?$/.test(u.latestVersion))) errors.push("update.latestVersion 须为空或 x.y.z 版本号");
  if (!httpsUrl(u.downloadUrl)) errors.push("update.downloadUrl 须为空或 https 链接（下载源白名单在客户端另行校验）");
  if (!str(u.releaseNotes, 2000)) errors.push("update.releaseNotes 须为 ≤2000 字字符串");
  if (!(u.sha256 === "" || /^[0-9a-fA-F]{64}$/.test(u.sha256 || ""))) errors.push("update.sha256 须为空或 64 位十六进制");
  if (!Array.isArray(c.presets)) errors.push("presets 必须是数组");
  else {
    if (c.presets.length > 200) errors.push("presets 最多 200 个");
    const ids = new Set();
    c.presets.forEach((p, i) => {
      const at = `presets[${i}]`;
      if (!isObj(p)) { errors.push(`${at} 必须是对象`); return; }
      if (typeof p.Id !== "string" || !PRESET_ID.test(p.Id)) errors.push(`${at}.Id 须为 2-64 位字母数字/下划线/连字符`);
      else if (ids.has(p.Id)) errors.push(`${at}.Id 重复: ${p.Id}`);
      else ids.add(p.Id);
      if (!str(p.Name, 60) || !p.Name) errors.push(`${at}.Name 须为 1-60 字字符串`);
      if (!Number.isInteger(p.Species) || p.Species < 0 || p.Species > 30) errors.push(`${at}.Species 须为 0-30 整数`);
      for (const k of ["PrimaryFur", "MarkingFur", "BellyFur", "LeftEye", "RightEye", "Outline", "InnerEar", "AccessoryColor"]) {
        if (p[k] !== undefined && (typeof p[k] !== "string" || !HEX6.test(p[k]))) errors.push(`${at}.${k} 须为 6 位十六进制颜色（不带 #）`);
      }
      for (const [k, v] of Object.entries(p)) {
        // 整数多为枚举（Pattern/EarStyle/Accessory 等可达两位数），小数多为体型参数。
        if (typeof v === "number" && (!Number.isFinite(v) || (Number.isInteger(v) ? (v < -100 || v > 100) : (v < -10 || v > 10)))) errors.push(`${at}.${k} 数值超出合理范围`);
        if (typeof v === "string" && v.length > 200) errors.push(`${at}.${k} 字符串过长`);
      }
    });
  }
  if (!isObj(c.features)) errors.push("features 必须是对象");
  else for (const [k, v] of Object.entries(c.features)) {
    if (!/^[A-Za-z][A-Za-z0-9_]{0,47}$/.test(k)) errors.push(`features 键名不合法: ${k}`);
    if (typeof v !== "boolean") errors.push(`features.${k} 必须是布尔`);
  }
  const bytes = new TextEncoder().encode(JSON.stringify(c)).length;
  if (bytes > MAX_CONFIG_BYTES) errors.push(`配置体积 ${bytes} 字节超过上限 ${MAX_CONFIG_BYTES}`);
  if (errors.length) throw new ApiError(400, "config_invalid", "配置校验失败", { details: errors });
  return true;
}

// 稳定序列化（键排序）后取 SHA-256，作为内容摘要：测试通过与提升生产绑定的就是它。
export function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  return "{" + Object.keys(value).sort().map((k) => JSON.stringify(k) + ":" + canonicalJson(value[k])).join(",") + "}";
}

export async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function configDigest(config) {
  return sha256Hex(canonicalJson(config));
}

// 给旧客户端（updates.json 形状）的兼容映射；新客户端用 config 本体。
export function legacyView(config) {
  return {
    LatestVersion: config.update.latestVersion,
    DownloadUrl: config.update.downloadUrl,
    ReleaseNotes: config.update.releaseNotes,
    Sha256: config.update.sha256,
    RemotePresets: config.presets,
  };
}
