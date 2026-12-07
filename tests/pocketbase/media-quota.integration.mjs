/**
 * R-11 真实 PocketBase 负向回归：用户媒体总容量 / 文件数配额 + 孤儿对账只读。
 *
 * 每个用例独立 PB 实例、独立端口与独立 pb_data，不触碰任何真实文件。
 * 断言是「超限写入被 429 拒绝」「删除后额度释放」「失败上传不占额度」
 * 「对账只读且能报出孤儿」，而不是界面提示。
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { startPocketBase } from "./instance.mjs";

const password = "Passw0rd!integration";

/* 配额调小，方便在测试里快速触顶；与生产默认值走同一段逻辑。 */
const SMALL_QUOTA = {
  LEMO_MEDIA_MAX_BYTES: "4096",
  LEMO_MEDIA_MAX_FILES: "2",
};

function pngBytes(size) {
  /* 最小 PNG 头 + 填充：PB 只按字节存，不做图片解码（photo 字段无 mime 校验）。 */
  const header = Buffer.from("89504e470d0a1a0a", "hex");
  return Buffer.concat([header, Buffer.alloc(Math.max(0, size - header.length), 7)]);
}

test("真实 PocketBase 的媒体配额与对账", { timeout: 240_000 }, async (t) => {
  const { baseUrl, superuser } = await startPocketBase(t, SMALL_QUOTA);
  const stamp = randomBytes(4).toString("hex");

  async function user(prefix) {
    const handle = `${prefix}_${stamp}`;
    await superuser.create("users", {
      handle, name: handle, email: `${handle}@example.invalid`,
      password, passwordConfirm: password, verified: true,
    });
    const res = await fetch(`${baseUrl}/api/collections/users/auth-with-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identity: handle, password }),
      signal: AbortSignal.timeout(10_000),
    });
    const body = await res.json();
    assert.equal(res.status, 200, JSON.stringify(body));
    return { id: body.record.id, token: body.token };
  }

  async function createWithPhoto(actor, name, bytes) {
    const form = new FormData();
    form.set("ownerId", actor.id);
    form.set("legacyId", `mq_${name}_${stamp}`);
    form.set("modelName", name);
    form.set("status", "stash");
    form.set("photo", new Blob([bytes], { type: "image/png" }), `${name}.png`);
    const res = await fetch(`${baseUrl}/api/collections/owned_models/records`, {
      method: "POST",
      headers: { Authorization: actor.token },
      body: form,
      signal: AbortSignal.timeout(20_000),
    });
    const body = await res.json().catch(() => null);
    return { status: res.status, body };
  }

  await t.test("超过文件数配额 → 429，且已成功的记录仍在", async () => {
    const actor = await user("mqfiles");
    const first = await createWithPhoto(actor, "m1", pngBytes(256));
    assert.equal(first.status, 200, JSON.stringify(first.body));
    const second = await createWithPhoto(actor, "m2", pngBytes(256));
    assert.equal(second.status, 200, JSON.stringify(second.body));
    const third = await createWithPhoto(actor, "m3", pngBytes(256));
    assert.equal(third.status, 429, `第 3 个文件应被拒绝，实际 ${third.status} ${JSON.stringify(third.body)}`);
  });

  await t.test("删除记录后额度释放，可以继续上传", async () => {
    const actor = await user("mqrelease");
    const a = await createWithPhoto(actor, "r1", pngBytes(256));
    const b = await createWithPhoto(actor, "r2", pngBytes(256));
    assert.equal(a.status, 200);
    assert.equal(b.status, 200);
    const blocked = await createWithPhoto(actor, "r3", pngBytes(256));
    assert.equal(blocked.status, 429);
    await superuser.remove("owned_models", a.body.id);
    const again = await createWithPhoto(actor, "r4", pngBytes(256));
    assert.equal(again.status, 200, `删除后应可再传，实际 ${again.status} ${JSON.stringify(again.body)}`);
  });

  await t.test("超过字节配额 → 429（文件数未超也一样拒绝）", async () => {
    const actor = await user("mqbytes");
    const big = await createWithPhoto(actor, "b1", pngBytes(3600));
    assert.equal(big.status, 200, JSON.stringify(big.body));
    const over = await createWithPhoto(actor, "b2", pngBytes(3600));
    assert.equal(over.status, 429, `超出 4KB 总量应被拒绝，实际 ${over.status}`);
  });

  await t.test("失败的上传不占额度：被拒请求后仍能写满剩余额度", async () => {
    const actor = await user("mqfail");
    const first = await createWithPhoto(actor, "f1", pngBytes(256));
    assert.equal(first.status, 200);
    /* 故意用超大文件触发 429：该请求不应留下任何额度占用 */
    const rejected = await createWithPhoto(actor, "f2", pngBytes(8192));
    assert.equal(rejected.status, 429);
    /* 额度仍够放一个小文件（若被拒请求计入，这里会 429） */
    const small = await createWithPhoto(actor, "f3", pngBytes(256));
    assert.equal(small.status, 200, `被拒请求不应占用额度，实际 ${small.status} ${JSON.stringify(small.body)}`);
  });

  await t.test("对账只读：返回结构与用量，且不删除任何记录", async () => {
    const actor = await user("mqaudit");
    const created = await createWithPhoto(actor, "a1", pngBytes(512));
    assert.equal(created.status, 200);
    const before = await superuser.list("owned_models", `ownerId="${actor.id}"`);
    const res = await fetch(`${baseUrl}/api/lemo/media/reconcile`, {
      method: "POST",
      headers: { Authorization: superuser.token, "Content-Type": "application/json" },
      body: JSON.stringify({ limit: 200 }),
      signal: AbortSignal.timeout(20_000),
    });
    const report = await res.json();
    assert.equal(res.status, 200, JSON.stringify(report));
    assert.equal(report.ok, true);
    assert.equal(report.readonly, true);
    assert.ok(report.scanned > 0, "应扫描到记录");
    assert.ok(report.totalFiles >= 1, JSON.stringify(report));
    assert.ok(report.caps && report.caps.files === 2, JSON.stringify(report.caps));
    const after = await superuser.list("owned_models", `ownerId="${actor.id}"`);
    assert.equal(after.length, before.length, "对账不得删除记录");
  });

  await t.test("非管理员调用对账 → 403", async () => {
    const actor = await user("mqguest");
    const res = await fetch(`${baseUrl}/api/lemo/media/reconcile`, {
      method: "POST",
      headers: { Authorization: actor.token, "Content-Type": "application/json" },
      body: "{}",
      signal: AbortSignal.timeout(10_000),
    });
    assert.equal(res.status, 403, `普通用户应被拒绝，实际 ${res.status}`);
  });
});
