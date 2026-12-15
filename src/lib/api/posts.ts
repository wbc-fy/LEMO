/** 保留现有导入路径。各模块的维护边界见 docs/MODULES.md。 */
export {
  matchCategory,
  getPosts,
  getPostsPaged,
  filterByKeyword,
  sortPosts,
  buildSearchPostFilter,
  matchSearchPost,
  searchPostsPaged,
  getPlazaFeed,
  getPlazaAds,
  getPlazaFeedPaged,
  getPostById,
  getPostsByAuthor,
  otherAuthorNotes,
  loadMyPosts,
  getPostsByIds,
  getPublicLikes,
  recordPostView,
} from "./posts/queries";
export type {
  ManagedPost,
  PostsPage,
  PlazaPage,
  SearchPostsPage,
} from "./posts/queries";
export {
  subscribeComments,
  getComments,
  addComment,
  deleteComment,
} from "./posts/comments";
export {
  COMMENT_REACTIONS,
  EMPTY_COMMENT_ENGAGEMENT,
  getCommentEngagement,
  getCommentEngagementOne,
  toggleCommentReaction,
} from "./posts/commentReactions";
export type { CommentEngagement } from "./posts/commentReactions";
export {
  getLocalPosts,
  reconcileLocalPosts,
  getVisibleLocalPosts,
} from "./posts/local";
export {
  addLocalPost,
  publishPost,
  savePost,
  deletePost,
  republishDraft,
} from "./posts/publishing";
export {
  postDraftOwnerId,
  readPostDraft,
  writePostDraft,
  clearPostDraft,
  saveDraftPost,
  isDraftOnServer,
  dropServerDraft,
} from "./posts/drafts";
