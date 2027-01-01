// GET /api/config/test | /api/config/prod —— 客户端拉配置（公开只读，带版本号/摘要/ETag）
import { handleClientConfig } from "../../_lib/handlers.js";
export const onRequestGet = handleClientConfig;
