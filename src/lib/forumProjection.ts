/**
 * 论坛列表字段投影（默认开启）。
 *
 * 回退：NEXT_PUBLIC_LEMO_FORUM_PROJECTION=0（构建/启动时内联；改值需重启 dev/重建）。
 * 开启后 getPostsPaged 的 posts 列表与 overlayAuthors 的 users 批查只取卡片所需字段；
 * 关闭时行为与现状完全一致（不传 fields）。
 *
 * 清单依据与实验证据见 experiments/backend-lab-r2/docs/projection-report.md。
 */
export const FORUM_POST_FIELDS = [
  "id", "legacyId", "collectionId", "collectionName",
  "board", "kind", "title", "authorId", "authorName", "authorAvatar",
  "time", "lastReplyTime", "views", "repliesCount", "likes", "status",
  "covers", "isAd", "adLabel", "pinned", "essence", "photo",
].join(",");

// 广场与搜索还展示标签、摘要及关联信息，无需下载评论正文或审核记录。
export const FEED_POST_FIELDS = [FORUM_POST_FIELDS, "tags", "excerpt", "kitId", "linkedModelId",
  "linkedSetIds", "featured", "favorites"].join(",");

export const FORUM_USER_FIELDS = [
  "id", "handle", "name", "platformSample", "avatar", "avatarStyle", "collectionId", "collectionName",
].join(",");

export const forumProjectionEnabled = process.env.NEXT_PUBLIC_LEMO_FORUM_PROJECTION !== "0";
