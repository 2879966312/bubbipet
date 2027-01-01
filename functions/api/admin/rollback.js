// POST /api/admin/rollback —— 回滚 {env,version,confirm,confirmEnv,reason}
import { handleRollback } from "../../_lib/handlers.js";
export const onRequestPost = handleRollback;
