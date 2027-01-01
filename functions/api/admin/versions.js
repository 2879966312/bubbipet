// GET /api/admin/versions 版本列表 / POST 建新版本草稿 {config,note}（生成不可变新版本号）
import { handleListVersions, handleCreateVersion } from "../../_lib/handlers.js";
export const onRequestGet = handleListVersions;
export const onRequestPost = handleCreateVersion;
