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
 * UI 层的 5MB/mime 先拦（4 份 onPickPhoto 复制）保留：省 FileReader 预览内存爆。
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
export async function compressImageFile(file: File): Promise<File> {
  try {
    if (!file || typeof file.type !== "string" || !file.type.startsWith("image/")) return file;
    if (file.type === "image/gif") return file; // 保动画
    if (file.size <= SKIP_BYTES) return file; // 小图直通
    if (typeof createImageBitmap !== "function" || typeof document === "undefined") return file;

    const bitmap = await createImageBitmap(file);
    const { width, height } = bitmap;
    if (!width || !height) {
      bitmap.close?.();
      return file;
    }
    const scale = Math.min(1, MAX_EDGE / Math.max(width, height));
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap.close?.();
      return file;
    }
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close?.();

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), OUTPUT_MIME, QUALITY)
    );
    if (!blob || blob.size >= file.size) return file; // 失败/负优化 → 原文件
    const name = (file.name || `photo_${Date.now()}`).replace(/\.[^.]+$/, "") + ".webp";
    return new File([blob], name, { type: OUTPUT_MIME, lastModified: Date.now() });
  } catch {
    return file; // 解码失败（损坏文件/不支持格式）：直通，交服务端白名单守底
  }
}
