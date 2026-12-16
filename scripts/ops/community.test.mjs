import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { origin, sample } from "./community-load.mjs";
import { transition, notify, check } from "./community-watch.mjs";

test("连续三次异常告警，两次成功恢复，单次抖动不改变状态", () => {
  let state = { failures: 0, successes: 0, down: false };
  for (const [ok, down] of [[false,false],[true,false],[false,false],[false,false],[false,true],
    [true,true],[false,true],[true,true],[true,false]]) {
    state = transition(state, ok);
    assert.equal(state.down, down);
  }
});
test("只读探测验证响应内容，压测拒绝开发端口、跳转与错误结果", async t => {
  for (const port of ["3000","8090","http://example.com","99999", "3000/page"]) assert.throws(() => origin(port));
  let requests = 0;
  const server = createServer((req,res) => {
    requests++;
    if (req.url === "/bad") res.writeHead(302, { location: "/" });
    res.end('{"ready":true}');
  });
  await new Promise(done => server.listen(0,"127.0.0.1",done));
  t.after(() => server.close());
  const base = origin(server.address().port);
  assert.equal((await check(base, "ready", true)).ok, true);
  assert.equal((await check(base, "code", 200)).ok, false);
  assert.equal((await sample(base, 5, 2, () => true, 6000)).pass, true);
  assert.equal((await sample(base + "/bad", 3, 2, () => true, 6000)).failed, 3);
  assert.equal(await notify(base, {}), false);
  assert.equal(requests, 10);
});
