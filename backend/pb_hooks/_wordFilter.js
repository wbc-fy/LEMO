// 同时规范词条与输入。忽略空白、零宽字符和双向控制符，兼容全角字母。
function normalize(text) {
  return text
    .replace(/[！-～]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 65248))
    .toLowerCase()
    .replace(/[\s\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, "");
}

function match(app, text) {
  const values = (Array.isArray(text) ? text : [text]).map(normalize).filter(Boolean);
  if (!values.length) return "";
  const words = app.findAllRecords("sensitive_words");
  for (const row of words) {
    const original = row.getString("word") || "";
    const word = normalize(original);
    if (word && values.some(value => value.includes(word))) return original;
  }
  return "";
}

function checkPart(e) {
  let hit;
  try {
    hit = match(e.app, [e.record.getString("title"), e.record.getString("intro"), e.record.getString("buyLabel")]);
  } catch {
    throw new ApiError(503, "暂时无法审核，请稍后重试");
  }
  if (hit) throw new BadRequestError("作品包含违规词，请修改后重试");
}
module.exports = { match, checkPart };
