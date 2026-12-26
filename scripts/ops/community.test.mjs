import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { origin, sample } from "./community-load.mjs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { capacity, checkDisk, reporter, transition, notify, check } from "./community-watch.mjs";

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

test("容量阈值包含保留空间、2 GiB 边界及 inode 耗尽", () => {
  const stat = { blocks: 10100, bfree: 1700, bavail: 1600, bsize: 2 ** 21, files: 1000, ffree: 51 };
  assert.equal(capacity(stat).ok, true);
  assert.equal(capacity({ ...stat, bfree: 1600, bavail: 1500 }).ok, false);
  assert.equal(capacity({ ...stat, bavail: 1400 }).ok, false);
  assert.equal(capacity({ ...stat, blocks: 3000, bavail: 1024 }).ok, true);
  assert.equal(capacity({ ...stat, blocks: 3000, bavail: 1023 }).ok, false);
  assert.equal(capacity({ ...stat, ffree: 50 }).ok, false);
  assert.equal(capacity({ ...stat, files: 0, ffree: 0 }).ok, true);
  const shared = capacity({ ...stat, files: 999, ffree: 1000000, bavail: 500 });
  assert.equal(shared.inodeKnown, false);
  assert.equal(shared.ok, false);
  assert.throws(() => capacity({ ...stat, bavail: NaN }));
});

test("只接受空文件标记，缺失、目录、非空都按异常处理且不泄漏路径", async t => {
  const dir = await mkdtemp(join(tmpdir(), "lemo-capacity-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "private-marker");
  assert.deepEqual(await checkDisk(file), { ok: false, error: "disk-unavailable" });
  assert.equal((await checkDisk(dir)).ok, false);
  await writeFile(file, "test");
  assert.equal((await checkDisk(file)).ok, false);
  await writeFile(file, "");
  assert.ok(Number.isFinite((await checkDisk(file)).freeMiB));
});

test("分卷去重，投递失败才重试，恢复也仅发一次，容量不出本机", async () => {
  const events = [];
  const report = reporter(async e => { events.push(e); return events.length !== 1; }, () => {}, () => {});
  for (const ok of [false, false, false, false, false, true, true, true]) {
    await report("disk-pb", { ok, freeMiB: 100 });
    await report("disk-caddy", { ok: true });
  }
  assert.deepEqual(events.map(e => e.status), ["down", "down", "recovered"]);
  for (const event of events) {
    assert.deepEqual(Object.keys(event).sort(), ["at", "service", "status"]);
    assert.equal(event.service, "disk-pb");
  }
});

test("HTTPS 通知限定地址协议，拒绝重定向和失败响应，测试不出网", async t => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (_, options) => {
    calls++;
    assert.equal(options.redirect, "error");
    assert.equal(options.method, "POST");
    return new Response(null, { status: calls === 1 ? 503 : 204 });
  });
  assert.equal(await notify("", {}), true);
  assert.equal(await notify("http://example.invalid", {}), false);
  assert.equal(await notify("https://example.invalid", {}), false);
  assert.equal(await notify("https://example.invalid", {}), true);
  assert.equal(calls, 2);
});
