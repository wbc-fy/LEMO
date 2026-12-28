import { Failure, requireValue } from "./protocol.mjs";

const maxBody = 46 * 1024 * 1024;
const maxPhoto = 5 * 1024 * 1024;
const utf8 = new TextDecoder("utf-8", { fatal: true });
let reading = 0;

// 只作入队前的类型预检。原件仍是私有待审数据，不能以此代替解码、审核与安全转码。
function matches(mime, bytes) {
  const tag = offset => bytes.toString("latin1", offset, offset + 4);
  switch (mime) {
    case "image/jpeg": return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    case "image/png": return bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"));
    case "image/gif": return ["GIF87a", "GIF89a"].includes(bytes.toString("latin1", 0, 6));
    case "image/webp": return tag(0) === "RIFF" && tag(8) === "WEBP";
    case "image/avif": {
      if (tag(4) !== "ftyp") return false;
      const size = bytes.readUInt32BE(0);
      if (size < 16 || size > bytes.length || size % 4) return false;
      // AVIF 品牌可能在主品牌，也可能在跳过 minor_version 后的兼容品牌列表。
      for (let i = 8; i < size; i += 4) {
        if (i !== 12 && ["avif", "avis"].includes(tag(i))) return true;
      }
      return false;
    }
    default: return false;
  }
}

async function readBytes(req) {
  const declared = req.headers["content-length"];
  requireValue(declared === undefined || /^\d+$/.test(declared));
  const limit = declared === undefined ? maxBody : Number(declared);
  requireValue(limit <= maxBody, 413, "图文提交过大");
  // 分块请求同样按实际字节限制。逐步扩容，不让零碎小块积累为大量 Buffer 对象。
  let body = Buffer.allocUnsafe(Math.min(limit, 65536));
  let used = 0;
  for await (const part of req.iterator({ destroyOnReturn: false })) {
    const end = used + part.length;
    requireValue(end <= limit, 413, "图文提交过大");
    if (end > body.length) {
      const next = Buffer.allocUnsafe(Math.min(limit, Math.max(body.length * 2, end)));
      body.copy(next, 0, 0, used);
      body = next;
    }
    body.set(part, used);
    used = end;
  }
  requireValue(declared === undefined || used === limit);
  return body.subarray(0, used);
}

// 仅接受浏览器 FormData 的两个字段。先限制每段头部和段数，避免通用解析器
// 一次构造海量空表单项。文件名仅识别字段形态，不用于命名、路径或类型判断。
function parse(body, boundary) {
  const separator = Buffer.from("\r\n--" + boundary);
  requireValue(body.subarray(0, separator.length - 2).equals(separator.subarray(2)));
  let offset = separator.length - 2;
  let metadata;
  const files = [];
  while (body.toString("latin1", offset, offset + 2) === "\r\n") {
    const start = offset + 2;
    const headerEnd = body.subarray(start, start + 4096).indexOf("\r\n\r\n");
    requireValue(headerEnd > 0);
    const header = body.toString("latin1", start, start + headerEnd);
    const dataStart = start + headerEnd + 4;
    const end = body.indexOf(separator, dataStart);
    requireValue(end >= dataStart);
    offset = end + separator.length;
    const bytes = body.subarray(dataStart, end);
    const field = /^content-disposition: *form-data; *name="([^"\r\n]+)"(?:; *filename="[^"\r\n]*"\r\ncontent-type: *([^\s;]+))?$/i.exec(header);
    requireValue(field);
    if (field[1] === "metadata" && !field[2]) {
      requireValue(metadata === undefined);
      requireValue(bytes.length <= 16384, 413, "图文信息过长");
      metadata = JSON.parse(utf8.decode(bytes));
      requireValue(metadata && typeof metadata === "object" && !Array.isArray(metadata));
    } else {
      requireValue(field[1] === "photo" && field[2]);
      requireValue(files.length < 9 && bytes.length <= maxPhoto, 413, "最多九张图，每张不超过 5 MiB");
      const mime = field[2].toLowerCase();
      requireValue(bytes.length && matches(mime, bytes), 415, "图片格式不匹配");
      files.push({ mime, bytes });
    }
  }
  requireValue(metadata && body.length - offset <= 4 && ["--", "--\r\n"].includes(body.toString("latin1", offset)));
  return { metadata, files };
}

export async function readPublication(req, consume = input => input) {
  const type = req.headers["content-type"] ?? "";
  const match = /^multipart\/form-data; *boundary=(?:"([a-z0-9'()+_,.\/:=?-]{1,70})"|([a-z0-9'()+_,.-]{1,70}))$/i.exec(type);
  requireValue(match && !req.headers["content-encoding"], 415, "请使用图文表单");
  requireValue(reading < 2, 503, "图片上传繁忙，请稍后重试");
  reading++;
  try {
    let input;
    try {
      input = parse(await readBytes(req), match[1] ?? match[2]);
    } catch (error) {
      if (error instanceof Failure) throw error;
      throw new Failure(400, "图文表单无效或传输中断");
    }
    // 文件切片仍引用整单缓冲区。二次验票和写库结束后才归还名额。
    return await consume(input);
  } finally {
    reading--;
  }
}
