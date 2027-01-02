// GET /api/admin/analytics?days=7 —— 工作台数据页（与其它 admin 接口同一鉴权）
import { handleAnalytics } from "../../_lib/handlers.js";
export const onRequestGet = handleAnalytics;
