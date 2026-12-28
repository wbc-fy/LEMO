import { prepareUpload } from "../api/core/media";
import { sessionUserId } from "../pocketbase";
import { noteArtCover } from "../noteCovers";
import type { Post, CoverStyle } from "../types";
import { communityCall, connectedSubject } from "./session";

type Article = Pick<Post, "title" | "board" | "kitId" | "tags" | "siteTags"> & { excerpt: string; cover?: CoverStyle };
type Receipt = {
  id: string; updated: number; status: "draft" | "pending";
  images: number; coverIndex: number | null; post: Article;
};

// 只允许发布内容字段，作者、权限、时间和计数由社区服务决定。
function content(post: Post): Article {
  const c = post.covers[0];
  return {
    title: post.title, excerpt: post.excerpt ?? "", board: post.board, tags: post.tags,
    siteTags: post.siteTags, kitId: post.kitId,
    cover: c ? { gradient: c.gradient, emoji: c.emoji, noteArt: c.noteArt, focus: c.focus } : undefined,
  };
}

function account(owner = sessionUserId()) {
  const subject = connectedSubject(owner);
  function check() {
    if (!owner || sessionUserId() !== owner || !subject || subject !== connectedSubject(owner))
      throw Error("账号已变化，请重新进入");
  }
  check();
  return async function send<T>(metadata: object, files: File[] = []) {
    check();
    const form = new FormData();
    form.append("metadata", JSON.stringify(metadata));
    for (const file of files) form.append("photo", file, "image");
    const result = await communityCall<T>(subject, "/v1/publications", form);
    check();
    return result;
  };
}

// 复用上传预处理。失败保留表单和同一投稿编号，重试仅复用该文件的压缩结果。
const prepared = new WeakMap<File, File>();
export async function submitPublication(post: Post, files: File[], coverIndex: number,
  progress?: (message: string) => void, rightsPayload?: string) {
  const send = account(post.authorId);
  if (!rightsPayload) throw Error("请确认图文来源与授权");
  const rights: unknown = JSON.parse(rightsPayload);
  const images: File[] = [];
  for (const file of files)
    images.push(await prepareUpload(file, images.length, files.length, { prepared, progress }));
  progress?.("正在提交图文");
  const index = files.length ? coverIndex : null;
  const row = await send<Receipt>({ action: "submit", id: post.id, post: content(post), rights, coverIndex: index }, images);
  if (row?.status !== "pending" || row.id !== post.id || row.images !== images.length || row.coverIndex !== index)
    throw Error("提交回执不完整，请保留原稿重试");
  return { mode: "remote" as const, pending: true };
}

export async function savePublicationDraft(post: Post) {
  const row = await account(post.authorId)<Receipt>({ action: "draft", id: post.id, post: content(post) });
  return { ok: row?.status === "draft" && row.id === post.id };
}

export async function removePublication(id: string, owner: string | null, draftOnly = false) {
  if (!id.startsWith("intl_")) throw Error("旧稿请在原站管理");
  const result = await account(owner)<{ok:boolean}>({ action: draftOnly ? "dropDraft" : "delete", id });
  if (result?.ok !== true) throw Error("未能确认删除结果");
  return result;
}

function asPost(row: Receipt, owner: string) {
  const time = new Date(row.updated).toISOString();
  const avatar: CoverStyle = { gradient: ["#2e65cf", "#7aa5f0"] };
  const { cover, ...post } = row.post;
  const item: Post & { updatedAt: string } = {
    ...post, id: row.id, status: row.status, kind: "gallery", authorId: owner,
    authorName: "我", authorAvatar: avatar, time, lastReplyTime: time, updatedAt: time,
    likes: 0, views: 0, comments: [], covers: [noteArtCover(cover?.noteArt) ?? cover ?? avatar],
  };
  return item;
}

export async function inspectPublication(id: string) {
  const owner = sessionUserId();
  if (!owner || !id.startsWith("intl_")) return;
  const row = await account(owner)<Receipt>({ action: "inspect", id });
  if (row.id !== id) throw Error("稿件信息不一致");
  return asPost(row, owner);
}

// 预览只按本人列表给出的版本读取，图片不经过共享照片服务或持久化缓存。
export async function readPending(owner: string, id: string, updated: number) {
  const send = account(owner);
  const row = await send<Receipt>({ action: "inspect", id });
  if (row.id !== id || row.status !== "pending" || row.updated !== updated ||
      !Number.isInteger(row.images) || row.images < 0 || row.images > 9 ||
      (row.images && (row.coverIndex === null || !Number.isInteger(row.coverIndex) ||
        row.coverIndex < 0 || row.coverIndex >= row.images))) throw Error("稿件已变化，请刷新列表");
  return {
    title: row.post.title, text: row.post.excerpt, count: row.images, first: row.coverIndex ?? 0,
    async image(slot: number) {
      if (!Number.isInteger(slot) || slot < 0 || slot >= row.images) throw Error("图片不存在");
      const data = await send<{id:string; slot:number; updated:number; jpeg:string}>({ action: "preview", id, slot, updated });
      if (data.id !== id || data.updated !== updated || data.slot !== slot ||
          typeof data.jpeg !== "string" || data.jpeg.length > 2_000_000 ||
          !/^\/9j\/[A-Za-z0-9+/]+=*$/.test(data.jpeg)) throw Error("图片预览不可用");
      return "data:image/jpeg;base64," + data.jpeg;
    },
  };
}

export async function ownPublications(owner: string) {
  const result = await account(owner)<{ items: Receipt[] }>({ action: "list" });
  return result.items.map(row => asPost(row, owner));
}
