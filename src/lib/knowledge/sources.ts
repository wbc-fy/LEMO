import "server-only";
import business from "../public-business.json";

import { MODEL_GUIDES, MODEL_PROFILES, modelProfileTitle } from "../models/catalog";
import type { KnowledgeSourceType } from "./source-types";

/**
 * 站内知识来源注册表（P2-E + P3 最小接入）。
 *
 * 单一职责：把检索响应里的 `source_id` 映射成可展示的可信元数据。
 * - `title` 由服务端注册表重建，不采用模型输出；
 * - `href` 只指向真实存在的站内页面：
 *   - 帮助文档统一 `/help`（帮助页没有分节锚点，因此**不编造** `#xxx`）；
 *   - 模型档案 `/models/<canonicalId>`、制作资料 `/models/<slug>`（P3 页面已落地）；
 * - 检索响应里的 `source_url` 一律不采用。
 *
 * 授权口径（**按条**校验，不因为 scope 合法就放行任意 license）：
 * - `public-user-help`：project / licensed / public-domain（既有 20 篇行为不变）；
 * - `public-model-knowledge`：project（guide）或 public-domain（档案事实摘要）。
 *
 * 授权撤回策略：引用在写入时保存 `sourceId`，读取时**重新查本表**；
 * 不在表内的来源（已撤权/非法/伪造）直接丢弃。历史引用不能绕过后续授权。
 */

export type AuthorizedSource = {
  /** 服务端核验的文档标识，例如 docs/help/publish-note.md 或 docs/models/profiles/<id>.md */
  sourceId: string;
  /** 文件名，例如 decal.md */
  file: string;
  /** 公开资料标题（help 来自 20 篇授权清单；档案为“系列 比例 中文名”；guide 来自 pilot.json） */
  title: string;
  /** 可信站内落地页 */
  href: string;
  /** 授权清单 approved 字段（必须为 true 才可展示/检索） */
  approved: boolean;
  /** 授权清单 license 字段 */
  license: string;
  /** 授权清单 scope 字段 */
  scope: string;
  /** 由 sourceId 派发的来源类型（不信任响应里的 source_type） */
  sourceType: KnowledgeSourceType;
};

export const HELP_LANDING = business.help.href;
export const MODEL_LANDING = "/models";
export const HELP_SCOPE = "public-user-help";
export const MODEL_SCOPE = "public-model-knowledge";
/** 兼容旧引用；新代码请用 HELP_SCOPE / MODEL_SCOPE。 */
export const REQUIRED_SCOPE = HELP_SCOPE;
export const ALLOWED_LICENSES: ReadonlySet<string> = new Set(["project", "licensed", "public-domain"]);

const HELP_LICENSES: ReadonlySet<string> = new Set(["project", "licensed", "public-domain"]);
const MODEL_LICENSES: ReadonlySet<string> = new Set(["project", "public-domain"]);

/**
 * 授权条件（运行时与 CI 一致校验）：
 * - approved 必须严格为 true；
 * - license 必须在全局允许集合；
 * - scope 只接受两种已登记 scope，并按该 scope 的 license 集合逐条校验；
 * - 未知 scope 一律拒绝（**不是**“任意 scope 都行”）。
 */
export function isActiveAuthorization(input: {
  approved?: unknown;
  license?: unknown;
  scope?: unknown;
}): boolean {
  if (input.approved !== true) return false;
  if (typeof input.license !== "string" || typeof input.scope !== "string") return false;
  if (!ALLOWED_LICENSES.has(input.license)) return false;
  if (input.scope === HELP_SCOPE) return HELP_LICENSES.has(input.license);
  if (input.scope === MODEL_SCOPE) return MODEL_LICENSES.has(input.license);
  return false;
}

const DOCS: ReadonlyArray<[file: string, title: string]> = [
  ["agent-entry.md", "小乐入口"],
  ["agent-history.md", "对话历史"],
  ["agent-limits.md", "小乐使用限制"],
  ["build.md", "3D 预拼装"],
  ["cabinet.md", "展柜"],
  ["drafts.md", "草稿箱"],
  ["favorites.md", "收藏与喜欢"],
  ["feedback.md", "建议与反馈"],
  ["filing.md", "备案信息"],
  ["follows.md", "关注与粉丝"],
  ["messages.md", "私信与拉黑"],
  ["mod-part-preview.md", "改件预览"],
  ["my-posts.md", "我的笔记"],
  ["notifications.md", "通知"],
  ["profile.md", "账号与资料"],
  ["publish-mod-part.md", "投稿改件"],
  ["publish-note.md", "发布笔记"],
  ["reports.md", "举报"],
  ["search.md", "搜索"],
  ["tools.md", "工具箱"],
];

