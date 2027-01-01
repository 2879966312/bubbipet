// POST /api/admin/publish-test —— 发布到测试 {version}
import { handlePublishTest } from "../../_lib/handlers.js";
export const onRequestPost = handlePublishTest;
