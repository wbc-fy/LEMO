/**
 * PB 点赞/取消的“决策核心”，供 k6 与 Node 单测共用。
 *
 * client：{ get(url,headers), post(url,body,headers), del(url,headers) } -> {status,json()}
 *
 * 新实现（mode="new"）只在确认目标状态达成时算成功：
 *   - 400 冲突必须回查关系；lookup 401/503 失败；
 *   - 取消后必须回查；404 仅在确认无关系时算幂等成功；
 *   - requests 与 completed 分开，并记录逐步骤事件，供按“步骤/状态码/原因”归因。
 *
 * 旧实现（mode="old"）保留修前行为，仅用于 B1/B2 对照。
 */
export function createState() {
  return { liked: false, rowId: null };
}

export async function runLike(client, opts) {
  const { base, token, userId, postId, state, mode = "new" } = opts;
  const headers = { "content-type": "application/json", authorization: token };
  const lookupFilter = `ownerId="${userId}" && kind="like" && postId="${postId}"`;
  const lookupUrl = () =>
    `${base}/api/collections/user_interactions/records?${encodeURIComponent("filter")}=${encodeURIComponent(lookupFilter)}&perPage=1`;
  const out = {
    requests: 0,
    completed: 0,
    failed: 0,
    conflict: 0,
    statuses: [],
    events: [],
    reason: "",
    failureStep: "",
  };
  const call = (step, fn) => {
    out.requests++;
    const res = fn();
    out.statuses.push(res.status);
    out.events.push({ step, status: res.status });
    return res;
  };
  const ok = (conflict = false) => {
    out.completed++;
    if (conflict) out.conflict++;
    return out;
  };
  const fail = (reason, step) => {
    out.failed++;
    out.reason = out.reason || reason;
    out.failureStep = out.failureStep || step;
    return out;
  };
  const findRows = (step) => {
    const res = call(step, () => client.get(lookupUrl(), headers));
    if (res.status !== 200) return { rows: null, status: res.status };
    const items = res.json("items") ?? [];
    return { rows: items, status: res.status };
  };

  if (!state.liked) {
    const res = call("create", () =>
      client.post(`${base}/api/collections/user_interactions/records`, JSON.stringify({
        ownerId: userId,
        kind: "like",
        postId,
      }), headers)
    );
    if (res.status === 200) {
      state.liked = true;
      state.rowId = res.json("id") ?? null;
      return ok();
    }
    if (res.status === 400) {
      if (mode === "old") {
        state.liked = true;
        return ok(true);
      }
      const { rows, status } = findRows("conflict-lookup");
      if (rows === null) return fail(`conflict_lookup_http_${status}`, "conflict-lookup");
      if (rows.length) {
        state.liked = true;
        state.rowId = rows[0].id;
        return ok(true);
      }
      return fail("conflict_unverified", "conflict-lookup");
    }
    return fail(`create_http_${res.status}`, "create");
  }

  // 取消：确保有 rowId；没有就 lookup
  if (!state.rowId) {
    const { rows, status } = findRows("predelete-lookup");
    if (rows === null) {
      if (mode === "old") {
        state.liked = false;
        return ok();
      }
      return fail(`predelete_lookup_http_${status}`, "predelete-lookup");
    }
    if (!rows.length) {
      state.liked = false;
      return ok();
    }
    state.rowId = rows[0].id;
  }

  const del = call("delete", () =>
    client.del(`${base}/api/collections/user_interactions/records/${state.rowId}`, headers)
  );
  if (del.status !== 204 && del.status !== 200 && del.status !== 404) {
    return fail(`delete_http_${del.status}`, "delete");
  }

  if (mode === "old") {
    state.liked = false;
    state.rowId = null;
    return ok(del.status === 404);
  }

  const { rows, status } = findRows("verify-delete");
  if (rows === null) return fail(`verify_lookup_http_${status}`, "verify-delete");
  if (rows.length) return fail("verify_still_present", "verify-delete");
  state.liked = false;
  state.rowId = null;
  return ok(del.status === 404);
}
