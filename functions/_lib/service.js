// 工作台核心服务（与 Pages Functions 路由解耦，本地测试用 mock KV/D1 直接跑这里）。
//
// 采纳 GPT 契约评审的存储分工：
//   - 配置内容：KV 不可变保存。测试/生产两个命名空间真隔离，config:v{n} 一经写入永不修改。
//   - 发布指针与发布状态：D1（强一致）。env_pointers 是权威指针；KV 里 pointer:current 只是镜像，
//     供排障/兜底查看，客户端与管理 API 一律以 D1 为准，避免 KV 传播延迟读到旧指针。
//   - 提升生产必须与「测试通过」记录的内容摘要一致；回滚也是一次发布操作，同样走审计。
//   - KV 与 D1 非原子：发布先写 operations(pending)，再动指针，最后置 completed；
//     中途失败留下 pending/failed 记录，同一版本重复执行是幂等的（内容不可变、指针条件更新），可安全重试恢复。
import { ApiError, normalizeConfig, validateConfig, configDigest, legacyView, SCHEMA_VERSION } from "./config-schema.js";

export const ENVS = ["test", "prod"];
const KV_BINDING = { test: "CONFIG_TEST", prod: "CONFIG_PROD" };
const STATUS_RANK = { creating: 0, failed: 0, draft: 1, test_published: 2, test_passed: 3, prod_published: 4 };

// 每条 DDL 严格一行（D1 exec 按行切分的历史坑，见现有 track.js 注释）；这里用 prepare().run() 逐条执行。
export const SCHEMA_STATEMENTS = [
  "CREATE TABLE IF NOT EXISTS config_versions (version INTEGER PRIMARY KEY, digest TEXT NOT NULL, schema_version INTEGER NOT NULL, status TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', summary_json TEXT NOT NULL DEFAULT '{}', created_by TEXT NOT NULL, created_at INTEGER NOT NULL, test_published_by TEXT, test_published_at INTEGER, test_passed_by TEXT, test_passed_at INTEGER, test_passed_digest TEXT, prod_published_by TEXT, prod_published_at INTEGER)",
  "CREATE TABLE IF NOT EXISTS env_pointers (env TEXT PRIMARY KEY, version INTEGER NOT NULL, digest TEXT NOT NULL, previous_version INTEGER, updated_by TEXT NOT NULL, updated_at INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS operations (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, actor TEXT NOT NULL, auth_method TEXT NOT NULL, action TEXT NOT NULL, env TEXT NOT NULL DEFAULT '', version INTEGER, digest TEXT NOT NULL DEFAULT '', previous_version INTEGER, result TEXT NOT NULL, detail_json TEXT NOT NULL DEFAULT '{}')",
  "CREATE INDEX IF NOT EXISTS idx_operations_ts ON operations(ts DESC)",
  "CREATE INDEX IF NOT EXISTS idx_operations_env_action ON operations(env, action, ts DESC)",
  // 三期限量领取预留表（MVP 不启用领取逻辑；先定结构避免二期改数据模型）。扣名额必须走 D1 事务，禁止 KV 计数。
  "CREATE TABLE IF NOT EXISTS claim_campaigns (id TEXT PRIMARY KEY, name TEXT NOT NULL, quota INTEGER NOT NULL, claimed_count INTEGER NOT NULL DEFAULT 0, starts_at INTEGER, ends_at INTEGER, status TEXT NOT NULL DEFAULT 'draft', created_at INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS claims (id INTEGER PRIMARY KEY AUTOINCREMENT, campaign_id TEXT NOT NULL, subject_hash TEXT NOT NULL, idempotency_key TEXT NOT NULL UNIQUE, credential_id TEXT, status TEXT NOT NULL DEFAULT 'granted', created_at INTEGER NOT NULL, UNIQUE(campaign_id, subject_hash))",
  "CREATE INDEX IF NOT EXISTS idx_claims_campaign ON claims(campaign_id, created_at DESC)",
];

const schemaReadyFor = new WeakSet();
export async function ensureSchema(db) {
  if (!db || schemaReadyFor.has(db)) return;
  for (const sql of SCHEMA_STATEMENTS) await db.prepare(sql).run();
  schemaReadyFor.add(db);
}

