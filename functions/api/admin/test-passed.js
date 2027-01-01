// POST /api/admin/test-passed —— 标记测试通过 {version,digest}
import { handleTestPassed } from "../../_lib/handlers.js";
export const onRequestPost = handleTestPassed;
