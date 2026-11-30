/**
 * B3 / B5 测试：列表判定与体积口径。
 * 运行：node --test tests/r2
 */
import test from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { judgeList } from "../../bench/lib/list-core.mjs";
import { measureBody, utf8Bytes } from "../../bench/lib/bytes.mjs";

const res = (status, body) => ({
  status,
  json: () => {
    if (body === "BAD_JSON") throw new Error("invalid json");
    return body;
  },
});

test("B3 新实现：0/1/19/20 条均合法（末页成功）", () => {
  for (const n of [0, 1, 19, 20]) {
    const out = judgeList(res(200, { items: Array.from({ length: n }, (_, i) => ({ id: `p${i}` })) }), 20, "new");
    assert.equal(out.ok, true, `${n} 条应成功`);
    assert.equal(out.completed, 1);
  }
});

test("B3 旧实现：0/1/19 条被误判失败（修前缺陷）", () => {
  for (const n of [0, 1, 19]) {
    const out = judgeList(res(200, { items: Array.from({ length: n }, () => ({})) }), 20, "old");
    assert.equal(out.ok, false);
    assert.equal(out.reason, "not_full_page");
  }
});

test("B3 21 条、非数组、坏 JSON、500 一律失败", () => {
  const cases = [
    [res(200, { items: Array.from({ length: 21 }, () => ({})) }), "over_limit"],
    [res(200, { items: "nope" }), "items_not_array"],
    [res(200, "BAD_JSON"), "bad_json"],
    [res(500, { items: [] }), "http_500"],
  ];
  for (const [r, reason] of cases) {
    const out = judgeList(r, 20, "new");
    assert.equal(out.ok, false);
    assert.equal(out.reason, reason);
    assert.equal(out.failed, 1);
  }
});

test("B3 每个完成操作都落入成功或失败，且记录 HTTP 状态", () => {
  const ok = judgeList(res(200, { items: [] }), 20, "new");
  const bad = judgeList(res(503, null), 20, "new");
  assert.deepEqual([ok.completed, ok.failed, ok.status], [1, 0, 200]);
  assert.deepEqual([bad.completed, bad.failed, bad.status], [0, 1, 503]);
});

test("B5 中文/emoji：JS length 与 UTF-8 字节不同，必须按字节", () => {
  const text = JSON.stringify({ items: Array.from({ length: 40 }, () => ({ a: "中文", b: "🚀" })) });
  const m = measureBody(text, utf8Bytes(text));
  assert.ok(m.decodedBytes > m.jsLength, `utf8=${m.decodedBytes} js=${m.jsLength}`);
  const gz = gzipSync(Buffer.from(text, "utf8")).length;
  assert.ok(gz < m.decodedBytes, `gzip=${gz} decoded=${m.decodedBytes}`);
});

test("B5 wireBytes 与 decodedBytes 分开，缺省时不拿 string.length 冒充", () => {
  const text = JSON.stringify({ a: "模型", b: "🎯" });
  const m = measureBody(text, 1234);
  assert.equal(m.wireBytes, 1234);
  assert.notEqual(m.wireBytes, m.jsLength);
  const noWire = measureBody(text);
  assert.equal(noWire.wireBytes, noWire.decodedBytes);
});
