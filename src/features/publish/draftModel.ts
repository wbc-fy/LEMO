import { forumEnabled, postCategories } from "@/lib/config";
import { noteArtCovers } from "@/lib/noteCovers";
import type { PublishFormValues } from "@/lib/formSchemas";
import type { CoverStyle, Post, PostDraftSnapshot } from "@/lib/types";

/** 旧草稿使用 0–5，保留原索引；未主动选图的文字帖不自动添加插画。 */
export const LEGACY_COVERS: CoverStyle[] = [
  { gradient: ["#ff2442", "#ff8fa3"], emoji: "📸" },
  { gradient: ["#2e65cf", "#7aa5f0"], emoji: "🤖" },
  { gradient: ["#b45309", "#e8a04c"], emoji: "🛠️" },
  { gradient: ["#257a55", "#6fc79a"], emoji: "🎨" },
  { gradient: ["#6b46c1", "#b794f4"], emoji: "✨" },
  { gradient: ["#3f3f46", "#a1a1aa"], emoji: "⚙️" },
];

export const COVER_PRESETS = [...LEGACY_COVERS, ...noteArtCovers];

/** 可编辑字段拼成内容指纹：与上次落盘一致就不必再写服务器 */
export function draftSig(v: {
  title: string;
  content: string;
  dest: string;
  category: string;
  kitId?: string;
  siteTags?: string[];
  coverIdx: number;
}): string {
  return JSON.stringify([v.title, v.content, v.dest, v.category, v.coverIdx, v.kitId || "", v.siteTags ?? []]);
}

/** 从正文提取 #话题 作为标签（最多 5 个，去重） */
export function extractTags(text: string): string[] {
  const tags = [...text.matchAll(/#([^#\s]+)/g)].map((m) => m[1]);
  return [...new Set(tags)].slice(0, 5);
}

/** 分类 chip → 写库标签：**只落白名单里的第一个（规范值）**。
 *  别名（如「机甲娘」归「机娘」）是读取端的宽容，不是写入端的形态——写入统一规范值，
 *  将来改别名表不用回改历史数据。 */
function categoryTag(category: string): string[] {
  /* 「其他」是读取端的兜底分类（config 里 tags 为空），写入端不给它落标签 */
  const hit = postCategories.find((c) => c.key === category && c.tags.length > 0);
  const first: string | undefined = hit?.tags[0];
  return first ? [first] : [];
}

/** 已有标签 → 分类 chip 初值（编辑预填）：命中任一类别名即算该类，多类命中取白名单靠前者 */
export function categoryOfTags(tags?: string[]): string {
  const list = tags ?? [];
  return postCategories.find((c) => c.tags.some((t) => list.includes(t)))?.key ?? "";
}

/** 分类标签并入正文 #话题：分类排在前。
 *  **上限随分类放宽一格（5 → 6）**：extractTags 的 5 个上限是给作者的话题预算，
 *  分类是系统加的规范值，不该占作者的额度——否则正文打满 5 个话题时，第 5 个会被
 *  静默挤掉（作者看不出少了什么）。去重后总数自然收敛：作者自己打了 #机甲 又选了
 *  「机甲」分类时仍是一个。 */
export function mergeCategoryTags(category: string, content: string): string[] {
  const cat = categoryTag(category);
  return [...new Set([...cat, ...extractTags(content)])].slice(0, 5 + (cat.length ? 1 : 0));
}

/** Post → 表单初值（编辑预填）：广场帖映射回"发现"，插画按标识匹配，旧封面按渐变起色匹配。
 *  批次14 多图：图片不进 RHF 表单——`photos.init(post.photos, covers[0].url)` 在编辑
 *  加载效果里喂状态机（AddItemSheet 批次13④ 同款），customCoverDataUrl 键已退役。 */
export function postToForm(p: Post): PublishFormValues {
  const coverIdx = COVER_PRESETS.findIndex(
    (c) => p.covers?.[0]?.noteArt ? c.noteArt === p.covers[0].noteArt : c.gradient[0] === p.covers?.[0]?.gradient?.[0]
  );
  return {
    kitId: p.kitId,
    siteTags: p.siteTags,
    title: p.title,
    content: p.excerpt ?? "",
    dest: p.board === "广场" || (!forumEnabled && p.status === "draft") ? "发现" : p.board,
    coverIdx: coverIdx >= 0 ? coverIdx : 0,
  };
}

export type DraftAuthor = { id: string; name: string; handle: string; avatar: CoverStyle };

/** 只有正式发布才决定是否精选，保存草稿时始终关闭。 */
export function buildDraftPost(snap: PostDraftSnapshot, ownerId: string, me: DraftAuthor | null): Post {
  const now = new Date().toISOString();
  return {
    id: snap.legacyId,
    kitId: snap.kitId,
    siteTags: snap.siteTags,
    board: snap.dest === "发现" ? "广场" : snap.dest,
    kind: "gallery",
    title: snap.title.trim(),
    authorId: me?.id ?? ownerId,
    authorName: me?.name || me?.handle || "朱雀流",
    authorAvatar: me?.avatar ?? COVER_PRESETS[1],
    time: now,
    lastReplyTime: now,
    likes: 0,
    views: 0,
    excerpt: snap.content.trim() || undefined,
    covers: [COVER_PRESETS[snap.coverIdx] ?? COVER_PRESETS[0]],
    tags: mergeCategoryTags(snap.category, snap.content),
    comments: [],
    featured: false,
  };
}
