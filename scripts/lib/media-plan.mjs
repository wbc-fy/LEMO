// 清单采用原始相对对象键。拒绝含转义、路径别名或签名参数的值，不解码、不折叠大小写。
function validKey(key) {
  if (typeof key !== "string" || /[\p{Cc}\p{Cf}\p{Cs}\\%:?#<>"|*]/u.test(key)) return false;
  return key.split("/").every(part =>
    part.length > 0 && part.trim() === part && !part.endsWith(".") &&
    !/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(part));
}

function indexMedia(items, side) {
  if (!Array.isArray(items)) throw new Error(side + "清单应为数组");
  const index = new Map();
  for (const item of items) {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(side + "清单条目无效");
    const { key, bytes, sha256 } = item;
    if (!validKey(key)) throw new Error(side + "清单含不安全的对象键");
    if (index.has(key)) throw new Error(side + "清单含重复对象键");
    if (!Number.isSafeInteger(bytes) || bytes <= 0) throw new Error(side + "清单含无效的媒体大小");
    if (typeof sha256 !== "string" || !/^[a-fA-F0-9]{64}$/.test(sha256)) throw new Error(side + "清单含无效的 SHA-256 摘要");
    index.set(key, { bytes, sha256: sha256.toLowerCase() });
  }
  return index;
}

// 只核对外部媒体清单，不读取对象或报告单个文件的信息。双空清单不能作为恢复成功的证据。
export function compareMedia(source, restored) {
  const originals = indexMedia(source, "源");
  const copies = indexMedia(restored, "恢复");
  let matched = 0;
  let missing = 0;
  let changed = 0;
  for (const [key, original] of originals) {
    const copy = copies.get(key);
    if (!copy) missing++;
    else if (copy.bytes !== original.bytes || copy.sha256 !== original.sha256) changed++;
    else matched++;
  }
  const extra = copies.size - matched - changed;
  return {
    ok: matched > 0 && !missing && !changed && !extra,
    sourceCount: originals.size, restoredCount: copies.size,
    matched, missing, changed, extra,
  };
}
