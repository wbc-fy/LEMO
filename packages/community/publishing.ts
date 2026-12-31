import type PocketBase from "pocketbase";
import type { ModelPhoto, Post, CoverStyle } from "@lemo/api-client/domain";
import type { PhotoEdit, PhotoOperations } from "@lemo/api-client/media";
import type { Row } from "@lemo/api-client/records";
import { createPostPhotoTask, publishRow } from "./post-media";

type Lookup = (table: string, id: string) => Promise<(Row & { id: string }) | null>;
type Publishing = PhotoOperations & {
  pb(): PocketBase;
  sessionUserId(): string | null;
  remoteBoot(): Promise<boolean>;
  requirePhone(): Promise<unknown>;
  sharedAccount(): boolean;
  forumEnabled(): boolean;
  forumBoards(): readonly string[];
  internationalEdition(): boolean;
  getLocalPosts(): Post[];
  storePosts(posts: Post[]): boolean;
  markLocalPostPending(id: string): void;
  unmarkLocalPostPending(ids: string[]): void;
  rk(): string;
  rowByLegacyId: Lookup;
  rowByLegacyIdUnique: Lookup;
  serializeNewPost(post: Post): Row;
  serializePost(post: Post): Row;
  withPhotoSelection(post: Post, photos: ModelPhoto[], index: number | null): Post;
  clearCoverSelection(covers: CoverStyle[]): CoverStyle[];
  coversForStore(covers: CoverStyle[]): CoverStyle[];
  submitPublication(post: Post, files: File[], cover: number, progress?: (s: string) => void, rights?: string):
    Promise<{ mode: "remote"; pending?: boolean }>;
  removePublication(id: string, owner: string | null): Promise<{ ok: boolean }>;
};

