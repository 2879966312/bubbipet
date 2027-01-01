// GET /api/admin/overview —— 双环境指针/绑定状态总览
import { handleOverview } from "../../_lib/handlers.js";
export const onRequestGet = handleOverview;
