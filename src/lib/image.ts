import { conserveData } from "@/lib/experience";
/**
 * ============================================================
 * 乐模 LEMO —— 上传图片客户端压缩（批次13③）
 * ============================================================
 * 为什么在客户端压：服务端 thumbs 只解决「下载省流」，不解决「上传慢/存储涨」
 *   （弱网传 5MB 原图是用户主诉「图片加载不出来」的上传侧根因）。压缩落点 =
 *   core.uploadPhoto 入口单点（全仓唯一 multipart 出口，7 调用方全覆盖，UI 零 diff）。
 *
 * 取舍（头注释即决策记录）：
 *   - GIF 直通不压：canvas 重编码会丢动画（取首帧静态化）——动图价值 > 体积，
 *     avatar thumb 取首帧先例（迁移 1792787200）同款取舍在**展示侧**可接受，
 *     上传侧不可（存的才是真相源）；
 *   - 输出 webp 0.85：在 FileField mime 白名单内、支持透明（PNG 输入不丢 alpha）、
 *     压缩率对照片类内容普遍 3-10 倍；文件名后缀同步改 .webp（PB 按内容嗅探
 *     mime，后缀一致防歧义）；
 *   - 长边 2560 上限：4K 屏全屏灯箱也够；只缩不放（小图不放大重编码）；
 *   - ≤200KB 直通：小图收益不抵重编码的画质损耗；
 *   - 输出 ≥ 原大小用原文件（防负优化——已高压缩的 webp/avif 再编码可能变大）；
 *   - 任何异常（解码失败/无 canvas/SSR）直通原文件：压缩是优化不是闸门，
 *     服务端 maxSize/mime 白名单仍守底（uploadConfig 两处同步纪律不变）。
 * 展柜选图时提前压缩，预览和上传使用同一份文件。其他入口继续在提交时压缩。
 */

/** 长边像素上限（超过等比缩到此值；只缩不放） */
const MAX_EDGE = 2560;
/** webp 编码质量（0.85 = 视觉无损档，照片类体积约为 jpeg 原图 1/3-1/5） */
const QUALITY = 0.85;
/** 小于此体积直通（重编码收益不抵画质损耗） */
const SKIP_BYTES = 200 * 1024;
/** 输出格式（必须在 FileField mimeTypes 白名单内） */
const OUTPUT_MIME = "image/webp";

/**
 * 压缩单个上传文件；不适用/失败一律返回原文件（直通教义见头注释）。
 * 仅浏览器端有意义（SSR 无 createImageBitmap/canvas → 直通）。
 */
const prepared = new WeakSet<File>();

export async function compressImageFile(file: File, limit = Infinity, mode: "default" | "album" = "default"): Promise<File> {
  if (prepared.has(file) && file.size <= limit) return file;
  try {
    if (!file || typeof file.type !== "string" || !file.type.startsWith("image/")) return file;
    if (file.type === "image/gif") return file; // 保动画
    if (file.size <= SKIP_BYTES) return file; // 小图直通
    if (typeof createImageBitmap !== "function" || typeof document === "undefined") return file;

    // 旧 WebView 没有 OffscreenCanvas 时，保持与图集 Worker 相同的编码策略。
    const jpeg = mode === "album" && file.type === "image/jpeg";
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    try {
      const { width, height } = bitmap;
      if (!width || !height) return file;
      // 仅超限时逐档降低尺寸和质量。复用一次解码结果，避免反复有损转码。
      for (const [edge, quality] of [[MAX_EDGE, jpeg ? 0.8 : QUALITY], [2048, 0.8], [1600, 0.76], [1280, 0.72]]) {
        const scale = Math.min(1, edge / Math.max(width, height));
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) return file;
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, jpeg ? "image/jpeg" : OUTPUT_MIME, quality));
        if (!blob || blob.size > limit) continue;
        if (blob.size >= file.size) return file;
        // 部分浏览器不支持 WebP 编码，会实际返回 PNG。
        const ext = jpeg && blob.type === "image/jpeg" ? ".jpg" : blob.type === OUTPUT_MIME ? ".webp" : blob.type === "image/png" ? ".png" : "";
        if (!ext) return file;
        const name = (file.name || `photo_${Date.now()}`).replace(/\.[^.]+$/, "") + ext;
        return new File([blob], name, { type: blob.type, lastModified: file.lastModified });
      }
      return file;
    } finally {
      bitmap.close?.();
      canvas.width = canvas.height = 0;
    }
  } catch {
    return file; // 解码失败（损坏文件/不支持格式）：直通，交服务端白名单守底
  }
}

/** 展柜在选图时处理，保存时跳过二次编码。弱引用不会延长照片生命周期。 */
export async function prepareCabinetPhoto(file: File, limit: number): Promise<File> {
  const result = await compressImageFile(file, limit);
  if (result.size <= limit) prepared.add(result);
  return result;
}

/**
 * 预取**展示档**图片（批次14 图片切换提速）。
 * 为什么要显式预取：主图 img 的 src 只在切到那张那一刻才变，切换 = 现场开始下载，
 * 首屏之后每次点缩略图都要空等一次网络 + 服务端首次生成缩略（PB 缩略是懒做的）。
 * 预取只碰展示档（1080x0），**绝不预取原图**——原图的唯一出口仍是灯箱按需加载，
 * 替访客预取九张原图等于凭空多下几 MB。失败静默（预取属加速，不是正确性依赖）。
 */
export function preloadPhotoTiers(urls: Array<string | undefined | null>): void {
  if (typeof window === "undefined" || typeof Image !== "function") return;
  if (conserveData()) return;
  for (const url of new Set(urls)) {
    if (!url) continue;
    const img = new Image();
    img.decoding = "async";
    img.src = url;
  }
}
