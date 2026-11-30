/**
 * B5 体积口径（纯 JS，k6 与 Node 共用）：
 *   - utf8Bytes：正文按 UTF-8 编码的字节数（正确处理中文与 emoji 代理对）。
 *   - wireBytesOf：优先 Content-Length（真实传输字节；压缩时是压缩后大小），缺失时退回 utf8Bytes。
 * 列表与点赞必须分项；不能用 string.length 或 Redis keyspace hits 代替网络字节。
 */
export function utf8Bytes(text) {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff) {
      n += 4;
      i++; // 跳过低位代理
    } else n += 3;
  }
  return n;
}

export function wireBytesOf(res) {
  const h = res.headers || {};
  const len = h["Content-Length"] ?? h["content-length"];
  const parsed = Number(len);
  return Number.isFinite(parsed) ? parsed : utf8Bytes(res.body ?? "");
}

export function measureBody(text, wireBytes) {
  const decodedBytes = utf8Bytes(text);
  return {
    jsLength: text.length,
    decodedBytes,
    wireBytes: typeof wireBytes === "number" ? wireBytes : decodedBytes,
  };
}
