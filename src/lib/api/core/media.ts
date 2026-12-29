import { collectionSide, sharedAccount } from "./site-routing";
import type { Row } from "./records";
import { pb, pbPublic, toolPublic, toolPb } from "../../pocketbase";
import type { CoverStyle, ModelPhoto } from "../../types";

import { rk } from "./records";
import { profileAccount, publicFile } from "./shared-profile";

/** photo 文件字段值归一为 filename 数组（批次13④：maxSelect>1 的集合行返回
 *  string[]，maxSelect=1 返回 string——P-I3.0 探针实证数组形；两态通吃） */
function photoNames(row: Row, fieldKey = "photo"): string[] {
  const v = row[fieldKey];
  if (typeof v === "string") return v ? [v] : [];
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === "string" && Boolean(x));
  return [];
}

/**
 * 批次5⑤：photo 文件字段 → 绝对 URL 派生（posts/virtual_collectibles/owned_models
 * 三集合共用）。⚠️ 必须从原始行取 filename——zod 解析后的对象已把 photo 等
 * 契约外列剥掉（cabinet.ts getOwnedModels 批次3 先例）；getURL 需要行的
 * collectionId/id，同样只能来自原始行。无照片/派生失败返回空串（封面回落渐变）。
 * 批次13③：+thumb 可选档（迁移 1793046400 thumbs=["640x0","1080x0"]，Wx0 定宽等比
 * P-I1b 实证；deriveAvatarUrl 192x192 同款 getURL 第三参）；多图行取首元素
 * （posts 单图零变化；展柜多图的逐图派生走 derivePhotoList）。
 */
/**
 * 缩略图档位是否值得请求（2026-12-07 首屏性能批实测）：
 * PocketBase 0.40 对 **webp/gif** 原件生成缩略图时重新编码成 PNG——780×1688 / 51KB 的
 * webp 取 `?thumb=640x0` 反而得到 640×1385 / 232KB 的 PNG（4.5×），1080x0 更到 487KB；
 * 而同一文件不带 thumb 只有 51KB。webp 本身已是压缩格式、gif 缩略会丢帧，
 * 这两类源文件一律直接回原图（体积更小、画质不降、动图不丢帧）。
 * JPEG/PNG 仍走配置档位（大写文件名的历史行按小写判断）。
 */
function prefersOriginal(filename: string): boolean {
  return /\.(webp|gif)$/i.test(filename);
}

/** 文件直链统一出口：thumb 只对会真正变小的格式生效（消费面基址恒走 pbPublic） */
function fileUrl(row: Row, filename: string, thumb?: string): string {
  const options = thumb && !prefersOriginal(filename) ? { thumb } : undefined;
  if (!sharedAccount) return pbPublic().files.getURL(row, filename, options);
  const client = collectionSide(String(row.collectionName), "site") === "tools" ? toolPublic() : pbPublic();
  // 使用集合名，使受限图片回读能核对目标端，避免按不透明的 collectionId 猜测。
  return client.files.getURL({ collectionName: String(row.collectionName), id: String(row.id) }, filename, options);
}

function mediaClient(collection: string) {
  return sharedAccount && collectionSide(collection, "site") === "tools" ? toolPb() : pb();
}

export function derivePhotoUrl(row: Row, thumb?: string): string {
  try {
    const filename = photoNames(row)[0] ?? "";
    if (!filename) return "";
    // 批次14：直链走 pbPublic（浏览器可达基址）——RSC 派生给 <img> 消费，
    // 用 pb()（LEMO_PB_SERVER_URL 容器内网）会让生产图片全挂（数据面/消费面分离）
    return fileUrl(row, filename, thumb);
  } catch {
    return "";
  }
}

/**
 * 批次13④：photo 多文件字段 → ModelPhoto[] 三档派生（展柜域专用，读取端派生
 * 不入库——avatar.url 同款教义）。url=640x0 列表小图 / urlLg=1080x0 详情大图 /
 * urlFull=原图直链（灯箱「查看原图」）。单图行天然兼容（返回单元素数组）。
 * webp/gif 的 640/1080 档由 fileUrl 回退为原图（见 prefersOriginal）。
 */
