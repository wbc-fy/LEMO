import "server-only";

/**
 * 20 篇正式授权帮助文档的**服务端来源注册表**（P2-E）。
 *
 * 单一职责：把检索响应里的 `source_id` 映射成可展示的可信元数据。
 * - `title` 与 `corpus/authorizations.json` 的授权标题一致；
 * - `href` 目前只指向真实存在的 `/help` 落地页——帮助页没有按文档分节的锚点，
 *   因此**不编造** `#xxx`；
 * - 检索响应里的 `source_url`、模型生成的标题/地址一律不采用。
 *
 * 授权撤回策略：引用在写入时保存 `sourceId`，读取时**重新查本表**；
 * 不在表内的来源（已撤权/非法/伪造）直接丢弃。历史引用不能绕过后续授权。
 */

export type AuthorizedSource = {
  /** 服务端核验的文档标识，例如 docs/help/publish-note.md */
  sourceId: string;
  /** 文件名，例如 publish-note.md */
  file: string;
  /** 公开文档标题（来自 20 篇授权清单） */
  title: string;
  /** 可信站内落地页；当前统一 /help，不造不存在的锚点 */
  href: string;
  /** 授权清单 approved 字段（必须为 true 才可展示/检索） */
  approved: boolean;
  /** 授权清单 license 字段 */
  license: string;
  /** 授权清单 scope 字段 */
  scope: string;
};

export const HELP_LANDING = "/help";
export const ALLOWED_LICENSES: ReadonlySet<string> = new Set(["project", "licensed", "public-domain"]);
export const REQUIRED_SCOPE = "public-user-help";

/**
 * 授权条件（运行时与 CI 一致校验）：
 * approved 必须严格为 true；license 必须在允许集合；scope 必须是 public-user-help。
 * 文档撤权时把 approved 置 false 或删除记录；本函数会立即让来源不可用。
 */
export function isActiveAuthorization(input: {
  approved?: unknown;
  license?: unknown;
  scope?: unknown;
}): boolean {
  return (
    input.approved === true &&
    typeof input.license === "string" &&
    ALLOWED_LICENSES.has(input.license) &&
    input.scope === REQUIRED_SCOPE
  );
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

export const AUTHORIZED_SOURCES: ReadonlyArray<AuthorizedSource> = DOCS.map(([file, title]) => ({
  sourceId: `docs/help/${file}`,
  file,
  title,
  href: HELP_LANDING,
  approved: true,
  license: "project",
  scope: REQUIRED_SCOPE,
}));

const BY_ID = new Map(AUTHORIZED_SOURCES.map((source) => [source.sourceId, source]));
const BY_FILE = new Map(AUTHORIZED_SOURCES.map((source) => [source.file, source]));

/** 精确匹配 `docs/help/<授权文件>.md`；未授权/撤权/非法路径返回 null。 */
export function authorizedSource(sourceId: string): AuthorizedSource | null {
  const value = (sourceId ?? "").trim();
  if (!value) return null;
  const source = BY_ID.get(value);
  if (!source || !isActiveAuthorization(source)) return null;
  return source;
}

/** 授权文件名 → 来源；供证据构造/测试使用。 */
export function authorizedSourceByFile(file: string): AuthorizedSource | null {
  const source = BY_FILE.get((file ?? "").trim());
  if (!source || !isActiveAuthorization(source)) return null;
  return source;
}