/** 既有 20 篇帮助文档；行为与 P2 完全一致。 */
export const HELP_SOURCES: ReadonlyArray<AuthorizedSource> = DOCS.filter(([file]) => business.privateMessages || file !== "messages.md").map(([file, title]) => ({
  sourceId: `docs/help/${file}`,
  file,
  title,
  href: HELP_LANDING,
  approved: true,
  license: "project",
  scope: HELP_SCOPE,
  sourceType: "user_help",
}));

/** 105 条模型档案：只登记公开事实，license=public-domain。 */
export const MODEL_PROFILE_SOURCES: ReadonlyArray<AuthorizedSource> = MODEL_PROFILES.map((profile) => ({
  sourceId: `docs/models/profiles/${profile.canonicalId}.md`,
  file: `${profile.canonicalId}.md`,
  title: modelProfileTitle(profile),
  href: `${MODEL_LANDING}/${profile.canonicalId}`,
  approved: true,
  license: "public-domain",
  scope: MODEL_SCOPE,
  sourceType: "model_profile",
}));

/** 70 篇乐模编辑部原创制作资料，license=project。 */
export const MODEL_GUIDE_SOURCES: ReadonlyArray<AuthorizedSource> = MODEL_GUIDES.map((guide) => ({
  sourceId: `docs/models/guides/${guide.slug}.md`,
  file: guide.file,
  title: guide.title,
  href: `${MODEL_LANDING}/${guide.slug}`,
  approved: true,
  license: "project",
  scope: MODEL_SCOPE,
  sourceType: "model_guide",
}));

export const MODEL_SOURCES: ReadonlyArray<AuthorizedSource> = [
  ...MODEL_PROFILE_SOURCES,
  ...MODEL_GUIDE_SOURCES,
];

/** 全量注册表：20 篇帮助 + 175 条模型资料 = 195。 */
export const AUTHORIZED_SOURCES: ReadonlyArray<AuthorizedSource> = [...HELP_SOURCES, ...MODEL_SOURCES];

const BY_ID = new Map(AUTHORIZED_SOURCES.map((source) => [source.sourceId, source]));
const BY_FILE = new Map(AUTHORIZED_SOURCES.map((source) => [source.file, source]));

/**
 * 按 sourceId 前缀派发来源类型（只做形状判断，授权仍要查表）。
 * 任何含 `..`、反斜杠、绝对路径或未知前缀的值都返回 null。
 */
export function sourceTypeForSourceId(sourceId: string): KnowledgeSourceType | null {
  const value = (sourceId ?? "").trim();
  if (!value) return null;
  // 先做路径安全兜底，再按已登记前缀派发。
  if (value.startsWith("/") || value.includes("..") || value.includes("\\")) return null;
  if (/^docs\/help\/[A-Za-z0-9._-]+\.md$/.test(value)) return "user_help";
  if (/^docs\/models\/profiles\/[a-z0-9]+(?:-[a-z0-9]+)*\.md$/.test(value)) return "model_profile";
  if (/^docs\/models\/guides\/[a-z0-9]+(?:-[a-z0-9]+)*\.md$/.test(value)) return "model_guide";
  return null;
}

function activeSource(source: AuthorizedSource | undefined): AuthorizedSource | null {
  if (!source || !isActiveAuthorization(source)) return null;
  return source;
}

/**
 * 精确匹配 `docs/help/<授权文件>.md`、`docs/models/profiles/<canonicalId>.md`
 * 或 `docs/models/guides/<slug>.md`；未授权/撤权/非法路径返回 null。
 */
export function authorizedSource(sourceId: string): AuthorizedSource | null {
  const value = (sourceId ?? "").trim();
  if (!value) return null;
  const source = activeSource(BY_ID.get(value));
  if (!source) return null;
  // 注册表里的 sourceType 必须与路径前缀一致，防止登记错位。
  if (sourceTypeForSourceId(source.sourceId) !== source.sourceType) return null;
  return source;
}

/** 只查模型资料（档案或 guide）；帮助文档返回 null。 */
export function authorizedModelSource(sourceId: string): AuthorizedSource | null {
  const source = authorizedSource(sourceId);
  if (!source) return null;
  return source.sourceType === "model_profile" || source.sourceType === "model_guide" ? source : null;
}

/** 授权文件名 → 来源；供证据构造/测试使用。 */
export function authorizedSourceByFile(file: string): AuthorizedSource | null {
  const source = BY_FILE.get((file ?? "").trim());
  return source ? authorizedSource(source.sourceId) : null;
}
