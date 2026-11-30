/**
 * B1/B2 修前修后对照：用可控响应驱动 PB 点赞/取消决策核心。
 * 运行：node --test tests/r2
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createState, runLike } from "../../bench/lib/pb-like.mjs";

const base = "http://mock";

/** 简易 PB client 替身：用 relation 集合模拟库内关系。 */
function fakeClient(opts = {}) {
  const relations = new Map(); // rowId -> true
  let nextId = 1;
  if (opts.preload) for (let i = 0; i < opts.preload; i++) relations.set(`i${nextId++}`, true);
  const statuses = (s) => (typeof s === "function" ? s() : s);
  const json = (obj) => (key) => (key ? obj[key] : obj);
  return {
    relations,
    get(url, headers) {
      const status = statuses(opts.lookupStatus ?? 200);
      if (status !== 200) return { status, json: () => ({}) };
      const items = [...relations.keys()].map((id) => ({ id }));
      return { status, json: json({ items }) };
    },
    post(url, body, headers) {
      const status = statuses(opts.createStatus ?? 200);
      if (status === 200) {
        relations.set(`i${nextId}`, true);
        return { status, json: json({ id: `i${nextId++}` }) };
      }
      if (opts.conflictCreatesRelation && status === 400) relations.set(`i${nextId++}`, true);
      return { status, json: json({}) };
    },
    del(url, headers) {
      const status = statuses(opts.deleteStatus ?? 204);
      if (status === 204 || status === 200) {
        const id = url.split("/").pop();
        if (opts.deleteLeavesRelation) return { status, json: json({}) };
        relations.delete(id);
      }
      return { status, json: json({}) };
    },
  };
}

test("B1 success: 200 建关系 = 成功，1 请求 1 完成", async () => {
  const state = createState();
  const out = await runLike(fakeClient(), { base, token: "t", userId: "u1", postId: "p1", state, mode: "new" });
  assert.equal(out.completed, 1);
  assert.equal(out.requests, 1);
  assert.equal(state.liked, true);
});

test("B1 conflict: 400 且关系存在 = 冲突成功，必须回查", async () => {
  const state = createState();
  const out = await runLike(fakeClient({ createStatus: 400, conflictCreatesRelation: true }), {
    base, token: "t", userId: "u1", postId: "p1", state, mode: "new",
  });
  assert.equal(out.completed, 1);
  assert.equal(out.conflict, 1);
  assert.equal(out.requests, 2); // 建 + 回查
});

test("B1 validation 400 且无关系: 新实现失败，旧实现误判成功", async () => {
  const stateNew = createState();
  const newOut = await runLike(fakeClient({ createStatus: 400 }), {
    base, token: "t", userId: "u1", postId: "p1", state: stateNew, mode: "new",
  });
  assert.equal(newOut.failed, 1);

  const stateOld = createState();
  const oldOut = await runLike(fakeClient({ createStatus: 400 }), {
    base, token: "t", userId: "u1", postId: "p1", state: stateOld, mode: "old",
  });
  assert.equal(oldOut.completed, 1, "旧实现把普通 400 当成功（修前缺陷）");
});

test("B1 lookup 401/503 时不得算成功", async () => {
  for (const status of [401, 503]) {
    const state = createState();
    const out = await runLike(fakeClient({ createStatus: 400, lookupStatus: status }), {
      base, token: "t", userId: "u1", postId: "p1", state, mode: "new",
    });
    assert.equal(out.failed, 1, `lookup ${status} 应失败`);
    assert.equal(out.completed, 0);

    const stateOld = createState();
    const oldOut = await runLike(fakeClient({ createStatus: 400, lookupStatus: status }), {
      base, token: "t", userId: "u1", postId: "p1", state: stateOld, mode: "old",
    });
    assert.equal(oldOut.completed, 1, "旧实现把 lookup 失败当成功（修前缺陷）");
  }
});

test("B2 lookup 为空视为幂等成功", async () => {
  const state = createState();
  state.liked = true; // 本地以为已赞，但库内无关系、无 rowId
  const out = await runLike(fakeClient(), { base, token: "t", userId: "u1", postId: "p1", state, mode: "new" });
  assert.equal(out.completed, 1);
  assert.equal(out.requests, 1); // 只 lookup
  assert.equal(state.liked, false);
});

test("B2 删除 204 但关系仍在：新实现必须失败，旧实现通过", async () => {
  const stateNew = createState();
  stateNew.liked = true;
  stateNew.rowId = "i1";
  const newOut = await runLike(fakeClient({ preload: 1, deleteLeavesRelation: true }), {
    base, token: "t", userId: "u1", postId: "p1", state: stateNew, mode: "new",
  });
  assert.equal(newOut.failed, 1, "删后回查仍在必须失败");

  const stateOld = createState();
  stateOld.liked = true;
  stateOld.rowId = "i1";
  const oldOut = await runLike(fakeClient({ preload: 1, deleteLeavesRelation: true }), {
    base, token: "t", userId: "u1", postId: "p1", state: stateOld, mode: "old",
  });
  assert.equal(oldOut.completed, 1, "旧实现不核对删除结果（修前缺陷）");
});

test("B2 删除失败 500 = 业务失败", async () => {
  const state = createState();
  state.liked = true;
  state.rowId = "i1";
  const out = await runLike(fakeClient({ preload: 1, deleteStatus: 500 }), {
    base, token: "t", userId: "u1", postId: "p1", state, mode: "new",
  });
  assert.equal(out.failed, 1);
  assert.equal(state.liked, true, "失败后不应假装已取消");
});

test("B2 无 rowId、库内有关系：必须在同一逻辑操作内查+删", async () => {
  const state = createState();
  state.liked = true;
  const client = fakeClient({ preload: 1 });
  const out = await runLike(client, { base, token: "t", userId: "u1", postId: "p1", state, mode: "new" });
  assert.equal(out.completed, 1);
  assert.equal(client.relations.size, 0);
  assert.equal(out.requests, 3); // lookup + delete + verify
});