export function createPublishing({
  pb, sessionUserId, sharedAccount, forumEnabled, forumBoards, internationalEdition, getLocalPosts, storePosts,
  markLocalPostPending, unmarkLocalPostPending, remoteBoot, rk, requirePhone, rowByLegacyId, rowByLegacyIdUnique,
  applyPhotoEdit, derivePhotoList, uploadPhotoMulti, serializeNewPost, serializePost, withPhotoSelection,
  clearCoverSelection, coversForStore, submitPublication, removePublication,
}: Publishing) {
  /**
   * 保存一条发布的帖子：本地置顶插入（立即可见），同时写穿服务器
   * （legacyId=客户端 id，两端同 id，首页合并时按 id 去重）。
   * 图片上传**不在这里**：publishPost 负责 await 上传并把结果折进 finalPost 再落副本
   * （离线/失败时 File 无处可存，诚实提示由发布页承担）。本函数只做文本行的
   * 「本地落盘 + 远程写穿」——离线时 remoteBoot 早退，本地副本仍保证演示闭环。
   */
  function addLocalPost(post: Post): boolean {
    if (internationalEdition()) return false;
    if (!post?.id) return false;
    const all = getLocalPosts();
    const ok = storePosts([post, ...all.filter((item) => item.id !== post.id)]);
    void (async () => {
      if (!(await remoteBoot())) return;
      try {
        const existing = await rowByLegacyId("posts", post.id);
        if (!existing) await pb().collection("posts").create<{ id: string }>(serializeNewPost(post));
        unmarkLocalPostPending([post.id]); // 远程行已确证存在 → 撤销离线豁免
      } catch { /* 弱网静默：本地副本仍保证演示闭环 */ }
    })();
    return ok;
  }

  type RetryPostPhotos = () => Promise<boolean>;

  function rememberSavedPost(post: Post) {
    const all = getLocalPosts();
    storePosts([post, ...all.filter((item) => item.id !== post.id)]);
  }

  const postPhotoTask = createPostPhotoTask<ModelPhoto, Post["covers"][number], Post>({
    capture: post => {
      if (!sharedAccount()) return () => true;
      const token = pb().authStore.token;
      return () => !!token && pb().authStore.token === token && pb().authStore.record?.id === post.authorId;
    },
    withPhotoSelection, clearCoverSelection, rememberSavedPost,
    saveCover: (id, covers) => pb().collection("posts").update(id, { covers: coversForStore(covers) }, { requestKey: rk() }),
  });

  /** 携带照片时保留表单供重试。文字稿仍支持本机暂存；远程行一旦确认，补传只针对该行。 */
  async function publishPost(
    post: Post,
    files: File[] = [],
    coverIndex = 0,
    progress?: (message: string) => void,
    rightsPayload?: string,
  ): Promise<{ mode: "remote" | "local"; pending?: boolean; retryPhotos?: RetryPostPhotos }> {
    if (internationalEdition()) {
      return submitPublication(post, files, coverIndex, progress, rightsPayload);
    }
    const initial = sharedAccount() ? pb().authStore.token : "";
    function saveLocally() {
      if (files.length) throw new Error("暂时无法连接服务器，图片仍在表单中，请联网后重试");
      markLocalPostPending(post.id);
      if (!addLocalPost(post)) throw new Error("本机存储失败，笔记仍在表单中");
      return { mode: "local" as const };
    }
    if (!(await remoteBoot())) return saveLocally();
    await requirePhone();

    const row = await publishRow<Row & {id:string}>(post.authorId,
      () => rowByLegacyId("posts", post.id),
      () => pb().collection("posts").create<Row & { id: string }>({ ...serializeNewPost(post),
        ...(rightsPayload ? { rightsPayload } : {}), ...(files.length ? { hasImages: true } : {}) }),
      () => !sharedAccount() || (!!initial && pb().authStore.token === initial && sessionUserId() === post.authorId));
    if (!row) return saveLocally();

    unmarkLocalPostPending([post.id]);
    const pending = row.status === "pending";
    if (pending) post = { ...post, status: "pending" };
    rememberSavedPost(post);
    if (!files.length) return { mode: "remote", pending };

    const batch = { coverIndex, progress, prepared: new WeakMap<File, File>() };
    const retryPhotos = postPhotoTask(post, row.id, coverIndex, async () => {
      const uploaded = await uploadPhotoMulti("posts", row.id, files, "photo", batch);
      return uploaded?.photos.length === files.length ? uploaded : null;
    });
    return { mode: "remote", pending, retryPhotos: await retryPhotos() ? undefined : retryPhotos };
  }

  /* ---------- 帖子编辑 / 删除（批次3：本人帖子的服务端权威操作） ---------- */
  /* 门控设计（PostManage.tsx）：isRemote && post.authorId === user.id && !isAd。
     为什么离线 mock 内容不开放改删：RSC 服务端读不到 localStorage，墓碑过滤在
     服务端渲染的首页流/详情页全部失效（删了刷新又出现），故编辑/删除只对
     服务器上的真实帖子开放，远程写失败即抛错（不静默假成功，同 addComment）。 */

  /** 编辑笔记时保留服务端计数。图片补传只重试未完成的阶段，避免重复写正文或丢失保留图。 */
  async function savePost(
    post: Post,
    edit?: PhotoEdit | null,
    coverIndex?: number | null,
    { requireExisting = false, progress, rightsPayload }: { rightsPayload?:string; requireExisting?: boolean; progress?: (message: string) => void } = {},
  ): Promise<{ pending?: boolean; retryPhotos?: RetryPostPhotos }> {
    if (internationalEdition()) throw Error("当前稿件不能在这里修改，请保留原稿");
    if (!(await remoteBoot())) {
      throw new Error("离线模式无法保存帖子，请检查网络后重试");
    }
    /* 写路径必须唯一命中：重复 legacyId 时宁可报错，也不能把 A 稿的正文写进 B 稿 */
    const existing = await rowByLegacyIdUnique("posts", post.id);
    if (existing?.status !== "draft" && existing?.status !== "removed") await requirePhone();
    let rowId = "";
    if (existing) {
      // 批次4：likes/views 是服务端权威字段（interactions.pb.js/counters.pb.js 钩子计数），
      // 编辑回写必须剥离，防客户端陈旧快照把真实计数覆盖回去（创建路径保留：新帖从 0 起）。
      const { likes: _likes, views: _views, ...body } = serializePost(post);
      const saved = await pb().collection("posts").update(existing.id, { ...body, ...(rightsPayload?{rightsPayload}:{}), ...(edit?.add.length?{hasImages:true}:{}) });
      if (saved?.status === "pending") post = { ...post, status: "pending" };
      rowId = existing.id;
    } else {
      if (requireExisting || post.status === "draft" || post.status === "pending" || post.status === "removed") {
        throw new Error("原笔记已不存在，无法保存这次编辑。");
      }
      const created = await pb().collection("posts").create<{ id: string; status?: string }>({
        ...serializeNewPost(post),
        ...(rightsPayload ? { rightsPayload } : {}),
        ...(edit?.add.length ? { hasImages: true } : {}),
      });
      if (created.status === "pending") post = { ...post, status: "pending" };
      rowId = created.id;
    }
    unmarkLocalPostPending([post.id]); // upsert 成功 = 服务器确有此行，撤销离线豁免

    if (edit && (edit.add.length || edit.remove.length)) {
      const postBatch = { coverIndex, progress, prepared: new WeakMap<File, File>() };
      const retryPhotos = postPhotoTask(post, rowId, coverIndex, async () => {
        const updated = await applyPhotoEdit("posts", rowId, { ...edit, postBatch });
        return updated ? {
          photos: derivePhotoList(updated),
          cover: Array.isArray(updated.covers) ? updated.covers[0]?.photo : undefined,
        } : null;
      });
      return { pending: post.status === "pending", retryPhotos: await retryPhotos() ? undefined : retryPhotos };
    }

    const selected = coverIndex ?? post.photos?.findIndex((photo) => photo.filename === post.covers[0]?.photo) ?? null;
    rememberSavedPost(post.photos?.length ? withPhotoSelection(post, post.photos, selected) : post);
    return post.status === "pending" ? { pending: true } : {};
  }

  /**
   * 删除帖子：优先按列表带上的真实行 id 删除（`rowId`），否则按 legacyId 唯一定位。
   * 重复 legacyId 时唯一版会抛 AmbiguousLegacyIdError —— 不猜、不删错行。
   * deleteRule 隔离，非本人 404 抛错 → UI 提示；行已不存在视为已删（幂等）。
   * 成功后清理本地副本（防离线兜底路径复活）。
   */
  async function deletePost(id: string, { rowId }: { rowId?: string } = {}): Promise<{ ok: boolean }> {
    if (internationalEdition()) {
      const owner = sessionUserId();
      return removePublication(id, owner);
    }
    if (!(await remoteBoot())) {
      throw new Error("离线模式无法删除帖子，请检查网络后重试");
    }
    if (rowId) {
      try {
        await pb().collection("posts").delete(rowId);
      } catch (err) {
        /* 列表里的行已被别处删掉：幂等成功；其它错误（含越权 404）照常抛 */
        if ((err as { status?: number })?.status !== 404) throw err;
      }
    } else {
      const existing = await rowByLegacyIdUnique("posts", id);
      if (existing) await pb().collection("posts").delete(existing.id);
    }
    const all = getLocalPosts();
    storePosts(all.filter((p) => p.id !== id));
    return { ok: true };
  }

  /**
   * 重新发布草稿：`draft` → `pending`（**不是**直接 published——用户定调：重发进待审队列）。
   * 越权面由服务端兜底：moderation.pb.js R6 只放行作者本人这一个转移，其余 status 改写
   * 一律还原原值，所以前端即使被篡改也跳不过复审。
   * 状态不符不抛错、返回 error 文案（UI 直接 toast），因为「已在审核中」是正常并发态而非故障。
   * 行定位同 deletePost：优先列表带上的真实 rowId，否则 legacyId 唯一命中。
   */
  async function republishDraft(
    id: string,
    { rowId, rightsPayload }: { rowId?: string; rightsPayload?:string } = {}
  ): Promise<{ ok: boolean; error?: string; updatedAt?: string }> {
    if (internationalEdition()) return { ok: false, error: "请从草稿箱打开原稿后提交" };
    if (!(await remoteBoot())) return { ok: false, error: "离线模式无法重新发布，请检查网络后重试" };
    let existing: (Row & { id: string }) | null = null;
    if (rowId) {
      try {
        existing = await pb().collection("posts").getOne<Row & { id: string }>(rowId, { requestKey: rk() });
      } catch (err) {
        if ((err as { status?: number })?.status !== 404) throw err;
        return { ok: false, error: "稿件不存在或已被彻底删除" };
      }
    } else {
      existing = await rowByLegacyIdUnique("posts", id);
    }
    if (!existing) return { ok: false, error: "稿件不存在或已被彻底删除" };
    const st = typeof existing.status === "string" ? existing.status : "";
    if (st === "pending") return { ok: false, error: "已在审核中，无需重复提交" };
    if (st !== "draft") return { ok: false, error: "当前状态不允许重新发布" };
    if (!forumEnabled() && forumBoards().some(board => board === existing.board))
      return { ok: false, error: "原板块已封存，请先编辑草稿并确认发布到发现" };
    await requirePhone();
    const saved = await pb().collection("posts").update(existing.id, { status: "pending", ...(rightsPayload?{rightsPayload}:{}) }, { requestKey: rk() });
    if (saved.status !== "pending") return { ok: false, error: "稿件状态已变化，请刷新后重试" };
    return { ok: true, updatedAt: saved.updated };
  }

  return {
    addLocalPost, publishPost, savePost, deletePost, republishDraft,
  };
}