function requireBindings(env, names) {
  const missing = names.filter((n) => !env || !env[n]);
  if (missing.length) {
    throw new ApiError(503, "bindings_not_configured",
      `服务端绑定未配置: ${missing.join(", ")}（见 docs/部署清单.md）`, { details: missing });
  }
}
function kvFor(env, envName) {
  requireBindings(env, [KV_BINDING[envName]]);
  return env[KV_BINDING[envName]];
}
function assertEnvName(envName) {
  if (!ENVS.includes(envName)) throw new ApiError(404, "env_not_found", `环境不存在: ${envName}（只允许 test / prod）`);
}
function rejected(status, code, message) {
  return new ApiError(status, code, message, { auditRejected: true });
}
function versionKey(v) { return `config:v${v}`; }
function summarize(config) {
  return {
    presetCount: config.presets.length,
    presetIds: config.presets.map((p) => p.Id),
    announcementEnabled: config.announcement.enabled,
    activityEnabled: config.activity.enabled,
    activityName: config.activity.name,
    limitedEnabled: config.limited.enabled,
    latestVersion: config.update.latestVersion,
  };
}

async function audit(db, actorInfo, { action, env = "", version = null, digest = "", previousVersion = null, result, detail = {} }) {
  const r = await db.prepare(
    "INSERT INTO operations (ts, actor, auth_method, action, env, version, digest, previous_version, result, detail_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(Date.now(), actorInfo.actor, actorInfo.authMethod, action, env, version, digest, previousVersion, result, JSON.stringify(detail)).run();
  return r && r.meta ? r.meta.last_row_id : null;
}
async function finishAudit(db, id, result, detail, previousVersion) {
  if (!id) return;
  await db.prepare("UPDATE operations SET result = ?, detail_json = ?, previous_version = COALESCE(?, previous_version) WHERE id = ?")
    .bind(result, JSON.stringify(detail || {}), previousVersion ?? null, id).run();
}
// 守卫失败记 rejected；执行期失败把 pending 置 failed。两者都留痕，不静默。
async function audited(db, actorInfo, meta, fn) {
  let opId = null;
  try {
    const prepared = await fn({
      begin: async (extra = {}) => { opId = await audit(db, actorInfo, { ...meta, ...extra, result: "pending" }); return opId; },
    });
    if (opId) await finishAudit(db, opId, "completed", prepared.detail || {}, prepared.previousVersion ?? null);
    return prepared.data;
  } catch (err) {
    if (opId) await finishAudit(db, opId, "failed", { code: err.code || "error", message: String(err.message || err) }, null).catch(() => {});
    else if (err && err.auditRejected) {
      await audit(db, actorInfo, { ...meta, result: "rejected", detail: { code: err.code, message: err.message } }).catch(() => {});
    }
    throw err;
  }
}

async function getPointer(db, envName) {
  return (await db.prepare("SELECT env, version, digest, previous_version, updated_by, updated_at FROM env_pointers WHERE env = ?").bind(envName).first()) || null;
}
async function getVersionRow(db, version) {
  return (await db.prepare("SELECT * FROM config_versions WHERE version = ?").bind(version).first()) || null;
}
async function readKvEnvelope(kv, version) {
  const raw = await kv.get(versionKey(version));
  if (!raw) return null;
  try { return { raw, envelope: JSON.parse(raw) }; }
  catch { throw new ApiError(500, "config_corrupt", `KV 中 ${versionKey(version)} 不是合法 JSON`); }
}
async function verifyEnvelope(envelope, expectedDigest, version) {
  if (!envelope || envelope.version !== version || !envelope.config) {
    throw new ApiError(500, "config_corrupt", `版本 v${version} 内容信封不完整`);
  }
  validateConfig(envelope.config);
  const digest = await configDigest(envelope.config);
  if (digest !== envelope.digest || (expectedDigest && digest !== expectedDigest)) {
    throw new ApiError(500, "digest_mismatch", `版本 v${version} 内容摘要与记录不一致，已拒绝使用`);
  }
  return digest;
}

// 条件更新 D1 指针（乐观并发）：expectedVersion 给定时，指针已被别人改动则 409，不覆盖。
async function setPointer(env, db, envName, version, digest, actorInfo, expectedVersion) {
  const current = await getPointer(db, envName);
  const currentVersion = current ? current.version : null;
  if (expectedVersion !== undefined && expectedVersion !== currentVersion) {
    throw rejected(409, "pointer_changed",
      `${envName} 指针已变化（期望 v${expectedVersion ?? "无"}，实际 v${currentVersion ?? "无"}），请刷新后重试`);
  }
  if (currentVersion === version) return { previousVersion: version, alreadyCurrent: true, mirrorError: "" };
  const now = Date.now();
  let res;
  if (current) {
    res = await db.prepare(
      "UPDATE env_pointers SET version = ?, digest = ?, previous_version = ?, updated_by = ?, updated_at = ? WHERE env = ? AND version = ?"
    ).bind(version, digest, currentVersion, actorInfo.actor, now, envName, currentVersion).run();
  } else {
    res = await db.prepare(
      "INSERT INTO env_pointers (env, version, digest, previous_version, updated_by, updated_at) VALUES (?, ?, ?, NULL, ?, ?) ON CONFLICT(env) DO NOTHING"
    ).bind(envName, version, digest, actorInfo.actor, now).run();
  }
  if (!res || !res.meta || res.meta.changes !== 1) {
    throw rejected(409, "pointer_changed", `${envName} 指针被并发修改，请刷新后重试`);
  }
  // KV 镜像仅供排障，失败不回滚 D1 权威指针，但在审计 detail 里如实记录。
  let mirrorError = "";
  try {
    await kvFor(env, envName).put("pointer:current", JSON.stringify({
      version, digest, updatedAt: now, updatedBy: actorInfo.actor, authoritative: "d1",
    }));
  } catch (e) { mirrorError = String(e && e.message || e); }
  return { previousVersion: currentVersion, alreadyCurrent: false, mirrorError };
}

async function upgradeStatus(db, version, nextStatus, fields = {}) {
  const row = await getVersionRow(db, version);
  if (!row) return;
  const status = STATUS_RANK[nextStatus] > STATUS_RANK[row.status] ? nextStatus : row.status;
  const sets = ["status = ?"];
  const binds = [status];
  for (const [col, val] of Object.entries(fields)) { sets.push(`${col} = ?`); binds.push(val); }
  binds.push(version);
  await db.prepare(`UPDATE config_versions SET ${sets.join(", ")} WHERE version = ?`).bind(...binds).run();
}

export function createService(env) {
  async function db() {
    requireBindings(env, ["DB"]);
    await ensureSchema(env.DB);
    return env.DB;
  }

  return {
    async overview() {
      const database = await db();
      const [test, prod] = await Promise.all([getPointer(database, "test"), getPointer(database, "prod")]);
      const count = await database.prepare("SELECT COUNT(*) AS n FROM config_versions").first();
      let draft = null;
      if (env.CONFIG_TEST) {
        const raw = await env.CONFIG_TEST.get("draft:current");
        if (raw) { try { const d = JSON.parse(raw); draft = { updatedBy: d.updatedBy, updatedAt: d.updatedAt, baseVersion: d.baseVersion ?? null }; } catch { draft = { corrupt: true }; } }
      }
      return {
        pointers: { test, prod },
        versionCount: count ? count.n : 0,
        draft,
        bindings: {
          DB: Boolean(env.DB), CONFIG_TEST: Boolean(env.CONFIG_TEST), CONFIG_PROD: Boolean(env.CONFIG_PROD),
          accessConfigured: Boolean(env.ACCESS_TEAM_DOMAIN && env.ACCESS_AUD),
          adminKeyConfigured: Boolean(env.ADMIN_KEY),
        },
      };
    },

    async listVersions(limit = 50) {
      const database = await db();
      const n = Math.max(1, Math.min(200, limit | 0 || 50));
      const { results } = await database.prepare("SELECT * FROM config_versions ORDER BY version DESC LIMIT ?").bind(n).all();
      const [test, prod] = await Promise.all([getPointer(database, "test"), getPointer(database, "prod")]);
      return {
        pointers: { test, prod },
        versions: (results || []).map((r) => ({
          ...r,
          summary: safeJson(r.summary_json),
          isTestCurrent: Boolean(test && test.version === r.version),
          isProdCurrent: Boolean(prod && prod.version === r.version),
        })),
      };
    },

    async versionContent(version, source = "test") {
      assertEnvName(source);
      const database = await db();
      const row = await getVersionRow(database, version);
      if (!row) throw new ApiError(404, "version_not_found", `版本 v${version} 不存在`);
      const found = await readKvEnvelope(kvFor(env, source), version);
      if (!found) throw new ApiError(404, "content_not_in_env", `版本 v${version} 内容不在 ${source} 命名空间（未发布到该环境）`);
      await verifyEnvelope(found.envelope, row.digest, version);
      return found.envelope;
    },

    async getDraft() {
      const kv = kvFor(env, "test");
      const raw = await kv.get("draft:current");
      if (!raw) return null;
      try { return JSON.parse(raw); } catch { throw new ApiError(500, "draft_corrupt", "草稿已损坏，请重新编辑保存"); }
    },
    async saveDraft(actorInfo, { config, baseVersion = null }) {
      const kv = kvFor(env, "test");
      const normalized = normalizeConfig(config);
      const draft = { config: normalized, baseVersion, updatedBy: actorInfo.actor, updatedAt: Date.now() };
      await kv.put("draft:current", JSON.stringify(draft));
      return draft;
    },
    async deleteDraft() {
      await kvFor(env, "test").delete("draft:current");
      return { deleted: true };
    },

    // 建新版本：先在 D1 占号（status=creating），再写 KV 不可变内容，最后置 draft。
    // KV 写失败则该版本号作废（status=failed，永不复用），避免同号不同内容。
    async createVersion(actorInfo, { config, note = "" }) {
      const database = await db();
      const kv = kvFor(env, "test");
      const normalized = normalizeConfig(config);
      const digest = await configDigest(normalized);
      const now = Date.now();
      const row = await database.prepare(
        "INSERT INTO config_versions (version, digest, schema_version, status, note, summary_json, created_by, created_at) SELECT COALESCE(MAX(version), 0) + 1, ?, ?, 'creating', ?, ?, ?, ? FROM config_versions RETURNING version"
      ).bind(digest, SCHEMA_VERSION, String(note || "").slice(0, 200), JSON.stringify(summarize(normalized)), actorInfo.actor, now).first();
      const version = row.version;
      const envelope = { version, digest, schemaVersion: SCHEMA_VERSION, createdAt: now, createdBy: actorInfo.actor, note: String(note || "").slice(0, 200), config: normalized };
      try {
        const existing = await readKvEnvelope(kv, version);
        if (existing) await verifyEnvelope(existing.envelope, digest, version);
        else await kv.put(versionKey(version), JSON.stringify(envelope));
      } catch (err) {
        await database.prepare("UPDATE config_versions SET status = 'failed' WHERE version = ?").bind(version).run().catch(() => {});
        await audit(database, actorInfo, { action: "create_version", env: "test", version, digest, result: "failed", detail: { message: String(err.message || err) } }).catch(() => {});
        throw err;
      }
      await database.prepare("UPDATE config_versions SET status = 'draft' WHERE version = ?").bind(version).run();
      await audit(database, actorInfo, { action: "create_version", env: "test", version, digest, result: "completed", detail: { note: envelope.note, summary: summarize(normalized) } });
      return { version, digest, status: "draft", summary: summarize(normalized) };
    },

    async publishTest(actorInfo, { version, expectedTestVersion } = {}) {
      const database = await db();
      return audited(database, actorInfo, { action: "publish_test", env: "test", version: version ?? null }, async ({ begin }) => {
        if (!Number.isInteger(version)) throw rejected(400, "bad_request", "version 必须是整数");
        const row = await getVersionRow(database, version);
        if (!row || row.status === "creating" || row.status === "failed") throw rejected(404, "version_not_found", `版本 v${version} 不存在或创建失败`);
        const found = await readKvEnvelope(kvFor(env, "test"), version);
        if (!found) throw rejected(409, "content_missing", `版本 v${version} 内容不在测试命名空间，无法发布`);
        await verifyEnvelope(found.envelope, row.digest, version);
        await begin({ digest: row.digest });
        const r = await setPointer(env, database, "test", version, row.digest, actorInfo, expectedTestVersion);
        await upgradeStatus(database, version, "test_published", { test_published_by: actorInfo.actor, test_published_at: Date.now() });
        return {
          previousVersion: r.previousVersion,
          detail: { alreadyCurrent: r.alreadyCurrent, mirrorError: r.mirrorError || undefined, propagation: "kv-eventual" },
          data: { env: "test", version, digest: row.digest, previousVersion: r.previousVersion, alreadyCurrent: r.alreadyCurrent },
        };
      });
    },

    // 标记测试通过：绑定当前测试指针的版本+摘要，记录操作者与时间。提升生产时逐项核对。
    async markTestPassed(actorInfo, { version, digest } = {}) {
      const database = await db();
      return audited(database, actorInfo, { action: "test_passed", env: "test", version: version ?? null, digest: digest || "" }, async ({ begin }) => {
        const pointer = await getPointer(database, "test");
        if (!pointer) throw rejected(409, "not_published_to_test", "测试环境尚无发布版本，不能标记通过");
        if (pointer.version !== version) throw rejected(409, "test_version_mismatch", `当前测试版本是 v${pointer.version}，不是 v${version}`);
        if (!digest || digest !== pointer.digest) throw rejected(409, "digest_mismatch", "提交的摘要与当前测试版本摘要不一致");
        const row = await getVersionRow(database, version);
        if (!row || !row.test_published_at) throw rejected(409, "not_published_to_test", `版本 v${version} 未发布到测试`);
        await begin();
        await upgradeStatus(database, version, "test_passed", {
          test_passed_by: actorInfo.actor, test_passed_at: Date.now(), test_passed_digest: digest,
        });
        return { detail: {}, data: { version, digest, testPassedBy: actorInfo.actor, testPassedAt: Date.now() } };
      });
    },

    // 提升生产：二次确认参数 + 测试指针一致 + 测试通过摘要一致，缺一不可（服务端强制，界面绕不过）。
    async promoteProd(actorInfo, { version, digest, confirm, confirmEnv, expectedProdVersion } = {}) {
      const database = await db();
      return audited(database, actorInfo, { action: "promote_prod", env: "prod", version: version ?? null, digest: digest || "" }, async ({ begin }) => {
        if (confirm !== true || confirmEnv !== "prod") {
          throw rejected(400, "confirmation_required", "提升生产需要二次确认参数 confirm:true 且 confirmEnv:\"prod\"");
        }
        if (!Number.isInteger(version) || !digest) throw rejected(400, "bad_request", "version 与 digest 必填");
        const testPointer = await getPointer(database, "test");
        if (!testPointer || testPointer.version !== version) {
          throw rejected(409, "not_current_test_version", `只能提升当前测试版本（当前测试 v${testPointer ? testPointer.version : "无"}），请先发布到测试并验收`);
        }
        const row = await getVersionRow(database, version);
        if (!row) throw rejected(404, "version_not_found", `版本 v${version} 不存在`);
        if (!row.test_passed_at || row.test_passed_digest !== digest || testPointer.digest !== digest || row.digest !== digest) {
          throw rejected(409, "test_not_passed", "该版本未标记测试通过，或摘要与测试通过记录不一致");
        }
        const found = await readKvEnvelope(kvFor(env, "test"), version);
        if (!found) throw rejected(409, "content_missing", `版本 v${version} 内容不在测试命名空间`);
        await verifyEnvelope(found.envelope, digest, version);
        await begin();
        // 内容逐字复制进生产命名空间（真隔离：提升前生产 KV 里没有这份内容）；已存在则必须同摘要。
        const prodKv = kvFor(env, "prod");
        const existing = await readKvEnvelope(prodKv, version);
        if (existing) await verifyEnvelope(existing.envelope, digest, version);
        else await prodKv.put(versionKey(version), found.raw);
        const r = await setPointer(env, database, "prod", version, digest, actorInfo, expectedProdVersion);
        await upgradeStatus(database, version, "prod_published", { prod_published_by: actorInfo.actor, prod_published_at: Date.now() });
        return {
          previousVersion: r.previousVersion,
          detail: { alreadyCurrent: r.alreadyCurrent, mirrorError: r.mirrorError || undefined, testPassedBy: row.test_passed_by, testPassedAt: row.test_passed_at, propagation: "kv-eventual" },
          data: { env: "prod", version, digest, previousVersion: r.previousVersion, alreadyCurrent: r.alreadyCurrent },
        };
      });
    },

    // 回滚 = 把指针指回旧的不可变版本；同样是发布操作，生产回滚同样要二次确认并审计。
    async rollback(actorInfo, { env: envName, version, confirm, confirmEnv, expectedVersion, reason = "" } = {}) {
      assertEnvName(envName);
      const database = await db();
      return audited(database, actorInfo, { action: "rollback", env: envName, version: version ?? null }, async ({ begin }) => {
        if (envName === "prod" && (confirm !== true || confirmEnv !== "prod")) {
          throw rejected(400, "confirmation_required", "生产回滚需要二次确认参数 confirm:true 且 confirmEnv:\"prod\"");
        }
        if (!Number.isInteger(version)) throw rejected(400, "bad_request", "version 必须是整数");
        const pointer = await getPointer(database, envName);
        if (!pointer) throw rejected(409, "not_published", `${envName} 环境尚无发布版本，无可回滚`);
        if (pointer.version === version) throw rejected(409, "already_current", `v${version} 已是 ${envName} 当前版本`);
        const row = await getVersionRow(database, version);
        if (!row) throw rejected(404, "version_not_found", `版本 v${version} 不存在`);
        const found = await readKvEnvelope(kvFor(env, envName), version);
        if (!found) throw rejected(409, "content_not_in_env", `版本 v${version} 从未发布到 ${envName}，不能回滚到它`);
        await verifyEnvelope(found.envelope, row.digest, version);
        if (envName === "prod" && row.test_passed_digest !== row.digest) {
          throw rejected(409, "test_not_passed", "目标版本没有测试通过记录，拒绝回滚到它");
        }
        await begin({ digest: row.digest });
        const r = await setPointer(env, database, envName, version, row.digest, actorInfo, expectedVersion);
        return {
          previousVersion: r.previousVersion,
          detail: { reason: String(reason || "").slice(0, 200), mirrorError: r.mirrorError || undefined, propagation: "kv-eventual" },
          data: { env: envName, version, digest: row.digest, previousVersion: r.previousVersion },
        };
      });
    },

    async listOperations({ limit = 50, env: envName = "", action = "" } = {}) {
      const database = await db();
      const n = Math.max(1, Math.min(200, limit | 0 || 50));
      const where = [];
      const binds = [];
      if (envName) { where.push("env = ?"); binds.push(envName); }
      if (action) { where.push("action = ?"); binds.push(action); }
      const sql = `SELECT * FROM operations ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY id DESC LIMIT ?`;
      const { results } = await database.prepare(sql).bind(...binds, n).all();
      return { operations: (results || []).map((r) => ({ ...r, detail: safeJson(r.detail_json) })) };
    },

    // 客户端拉配置：D1 指针定版本 → 对应命名空间取不可变内容 → schema+摘要双校验后才下发。
    async clientConfig(envName) {
      assertEnvName(envName);
      const database = await db();
      const pointer = await getPointer(database, envName);
      if (!pointer) throw new ApiError(404, "config_not_published", `${envName} 环境尚未发布任何配置版本`);
      const found = await readKvEnvelope(kvFor(env, envName), pointer.version);
      if (!found) throw new ApiError(503, "content_missing", `指针指向 v${pointer.version} 但内容缺失，客户端应保留本地旧配置`);
      await verifyEnvelope(found.envelope, pointer.digest, pointer.version);
      const config = found.envelope.config;
      return {
        ok: true,
        env: envName,
        version: pointer.version,
        digest: pointer.digest,
        schemaVersion: config.schemaVersion,
        publishedAt: pointer.updated_at,
        publishedBy: pointer.updated_by,
        config,
        legacy: legacyView(config),
      };
    },
  };
}

function safeJson(s) { try { return JSON.parse(s || "{}"); } catch { return {}; } }
