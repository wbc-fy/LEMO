import { createPublishing } from "@lemo/community/publishing";
import { sharedAccount } from "../core/site-routing";
import { requirePhone } from "@/lib/phoneGate";
import { getLocalPosts, markLocalPostPending, unmarkLocalPostPending } from "./local";
import { storageSet } from "../../utils";
import { forumEnabled, forumBoards, storageKeys } from "../../config";
import {
  applyPhotoEdit,
  derivePhotoList,
  remoteBoot,
  rk,
  rowByLegacyId,
  rowByLegacyIdUnique,
  serializeNewPost,
  serializePost,
  uploadPhotoMulti,
} from "../core";
import { pb, sessionUserId } from "../../pocketbase";
import { clearCoverSelection, coversForStore, withPhotoSelection } from "./photos";

export const {
  addLocalPost, publishPost, savePost, deletePost, republishDraft,
} = createPublishing({
  pb: () => pb(), sessionUserId: () => sessionUserId(), sharedAccount: () => sharedAccount,
  forumEnabled: () => forumEnabled, forumBoards: () => forumBoards,
  getLocalPosts: () => getLocalPosts(), storePosts: posts => storageSet(storageKeys.localPosts, posts),
  markLocalPostPending: id => markLocalPostPending(id), unmarkLocalPostPending: ids => unmarkLocalPostPending(ids),
  remoteBoot: () => remoteBoot(), rk: () => rk(), requirePhone: () => requirePhone(),
  rowByLegacyId: (...args) => rowByLegacyId(...args), rowByLegacyIdUnique: (...args) => rowByLegacyIdUnique(...args),
  serializeNewPost: post => serializeNewPost(post), serializePost: post => serializePost(post),
  withPhotoSelection: (...args) => withPhotoSelection(...args),
  clearCoverSelection: covers => clearCoverSelection(covers), coversForStore: covers => coversForStore(covers),
  applyPhotoEdit: (...args) => applyPhotoEdit(...args), derivePhotoList: (...args) => derivePhotoList(...args),
  uploadPhotoMulti: (...args) => uploadPhotoMulti(...args),
});
