// GET/PUT/DELETE /api/admin/draft —— 编辑草稿（存测试命名空间 draft:current，可变；正式版本走 versions）
import { handleGetDraft, handleSaveDraft, handleDeleteDraft } from "../../_lib/handlers.js";
export const onRequestGet = handleGetDraft;
export const onRequestPut = handleSaveDraft;
export const onRequestDelete = handleDeleteDraft;