export function derivePhotoList(row: Row, fieldKey = "photo"): ModelPhoto[] {
  try {
    const preview = row.reviewKey || row.isPublic === false || (row.status && row.status !== "published" && (row.collectionName==="posts" || row.collectionName==="mod_parts")) ? "#lemo-review" : "";
    const legacy = photoNames(row, fieldKey).map((filename) => ({
      filename,
      // 批次14：同 derivePhotoUrl——直链恒走 pbPublic（消费面），拉取才走 pb()（数据面）
      url: fileUrl(row, filename, "640x0")+preview,
      urlLg: fileUrl(row, filename, "1080x0")+preview,
      urlFull: fileUrl(row, filename)+preview,
    }));
    // 读图只依赖原站签发入口。国际站未配置 CDN 或停用直传时也要保留已绑定的云图。
    if (fieldKey !== "photo" || typeof row.cloudPhotos !== "string") return legacy;
    return legacy.concat(row.cloudPhotos.split(",").filter(v=>/^[a-zA-Z0-9]{28}\+?$/.test(v)).map(v=>{
      const id=v.slice(0,28), path="/api/cabinet/photos?id="+id+"&edge=";
      return {filename:"oss:"+id,url:path+"480"+preview,urlLg:path+"1440"+preview,urlFull:path+"2560"+preview};
    }));
  } catch {
    return [];
  }
}

/**
 * 批次10：users.avatar 文件字段 → 头像绝对 URL（mapUserRow 专用，头像双轨的真图轨）。
 * 与 derivePhotoUrl 同款教义（filename 只从原始行取、失败空串回落渐变），差异：
 *   - 字段名 avatar（users 内置 file 字段，迁移 1792787200 收紧选项：svg 剔除/avif 补入）；
 *   - 带 ?thumb=192x192（迁移配置的头像档位，覆盖 ≤96px CSS @2x——列表/楼层小头像省流；
 *     GIF 缩略取首帧静态化，v1 取舍，迁移头注释留痕）。
 */
function deriveAvatarUrl(rec: Row): string {
  try {
    if (sharedAccount) {
      const source = (rec.avatarStyle as { sourceAvatar?: { id?: unknown; file?: unknown } } | undefined)?.sourceAvatar;
      return publicFile(source?.id, source?.file, true);
    }
    const filename = typeof rec.avatar === "string" ? rec.avatar : "";
    if (!filename) return "";
    // 批次14：头像直链同款消费面教义（RSC 页作者头像此前同样受容器内网基址影响）
    // 2026-12-07：webp 头像的 192x192 档同样会被 PB 转成更大的 PNG → fileUrl 回退原图
    return fileUrl(rec, filename, "192x192");
  } catch {
    return "";
  }
}

/**
 * users.cover（迁移 1797600000）→ 封面原图直链；无封面返回空串（前端按纯白头部渲染）。
 * 与头像的区别：封面**不做缩略**（展示宽度整屏，96/192 那两档没用），
 * 也**不给渐变兜底**——没有封面就是没有，别用一张假图占满首屏。
 */
export function deriveCoverUrl(rec: Row): string {
  try {
    const filename = typeof rec.cover === "string" ? rec.cover : "";
    if (!filename) return "";
    return fileUrl(rec, filename);
  } catch {
    return "";
  }
}

/** 缺省头像样式（avatarStyle 缺失/非法时兜底，避免 Cover 组件拿到坏值） */
const FALLBACK_AVATAR: CoverStyle = { gradient: ["#2e65cf", "#7aa5f0"], emoji: "🦅" };

/** users 行 → 头像 CoverStyle（真图 url 盖预设渐变，mapUserRow 同款双轨教义）。
 *  导出供改件目录作者富化复用——头像派生单源，不散写。
 *  R-21：avatarStyle 是客户端可写 JSON 列，历史/恶意数据可能带 url；读取端必须剥掉，
 *  否则它会直接成为 <img src>（改值续行钩子只兜写路径，双保险）。 */
export function deriveAvatarCover(rec: Row): CoverStyle {
  const raw = rec.avatarStyle as CoverStyle | undefined;
  /* 剥掉客户端可写列里的 url：只保留预设渐变/图形/封面选中键 */
  let style: CoverStyle | undefined;
  if (raw) {
    const { url: _ignored, ...rest } = raw;
    style = sharedAccount ? { gradient: raw.gradient, emoji: raw.emoji } : rest;
  }
  const base: CoverStyle =
    style && Array.isArray(style.gradient) && style.gradient.length === 2 ? style : FALLBACK_AVATAR;
  const url = deriveAvatarUrl(rec);
  return url ? { ...base, url } : base;
}

