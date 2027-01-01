// POST /api/admin/promote-prod —— 提升生产 {version,digest,confirm:true,confirmEnv:"prod"}
import { handlePromoteProd } from "../../_lib/handlers.js";
export const onRequestPost = handlePromoteProd;
