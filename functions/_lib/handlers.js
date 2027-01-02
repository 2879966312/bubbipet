// 路由处理层：鉴权 → 调 service → JSON 响应。functions/api/** 下的每个文件只是薄包装。
import { authenticate } from "./auth.js";
import { createService } from "./service.js";
import { json, errorResponse, readJsonBody } from "./http.js";
import { analyticsSummary } from "./analytics.js";

async function admin(context, fn) {
  try {
    const actorInfo = await authenticate(context.request, context.env);
    const data = await fn(createService(context.env), actorInfo);
    return json({ ok: true, actor: actorInfo.actor, authMethod: actorInfo.authMethod, ...data });
  } catch (err) { return errorResponse(err); }
}
const q = (context, name) => new URL(context.request.url).searchParams.get(name) || "";

export const handleOverview = (c) => admin(c, async (svc) => svc.overview());
export const handleListVersions = (c) => admin(c, async (svc) => svc.listVersions(parseInt(q(c, "limit"), 10) || 50));
export const handleCreateVersion = (c) => admin(c, async (svc, actor) => svc.createVersion(actor, await readJsonBody(c.request)));
export const handleVersionContent = (c) => admin(c, async (svc) => ({
  envelope: await svc.versionContent(parseInt(q(c, "version"), 10), q(c, "source") || "test"),
}));
export const handleGetDraft = (c) => admin(c, async (svc) => ({ draft: await svc.getDraft() }));
export const handleSaveDraft = (c) => admin(c, async (svc, actor) => ({ draft: await svc.saveDraft(actor, await readJsonBody(c.request)) }));
export const handleDeleteDraft = (c) => admin(c, async (svc) => svc.deleteDraft());
export const handlePublishTest = (c) => admin(c, async (svc, actor) => svc.publishTest(actor, await readJsonBody(c.request)));
export const handleTestPassed = (c) => admin(c, async (svc, actor) => svc.markTestPassed(actor, await readJsonBody(c.request)));
export const handlePromoteProd = (c) => admin(c, async (svc, actor) => svc.promoteProd(actor, await readJsonBody(c.request)));
export const handleRollback = (c) => admin(c, async (svc, actor) => svc.rollback(actor, await readJsonBody(c.request)));
export const handleOperations = (c) => admin(c, async (svc) => svc.listOperations({
  limit: parseInt(q(c, "limit"), 10) || 50, env: q(c, "env"), action: q(c, "action"),
}));

// 客户端拉配置（公开只读，无密钥；配置里不许放任何密钥）。
// 缓存：生产短缓存+ETag（发布后最迟约 1 分钟客户端可见，配合 KV 传播延迟如实标注）；
// 测试不缓存，验收时改完立刻能拉到。If-None-Match 命中返回 304 省流量。
export async function handleClientConfig(context) {
  try {
    const envName = context.params && context.params.env;
    const data = await createService(context.env).clientConfig(envName);
    const etag = `"v${data.version}-${data.digest.slice(0, 16)}"`;
    const cacheControl = envName === "prod"
      ? "public, max-age=60, stale-while-revalidate=300"
      : "no-cache";
    const headers = {
      "ETag": etag,
      "Cache-Control": cacheControl,
      "X-Config-Version": String(data.version),
      "X-Config-Digest": data.digest,
      "Access-Control-Allow-Origin": "*",
    };
    if ((context.request.headers.get("if-none-match") || "").trim() === etag) {
      return new Response(null, { status: 304, headers });
    }
    return json(data, 200, headers);
  } catch (err) {
    const res = errorResponse(err);
    res.headers.set("Access-Control-Allow-Origin", "*");
    return res;
  }
}

export const handleAnalytics = (c) => admin(c, async () => ({ analytics: await analyticsSummary(c.env, q(c, "days")) }));