/**
 * 批次3④ 首创（cabinet.ts），批次5⑤ 沉底共享（posts 发布传图 / 虚拟收藏换封面）。
 * 上传 photo 文件字段（两步写：数据行走 JSON、文件单独 multipart PATCH）。
 * 为什么两步：JSON 路径类型语义已被序列化器验证；全字段 multipart 需把 json/number/
 * null 手工转字符串，PB 绑定器边角行为多。photo-only FormData 只触一个 file 字段，
 * 零歧义。单文件字段替换即覆盖（PB 自动删旧图）。
 * 失败返回 null（主记录已保存成功，封面回落渐变占位——静默降级不打断入库流程）。
 * 批次10：fieldKey 参数化（默认 "photo" 零破坏既有调用；users 头像传 "avatar"）。
 * 批次13③：入口统一 compressImageFile（全仓唯一 multipart 出口单点接入，7 调用方
 * 零 diff；GIF/小图/异常直通——image.ts 头注释即取舍记录）。返回 url 保持**原图**
 * 直链（本地副本回填/头像消费端各自派生 thumb：mapUserRow 走 deriveAvatarUrl 192）。
 */
export async function uploadPhoto(
  collection: string,
  recordId: string,
  file: File,
  fieldKey = "photo"
): Promise<{ url: string } | null> {
  try {
    const account = sharedAccount && collection === "users" ? profileAccount(recordId) : undefined;
    const compressed = await (await import("../../image")).compressImageFile(file);
    account?.check();
    const fd = new FormData();
    fd.append(fieldKey, compressed, compressed.name || `cover_${Date.now()}.jpg`);
    const row = await (account?.client ?? mediaClient(collection))
      .collection(collection)
      .update<Record<string, unknown>>(account?.owner ?? recordId, fd);
    account?.check(row);
    const filename = photoNames(row, fieldKey)[0] ?? "";
    if (!filename && collection==="users" && row.reviewKey) return { url: "" };
    if (!filename) return null;
    if (account) {
      const url = publicFile(account.owner, filename);
      return url ? { url } : null;
    }
    return { url: mediaClient(collection).files.getURL(row, filename) };
  } catch {
    return null;
  }
}

// 缓存仅属于本次提交，弱网重试复用已处理的照片，不写本地持久存储。
type PostBatch = {
  coverIndex?: number | null;
  progress?: (message: string) => void;
  prepared: WeakMap<File, File>;
};
function batchQuery(batch?: PostBatch) {
  const index = batch?.coverIndex;
  return index != null && index >= 0 ? { postCoverIndex: String(index) } : undefined;
}
export async function prepareUpload(file: File, index: number, total: number, batch?: PostBatch) {
  if (!batch) return (await import("../../image")).compressImageFile(file);
  const cached = batch.prepared.get(file);
  if (cached) return cached;
  batch.progress?.(`正在处理图片 ${index + 1}/${total}`);
  const ready = await (await import("../../image")).compressImageFile(file);
  batch.prepared.set(file, ready);
  return ready;
}

/**
 * 批次13④：多文件上传（同键多次 append，PB 接受——P-I4.1 九图一次 200 实证）。
 * 逐张 compressImageFile（webp 输出仍在 mime 白名单）；REPLACE 语义（P-I3.b：
 * photo= 键整体替换文件集）由调用方经 applyPhotoEdit 管理 kept 重传。
 * 返回三档派生 photos（响应行直出）；失败 null 静默（uploadPhoto 同款降级教义）。
 */
export async function uploadPhotoMulti(
  collection: string,
  recordId: string,
  files: File[],
  fieldKey = "photo",
  batch?: PostBatch,
  baseUpdated?: string,
): Promise<{ photos: ModelPhoto[]; cover?: string; row?: Row } | null> {
  if (!files.length) return { photos: [] };
  const direct = collection==="owned_models" ? await import("../../cabinetPhotos") : null;
  try {
    if (direct?.hasDirect(files)) {
      const row=await direct.commitDirect(collection,recordId,{keep:[],remove:[],add:files},baseUpdated);
      return {photos:derivePhotoList(row), row};
    }
    const fd = new FormData();
    for (const [i, f] of files.entries()) {
      const cf = await prepareUpload(f, i, files.length, batch);
      fd.append(fieldKey, cf, cf.name || `photo_${Date.now()}.jpg`);
    }
    batch?.progress?.("图片上传中，请保留当前页面");
    const row = await mediaClient(collection)
      .collection(collection)
      .update<Row>(recordId, fd, { requestKey: rk(), query: baseUpdated ? { expectedUpdatedAt: baseUpdated } : batchQuery(batch) });
    const photos = derivePhotoList(row, fieldKey);
    if (batch) return { photos, cover: Array.isArray(row.covers) ? row.covers[0]?.photo : undefined };
    return collection === "owned_models" ? { photos, row } : { photos };
  } catch (err) {
    if (direct?.hasDirect(files)) throw err;
    return null;
  }
}

/** 批次13④：图片编辑意图（saveOwnedModel/saveVirtualPhotos 共用契约）。
 *  keep/remove 用服务端 filename（ModelPhoto.filename），add 为本地新图。 */
