/**
 * PB 论坛列表字段投影清单（冻结版，2026-11-29）。
 *
 * 语义范围 = **论坛卡片**（PostItem）及其解析链，不是详情页全量：
 *   src/lib/api/posts.ts: getPostsPaged -> parsePostRows -> parseRow(postSchema)
 *     -> withPostPhoto -> derivePhotoList（需要 photo + collectionId/collectionName + id）
 *     -> overlayAuthors（authorId 去重 + users 批查）
 *   src/lib/api/core.ts: withId（legacyId -> id）、derivePhotoList/photoNames、
 *     mapUserRow（handle/name/avatar/avatarStyle/bio/gender/region/verified/official）
 *   src/features/feed/PostItem.tsx: id/title/kind/covers[0]/authorAvatar/authorName/
 *     views/lastReplyTime/repliesCount/pinned/essence/isAd/adLabel
 *
 * 刻意保留 schema 必填但卡片不显示的 time/board/kind：postSchema 不是 optional，
 * 缺列会让 parseRow 返回 null → 整行静默消失。
 * 刻意保留 collectionId/collectionName：PB fields 投影丢系统列会让文件 URL 派生为空。
 * 故意裁掉（B 组收益来源）：excerpt（列表不显示）、comments（卡片用 repliesCount）、
 * tags（分类在服务端过滤）、likes、authorHandle、linked*、featured、status、removedAt、
 * modNote、created/updated（PB 系统列，卡片不用）。
 */
export const POST_FIELDS_B = [
  "id", "legacyId", "collectionId", "collectionName",
  "board", "kind", "title", "authorId", "authorName", "authorAvatar",
  "time", "lastReplyTime", "views", "repliesCount",
  "covers", "isAd", "adLabel", "pinned", "essence", "photo",
].join(",");

export const USER_FIELDS_C = [
  "id", "handle", "name", "avatar", "avatarStyle", "bio", "gender", "region", "collectionId", "collectionName",
  "verified", "official",
].join(",");

export function projectionFields(mode) {
  if (mode === "full") return { posts: "", users: "" };
  if (mode === "posts") return { posts: POST_FIELDS_B, users: "" };
  if (mode === "posts-users") return { posts: POST_FIELDS_B, users: USER_FIELDS_C };
  throw new Error(`未知 projection: ${mode}`);
}

