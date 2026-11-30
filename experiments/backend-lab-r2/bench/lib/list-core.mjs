/**
 * 列表响应判定（B3）：新实现把“合法末页（0..limit）”算成功；
 * 旧实现要求恰好 limit 条，导致末页/空结果被误判失败。
 * 结构错误、超 limit、非 200 一律失败；每个完成操作必须落入成功/失败。
 */
export function judgeList(res, limit, mode = "new") {
  const out = { status: res.status, ok: false, reason: "", itemCount: null, requests: 1, completed: 0, failed: 0 };
  if (res.status !== 200) {
    out.reason = `http_${res.status}`;
    out.failed = 1;
    return out;
  }
  let body;
  try {
    body = res.json();
  } catch {
    out.reason = "bad_json";
    out.failed = 1;
    return out;
  }
  if (!body || !Array.isArray(body.items)) {
    out.reason = "items_not_array";
    out.failed = 1;
    return out;
  }
  out.itemCount = body.items.length;
  if (body.items.length > limit) {
    out.reason = "over_limit";
    out.failed = 1;
    return out;
  }
  if (mode === "old" && body.items.length !== limit) {
    out.reason = "not_full_page";
    out.failed = 1;
    return out;
  }
  out.ok = true;
  out.completed = 1;
  return out;
}
