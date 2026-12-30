import { createPostCache } from "@lemo/community/local-posts";
import { sharedAccount } from "../core/site-routing";
import type { Post } from "../../types";
import { storageGet, storageSet } from "../../utils";
import { domesticEdition, internationalEdition, storageKeys } from "../../config";
import { q, remoteBoot, rk } from "../core";
import type { Row } from "../core";
import { pb } from "../../pocketbase";
import { withPostPhoto } from "./photos";

/* ---------- 本地发布（发布 → 本地立即可见 + 写穿服务器 → 首页合并展示） ---------- */

/** 读取本机发布的帖子副本（仅客户端有值；SSR 返回空数组） */
export const {
  getLocalPosts, markLocalPostPending, unmarkLocalPostPending, reconcileLocalPosts, getVisibleLocalPosts,
} = createPostCache<Post>({
  split: () => domesticEdition || internationalEdition || sharedAccount,
  readPending: () => window.localStorage.getItem(storageKeys.pendingLocalPosts) ?? "[]",
  get storageKeys() { return storageKeys; },
  storageGet: (key, fallback) => storageGet(key, fallback),
  storageSet: (key, value) => storageSet(key, value),
  remoteBoot: () => remoteBoot(),
  withPostPhoto: (row, post) => withPostPhoto(row, post),
  list: chunk => {
    return pb().collection("posts").getList<Row>(1, chunk.length, {
      filter: chunk.map(id => `legacyId=${q(id)}`).join("||"),
      // id/系统列必请求：PB fields 投影不自动带 id，getURL 缺 id 回空串 →
      // 派生 url 全空且回刷会把副本好 url 覆写成空（2026-11-24 实测）
      fields: "id,legacyId,status,likes,views,repliesCount,collectionId,collectionName,photo,covers",
      requestKey: rk(),
    });
  },
});
