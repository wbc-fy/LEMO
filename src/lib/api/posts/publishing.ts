import type { Post } from "../../types";
import { getLocalPosts, markLocalPostPending, unmarkLocalPostPending } from "./local";
import { storageSet } from "../../utils";
import { storageKeys } from "../../config";
import {
  applyPhotoEdit,
  derivePhotoList,
  listRows,
  overlayAuthors,
  q,
  remoteBoot,
  rk,
  rowByLegacyId,
  serializeNewPost,
  serializePost,
  uploadPhotoMulti,
} from "../core";
import { pb, sessionUserId } from "../../pocketbase";
import type { PhotoEdit, Row } from "../core";
import { clearCoverSelection, coversForStore, parsePostRows, withPhotoSelection } from "./photos";

/**
 * 保存一条发布的帖子：本地置顶插入（立即可见），同时写穿服务器
 * （legacyId=客户端 id，两端同 id，首页合并时按 id 去重）。
 * 图片上传**不在这里**：publishPost 负责 await 上传并把结果折进 finalPost 再落副本
 * （离线/失败时 File 无处可存，诚实提示由发布页承担）。本函数只做文本行的
 * 「本地落盘 + 远程写穿」——离线时 remoteBoot 早退，本地副本仍保证演示闭环。
 */
export function addLocalPost(post: Post): boolean {
  if (!post?.id) return false;
  const all = getLocalPosts();
  const ok = storageSet(storageKeys.localPosts, [post, ...all]);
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

/**
 * 发布新帖（批次6②：敏感词服务端拒绝可见化，发布页新建分支专用）。
 * 与 addLocalPost（fire-and-forget）的关键差异：远程可达时 **await 远程创建**——
 * moderation 钩子的 400（"内容包含违规词「X」"）与规则拒绝会原样抛给 UI，
 * 且**不落本地副本**（否则用户见"发布成功"、服务器却无此帖 = 假成功真丢失）。
 * - 远程不可达（离线模式）→ 本地优先（演示闭环不变，addLocalPost 原语义）；
 * - 远程可达但网络级失败（断连/超时，非 HTTP 状态错）→ 回落本地优先 + mode="local"，
 *   UI 提示"暂存本机"（弱网不丢内容，§09.2）。
 * 远程创建成功后仍落一份本地副本：首页流 localPosts 置顶语义不变；写穿按
 * legacyId 找到既有行即跳过创建、照片不再传，不会重复建/重复上传。
 *
 * 批次14（多图，迁移 1793400000 posts.photo maxSelect=9）：`photos`=待上传文件数组，
 * `coverIndex`=选中封面在上传结果里的索引（<0 = 用户选预设渐变当封面，图只进正文）。
 * 三步写：① JSON 建行 → ② uploadPhotoMulti（同键多 append，P-I4.1 九图一次 200 实证）
 * → ③ 把 `covers[0].photo`（选中键，入库）剥 url 后 PATCH 回 json 列。
 * 第③步失败不阻断发布，但**必须如实上报**（coverPersisted=false）——上传与回写都在
 * 内部 catch 降级，外面看到的仍是 mode="remote"；调用方只有拿返回值才能分辨
 * 「全成了」和「文字发了、图没上」，否则就会替失败弹成功提示。
 * ⚠️ 离线/网络级失败回落本地时 File 会丢——mode="local" + photosRequested 让发布页
 *   **当场诚实告知**，不静默假装存好了。
 */
export async function publishPost(
  post: Post,
  photos?: File[] | null,
  coverIndex = 0
): Promise<{
  mode: "remote" | "local";
  /** 用户选了多少张（落本机时一张都不在） */
  photosRequested: number;
  /** 服务端实际存下多少张（上传整体失败=0；超上限静默截断时 < requested） */
  photosUploaded: number;
  /** 选中封面 filename 是否已写进 covers json 列（无需写= true） */
  coverPersisted: boolean;
}> {
  const files = (photos ?? []).filter((f): f is File => Boolean(f));
  if (!(await remoteBoot())) {
    // 离线回落：服务器查无此行是「还没传上去」而非「已被删除」，先登记豁免，
    // 否则下次首页对账会把用户唯一的一份内容判为失效隐藏掉
    markLocalPostPending(post.id);
    if (!addLocalPost(post)) throw new Error("本机存储失败（隐私模式？），内容未保存");
    return { mode: "local", photosRequested: files.length, photosUploaded: 0, coverPersisted: false };
  }
  try {
    const created = await pb()
      .collection("posts")
      .create<Row & { id: string }>(serializeNewPost(post));
    unmarkLocalPostPending([post.id]); // 远程行已建成 → 撤销可能存在的离线豁免
    let finalPost = post;
    let photosUploaded = 0;
    let coverPersisted = true; // 无选中键要落库时视为已满足
    if (files.length) {
      const uploaded = await uploadPhotoMulti("posts", created.id, files);
      if (uploaded && uploaded.photos.length) {
        photosUploaded = uploaded.photos.length;
        finalPost = withPhotoSelection(post, uploaded.photos, coverIndex);
        if (finalPost.covers?.[0]?.photo) {
          // 选中键落库（url 是派生值，coversForStore 剥掉）
          try {
            await pb()
              .collection("posts")
              .update(created.id, { covers: coversForStore(finalPost.covers) }, { requestKey: rk() });
          } catch { coverPersisted = false; } // 不阻断发布，但调用方要能如实告知
        }
      }
    }
    addLocalPost(finalPost); // 本地置顶副本（写穿发现既有行即跳过；存储失败可容忍——服务器已是真相源）
    return { mode: "remote", photosRequested: files.length, photosUploaded, coverPersisted };
  } catch (err) {
    // HTTP 明确拒绝（敏感词 400 / 规则 403 等）→ 原样上抛
    //（ClientResponseError.message = 服务端中文消息，发布页 catch 直接 toast；表单内容保留）
    if (typeof (err as { status?: number }).status === "number") throw err;
    // 网络级失败 → 回落本地优先，内容不丢（同离线分支：登记豁免防对账误隐藏）
    markLocalPostPending(post.id);
    if (!addLocalPost(post)) throw new Error("本机存储失败（隐私模式？），内容未保存");
    return { mode: "local", photosRequested: files.length, photosUploaded: 0, coverPersisted: false };
  }
}

/* ---------- 帖子编辑 / 删除（批次3：本人帖子的服务端权威操作） ---------- */
/* 门控设计（PostManage.tsx）：isRemote && post.authorId === user.id && !isAd。
   为什么离线 mock 内容不开放改删：RSC 服务端读不到 localStorage，墓碑过滤在
   服务端渲染的首页流/详情页全部失效（删了刷新又出现），故编辑/删除只对
   服务器上的真实帖子开放，远程写失败即抛错（不静默假成功，同 addComment）。 */

/**
 * 保存（更新）帖子：远程按 legacyId upsert（updateRule authorId=@request.auth.id，
 * 非本人 404 抛错）；成功后本地副本同步 upsert（首页流 dedupe 本地优先，立即反映编辑）。
 * 离线直接抛错——编辑入口本就仅在远程模式渲染，此处是兜底。
 *
 * 批次14（多图）：图片编辑参数从 `(photo: File, clearPhoto: boolean)` 换成
 * `(edit: PhotoEdit, coverIndex)`，与 saveOwnedModel 同一套契约：
 *   - edit=null（没动图）→ 不发文件键，PB 文件集不变（P-I3.a）；正文里带来的
 *     `covers[0].photo` 选中键随 body 一起写（在同一种既有图之间换封面就走这条，零上传）；
 *   - 有新增 → core.applyPhotoEdit 走 kept fetch-blob 重传 + add 合并单 PATCH
 *     （P-I3.b REPLACE 语义下唯一可靠加法）；**重传会重命名 kept 文件**（P-I3e），
 *     所以选中键必须按响应行重新折算，不能沿用前端旧 filename；
 *   - 纯删除 → `photo-` 文本值逐张（P-I3c3）；旧 `{photo:null}` 的"改用预设"语义
 *     由"remove 掉全部既有图"自然覆盖，不再单列参数；
 *   - applyPhotoEdit 返回 null（kept 拉取失败/弱网）→ 正文已保存、图片编辑未生效：
 *     不抛错连累正文，但必须如实上报（photosApplied=false）——否则 UI 会对着
 *     「图根本没删掉/没传上」弹「帖子已更新」。
 * 任何一次「服务端最终图集」确定后，若选中键与库里现值不一致（或该清掉却还留着），
 * 追加一次 covers json 列 PATCH（剥 url 入库）；回写失败不阻断保存，但同样计入
 * photosApplied=false（下次读取会回落到首图，用户需要被告知）。
 */
export async function savePost(
  post: Post,
  edit?: PhotoEdit | null,
  coverIndex?: number | null
): Promise<{ ok: boolean; photosApplied: boolean }> {
  if (!(await remoteBoot())) {
    throw new Error("离线模式无法保存帖子，请检查网络后重试");
  }
  const existing = await rowByLegacyId("posts", post.id);
  let rowId = "";
  if (existing) {
    // 批次4：likes/views 是服务端权威字段（interactions.pb.js/counters.pb.js 钩子计数），
    // 编辑回写必须剥离，防客户端陈旧快照把真实计数覆盖回去（创建路径保留：新帖从 0 起）。
    const { likes: _likes, views: _views, ...body } = serializePost(post);
    await pb().collection("posts").update(existing.id, body);
    rowId = existing.id;
  } else {
    const created = await pb().collection("posts").create<{ id: string }>(serializeNewPost(post));
    rowId = created.id;
  }
  unmarkLocalPostPending([post.id]); // upsert 成功 = 服务器确有此行，撤销离线豁免

  let saved = post;
  let photosApplied = true; // edit=null 或无需落盘时恒真
  /* 没动文件、只在既有图集里换封面：也要把选中 url 折算进返回值与本地副本——
     否则副本停在渐变底，回首页要等下次拉服务端才显出新封面（选中键本身随 body 已入库） */
  if (!(edit && (edit.add.length || edit.remove.length)) && post.photos?.length) {
    const idx =
      coverIndex != null && coverIndex >= 0
        ? Math.min(coverIndex, post.photos.length - 1)
        : post.photos.findIndex((p) => p.filename === post.covers?.[0]?.photo);
    saved = withPhotoSelection(post, post.photos, idx);
  }
  if (edit && (edit.add.length || edit.remove.length) && rowId) {
    const updated = await applyPhotoEdit("posts", rowId, edit);
    if (updated) {
      const photos = derivePhotoList(updated);
      const prevKey = post.covers?.[0]?.photo;
      const chosen =
        coverIndex != null && coverIndex >= 0 && photos.length
          ? photos[Math.min(coverIndex, photos.length - 1)]
          : photos.find((p) => p.filename === prevKey) ?? null;
      saved = chosen
        ? withPhotoSelection(post, photos, photos.indexOf(chosen))
        : {
            ...post,
            photos: photos.length ? photos : undefined,
            covers: clearCoverSelection(post.covers),
          };
      // 选中键要落库的两种情形：换了新键 / 旧键该清掉（改回预设或图全删）
      if (chosen ? chosen.filename !== prevKey : Boolean(prevKey)) {
        try {
          await pb()
            .collection("posts")
            .update(rowId, { covers: coversForStore(saved.covers) }, { requestKey: rk() });
        } catch {
          photosApplied = false; // 选中键没落库 → 下次读取回落到首图，需告知
        }
      }
    } else {
      photosApplied = false; // 文件字段没改成功（正文已保存）
    }
  }
  const all = getLocalPosts();
  storageSet(storageKeys.localPosts, [saved, ...all.filter((p) => p.id !== post.id)]);
  return { ok: true, photosApplied };
}

/**
 * 删除帖子：远程按 legacyId 定位后删除（deleteRule 隔离，非本人 404 抛错 → UI 提示）；
 * 无远程行视为已删（幂等）。成功后清理本地副本（防离线兜底路径复活）。
 */
export async function deletePost(id: string): Promise<{ ok: boolean }> {
  if (!(await remoteBoot())) {
    throw new Error("离线模式无法删除帖子，请检查网络后重试");
  }
  const existing = await rowByLegacyId("posts", id);
  if (existing) await pb().collection("posts").delete(existing.id);
  const all = getLocalPosts();
  storageSet(storageKeys.localPosts, all.filter((p) => p.id !== id));
  return { ok: true };
}

/* ---------- 帖子生命周期·作者侧（迁移 1793132800：退回草稿箱 → 重新发布待审） ----------
   管理员侧的处置动作（退回 / 移入回收站 / 恢复 / 放行 / 彻底删除）在 api/admin.ts。
   这里只有作者能做的两件事：读自己的稿件、把草稿提交复审。 */

/**
 * 我的稿件（按状态取）：`draft` = 被管理员退回的草稿，`pending` = 已提交待审。
 * 只有本人读得到（listRule 的 authorId 分支）；远程不可达返回**空数组**——
 * 草稿箱是服务器权威数据，离线时不拿本机副本冒充（副本没有状态机语义，
 * 冒充会显示出一堆实际已被处置的帖子）。
 */
export async function getMyPostsByStatus(status: "draft" | "pending" | "removed", opts?: { strict?: boolean }): Promise<Post[]> {
  if (!(await remoteBoot())) {
    if (opts?.strict) throw new Error("无法连接稿件服务");
    return [];
  }
  const me = sessionUserId();
  if (!me) return [];
  try {
    const rows = await listRows("posts", `status=${q(status)} && authorId=${q(me)}`, "-updated");
    return await overlayAuthors(parsePostRows(rows));
  } catch (error) {
    if (opts?.strict) throw error;
    return [];
  }
}

/**
 * 重新发布草稿：`draft` → `pending`（**不是**直接 published——用户定调：重发进待审队列）。
 * 越权面由服务端兜底：moderation.pb.js R6 只放行作者本人这一个转移，其余 status 改写
 * 一律还原原值，所以前端即使被篡改也跳不过复审。
 * 状态不符不抛错、返回 error 文案（UI 直接 toast），因为「已在审核中」是正常并发态而非故障。
 */
export async function republishDraft(id: string): Promise<{ ok: boolean; error?: string }> {
  if (!(await remoteBoot())) return { ok: false, error: "离线模式无法重新发布，请检查网络后重试" };
  const existing = await rowByLegacyId("posts", id);
  if (!existing) return { ok: false, error: "稿件不存在或已被彻底删除" };
  const st = typeof existing.status === "string" ? existing.status : "";
  if (st === "pending") return { ok: false, error: "已在审核中，无需重复提交" };
  if (st !== "draft") return { ok: false, error: "当前状态不允许重新发布" };
  await pb().collection("posts").update(existing.id, { status: "pending" }, { requestKey: rk() });
  return { ok: true };
}
