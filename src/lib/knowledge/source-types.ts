/**
 * 知识来源类型（协议与站内注册表共用）。
 *
 * - `user_help`：`docs/help/*.md` 站内帮助；
 * - `model_profile`：`docs/models/profiles/<canonicalId>.md` 模型档案事实摘要；
 * - `model_guide`：`docs/models/guides/<slug>.md` 乐模编辑部原创制作资料。
 *
 * 服务端只按 `source_id` 派发类型，不信任检索响应里的 `source_type`。
 */
export const KNOWLEDGE_SOURCE_TYPES = ["user_help", "model_profile", "model_guide"] as const;

export type KnowledgeSourceType = (typeof KNOWLEDGE_SOURCE_TYPES)[number];
