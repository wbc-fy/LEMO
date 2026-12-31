import sharp from "sharp";
import { Failure, requireValue } from "./protocol.mjs";

const maxBytes = 5 * 1024 * 1024;
const maxPixels = 12_000_000;
const invalid = "这张图片无法生成预览";
const formats = new Map([
  ["image/jpeg", "jpeg"], ["image/png", "png"], ["image/gif", "gif"],
  ["image/webp", "webp"], ["image/avif", "heif"],
]);
let decoding = 0;

async function thumbnail({ mime, original }) {
  const expected = formats.get(mime);
  requireValue(expected && original?.length, 422, invalid);
  try {
    // 只读首帧。按实际解码格式复核，拒绝把 HEIC 当作 AVIF。
    const image = sharp(original, { limitInputPixels: maxPixels, failOn: "warning", pages: 1 });
    const info = await image.metadata();
    requireValue(info.format === expected && (expected !== "heif" || info.compression === "av1") &&
      info.width <= 8192 && info.height <= 8192 && info.width * info.height <= maxPixels, 422, invalid);
    // 先纠正方向，输出静态 JPEG。sharp 默认移除 EXIF、定位及其他原始元数据。
    const jpeg = await image.rotate().resize(640, 640, { fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#fff" }).jpeg({ quality: 80 }).timeout({ seconds: 5 }).toBuffer();
    return jpeg.toString("base64");
  } catch {
    throw new Failure(422, invalid);
  }
}

export function publicationPreview(db, media) {
  const version = db.prepare("SELECT updated, fingerprint FROM publication_inbox " +
    "WHERE owner=? AND id=? AND status='pending' AND images>?");
  const photo = db.prepare("SELECT mime, " + (media ? "remote_key, " : "") + "CASE WHEN length(original)<=? THEN original END AS original " +
    "FROM publication_files WHERE owner=? AND id=? AND slot=?");
  return async (owner, id, slot, updated, recheck, request) => {
    const row = version.get(owner, id, slot);
    requireValue(row, 404, "图片不存在");
    requireValue(row.updated === updated, 409, "稿件已变化，请刷新");
    requireValue(decoding < 2, 503, "预览繁忙，请稍后重试");
    decoding++;
    try {
      const file = photo.get(maxBytes, owner, id, slot);
      requireValue(file, 404, "图片不存在");
      // 首次 await 前在原同步事务内取出快照。转码期间不持锁，返回前复核删除、改稿或同名重投。
      if (file.remote_key != null && file.original) file.original = await media.read(file.remote_key, file.original, request);
      const jpeg = await thumbnail(file);
      if (recheck) requireValue((await recheck()).subject === owner, 401, "社区账号已切换");
      request?.ensure();
      const after = version.get(owner, id, slot);
      requireValue(after, 404, "图片不存在");
      requireValue(after.updated === updated && after.fingerprint === row.fingerprint,
        409, "稿件已变化，请刷新");
      return { id, slot, updated, jpeg };
    } finally {
      decoding--;
    }
  };
}
