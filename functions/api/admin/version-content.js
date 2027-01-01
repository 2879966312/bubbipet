// GET /api/admin/version-content?version=&source=test|prod —— 查看某版本内容
import { handleVersionContent } from "../../_lib/handlers.js";
export const onRequestGet = handleVersionContent;