export interface PhotoEdit {
  postBatch?: PostBatch;
  /** 保留的既有图（REPLACE 语义下需 fetch-blob 重传，见 applyPhotoEdit） */
  keep: string[];
  /** 删除的既有图（无新增时走 photo- 文本值轻量路径） */
  remove: string[];
  /** 新增本地图（有新增时 keep 一并重传，remove 自然被替换语义排除） */
  add: File[];
  /** 纯重排（无 add/remove 时按 keep 顺序重传；改件「首图=封面」设封面用，
   *  管理端内容编辑批新增；不传=false，既有调用方零回归） */
  reorder?: boolean;
}

/**
 * 批次13④：把 PhotoEdit 意图落到 PB 文件字段（P-I3 系列探针实证的三条语义路径）：
 * - 未动图（add/remove 皆空）→ null，不发文件键（P-I3.a：不含 photo 键=文件集不变）；
 * - 有新增 → **kept fetch-blob 重传 + add 合并单 PATCH**（P-I3.b REPLACE 语义下
 *   唯一可靠加法，P-I3e 实证路径）；任何 kept 拉取失败 → 整体放弃返回 null
 *   （宁可编辑失败重试，不可静默丢用户的图——数据完整性优先）；
 * - 纯删除 → `photo-` **纯文本值**逐张标记（P-I3c3 实证；⚠️ 文件形态 Blob 无效
 *   P-I3c2）。重传后文件名会变（服务端重命名），响应行是最终真相源。
 */
export async function applyPhotoEdit(
  collection: string,
  recordId: string,
  edit: PhotoEdit,
  fieldKey = "photo",
  baseUpdated?: string,
  expectedRev?: number
): Promise<Row | null> {
  if (!edit.add.length && !edit.remove.length && !edit.reorder) return null;
  if (["owned_models","virtual_collectibles"].includes(collection)) {
    const {hasDirect,commitDirect}=await import("../../cabinetPhotos");
    if (hasDirect(edit.add) || [...edit.keep,...edit.remove].some(k=>k.startsWith("oss:")))
      return commitDirect(collection,recordId,edit,baseUpdated);
  }
  try {
    const fd = new FormData();
    if (expectedRev !== undefined) fd.set("rev", String(expectedRev));
    const batch = collection === "posts" && edit.add.length ? edit.postBatch : undefined;
    if (edit.add.length) {
      if (edit.keep.length) {
        batch?.progress?.("正在读取保留的图片");
        const row = await mediaClient(collection).collection(collection).getOne<Row>(recordId, { requestKey: rk() });
        // 展柜补图按三张一组并发取回旧图，仍按原顺序提交，任一失败则取消整批替换。
        const size = batch || collection === "owned_models" || collection === "virtual_collectibles" ? 3 : 1;
        for (let i = 0; i < edit.keep.length; i += size) {
          const names = edit.keep.slice(i, i + size);
          const blobs = await Promise.all(names.map(async name => {
            const res = await fetch(mediaClient(collection).files.getURL(row, name), {
              headers: { Authorization: mediaClient(collection).authStore.token }, redirect:"error", cache:"no-store"
            });
            if (!res.ok) throw new Error("原图片读取失败");
            return res.blob();
          }));
          blobs.forEach((blob, index) => fd.append(fieldKey, blob, names[index]));
        }
      }
      for (const [i, f] of edit.add.entries()) {
        const cf = await prepareUpload(f, i, edit.add.length, batch);
        fd.append(fieldKey, cf, cf.name || `photo_${Date.now()}.jpg`);
      }
    } else if (edit.reorder && edit.keep.length) {
      /* 纯重排：keep 顺序即终态顺序（REPLACE 语义），kept 逐张 fetch-blob 重传；
         任一拉取失败整体放弃（不静默丢图，add 路径同款教义） */
      const row = await mediaClient(collection).collection(collection).getOne<Row>(recordId, { requestKey: rk() });
      for (const name of edit.keep) {
        const res = await fetch(mediaClient(collection).files.getURL(row, name), {
              headers: { Authorization: mediaClient(collection).authStore.token }, redirect:"error", cache:"no-store"
            });
        if (!res.ok) return null;
        fd.append(fieldKey, await res.blob(), name);
      }
    } else {
      for (const name of edit.remove) fd.append(`${fieldKey}-`, name);
    }
    batch?.progress?.("图片上传中，请保留当前页面");
    return await mediaClient(collection).collection(collection).update<Row>(recordId, fd, {
      requestKey: rk(),
      // B5 版本基线走 query（multipart body 不经 JSON  bind，query 恒可达钩子）
      query: baseUpdated ? { expectedUpdatedAt: baseUpdated } : batchQuery(batch),
    });
  } catch {
    return null;
  }
}
