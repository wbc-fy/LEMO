/**
 * R-11 真实 PocketBase 负向回归：用户媒体总容量 / 文件数配额 + 孤儿对账只读。
 *
 * 每个用例独立 PB 实例、独立端口与独立 pb_data，不触碰任何真实文件。
 * 断言是「超限写入被 429 拒绝」「删除后额度释放」「失败上传不占额度」
 * 「对账只读且能报出孤儿」，而不是界面提示。
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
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

/* ============================================================
 * R-11 复审：真实缺失文件 / 孤儿文件 / 跨页统计
 *   全部在临时实例 + 临时 storage 目录内制造，不碰任何真实文件。
 * ============================================================ */

async function newMacroUser(baseUrl, superuser, prefix) {
  const handle = `${prefix}_${randomBytes(4).toString("hex")}`;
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

async function newOwnedModel(baseUrl, actor, name, bytes) {
  const form = new FormData();
  form.set("ownerId", actor.id);
  form.set("legacyId", `mq2_${name}_${randomBytes(3).toString("hex")}`);
  form.set("modelName", name);
  form.set("status", "stash");
  form.set("photo", new Blob([pngBytes(bytes)], { type: "image/png" }), `${name}.png`);
  const res = await fetch(`${baseUrl}/api/collections/owned_models/records`, {
    method: "POST",
    headers: { Authorization: actor.token },
    body: form,
    signal: AbortSignal.timeout(20_000),
  });
  const body = await res.json().catch(() => null);
  return { status: res.status, body };
}

async function reconcileReport(baseUrl, superuser, limit = 500) {
  const res = await fetch(`${baseUrl}/api/lemo/media/reconcile`, {
    method: "POST",
    headers: { Authorization: superuser.token, "Content-Type": "application/json" },
    body: JSON.stringify({ limit }),
    signal: AbortSignal.timeout(30_000),
  });
  const report = await res.json().catch(() => null);
  return { status: res.status, report };
}

test("真实 PocketBase：对账能报出真实缺失文件/孤儿文件，用量跨页累加", { timeout: 240_000 }, async (t) => {
  /* 页大小压到 5：usage 若仍一次性 limit=2000 取，跨页行为不会被这组用例暴露，
     但真实「12 行 > 一页」的累加正确性由 totalFiles 断言兜住；更狠的 2500 行分页
     回归在 tests/hooks/mediaquota.test.ts 的 JSVM 桩层。 */
  const { baseUrl, superuser, dataDir } = await startPocketBase(t, {
    LEMO_MEDIA_MAX_BYTES: "10485760",
    LEMO_MEDIA_MAX_FILES: "100",
    LEMO_MEDIA_PAGE_SIZE: "5",
  });

  await t.test("真实缺失文件：删掉磁盘文件后 reconcile 报 missingFiles≥1 且样例带 MISSING", async () => {
    const actor = await newMacroUser(baseUrl, superuser, "mqmissing");
    const created = await newOwnedModel(baseUrl, actor, "missing", 300);
    assert.equal(created.status, 200, JSON.stringify(created.body));
    const photo = Array.isArray(created.body.photo) ? created.body.photo[0] : created.body.photo;
    const filePath = join(dataDir, "storage", created.body.collectionId, created.body.id, photo);
    assert.ok(existsSync(filePath), `测试前置失败：磁盘文件不存在 ${filePath}`);
    rmSync(filePath);

    const { status, report } = await reconcileReport(baseUrl, superuser);
    assert.equal(status, 200, JSON.stringify(report));
    assert.ok(
      report.missingFiles >= 1,
      `reconcile 必须报出被删掉的真实文件，实际 ${JSON.stringify(report)}`
    );
    assert.ok(
      report.samples.some((s) => String(s).startsWith("MISSING ")),
      `样例里应出现 MISSING 前缀，实际 ${JSON.stringify(report.samples)}`
    );
  });

  await t.test("孤儿文件：storage 里写入未引用文件后 reconcile 报 orphanFiles≥1", async () => {
    const actor = await newMacroUser(baseUrl, superuser, "mqorphan");
    const created = await newOwnedModel(baseUrl, actor, "orphan", 300);
    assert.equal(created.status, 200, JSON.stringify(created.body));
    const recordDir = join(dataDir, "storage", created.body.collectionId, created.body.id);
    mkdirSync(dirname(join(recordDir, "x")), { recursive: true });
    writeFileSync(join(recordDir, "orphan-extra.bin"), Buffer.alloc(32, 9));

    const { status, report } = await reconcileReport(baseUrl, superuser);
    assert.equal(status, 200, JSON.stringify(report));
    assert.ok(
      report.orphanFiles >= 1,
      `reconcile 必须报出磁盘上的未引用文件，实际 ${JSON.stringify(report)}`
    );
    assert.ok(
      report.samples.some((s) => String(s).includes("orphan-extra.bin")),
      `样例里应出现孤儿文件名，实际 ${JSON.stringify(report.samples)}`
    );
  });

  await t.test("多页统计：12 条带图记录跨页累加不截断", async () => {
    const actor = await newMacroUser(baseUrl, superuser, "mqpages");
    for (let i = 0; i < 12; i += 1) {
      const created = await newOwnedModel(baseUrl, actor, `page${i}`, 200);
      assert.equal(created.status, 200, JSON.stringify(created.body));
    }
    const { status, report } = await reconcileReport(baseUrl, superuser);
    assert.equal(status, 200, JSON.stringify(report));
    assert.ok(report.scanned >= 12, `应扫描到至少 12 条媒体记录，实际 ${report.scanned}`);
    /* 本实例里只有该用户带图；totalFiles 由 usage 逐页累加得出，截断会少报 */
    assert.ok(
      report.totalFiles >= 12,
      `跨页累加后应 ≥12 个文件，实际 ${JSON.stringify({ totalFiles: report.totalFiles, totalBytes: report.totalBytes })}`
    );
  });
});

/* ============================================================
 * R-11 复审：update 换图绕过 / 并发超额
 * ============================================================ */

async function newPostJson(baseUrl, actor, name) {
  const res = await fetch(`${baseUrl}/api/collections/posts/records`, {
    method: "POST",
    headers: { Authorization: actor.token, "Content-Type": "application/json" },
    body: JSON.stringify({
      legacyId: `mq2_post_${name}_${randomBytes(3).toString("hex")}`,
      /* posts.createRule 要求 authorId = 当前用户（迁移 1798500000），生产前端同样自带 */
      authorId: actor.id,
      title: `并发/绕过测试帖 ${name}`,
      kind: "text",
      status: "published",
    }),
    signal: AbortSignal.timeout(20_000),
  });
  const body = await res.json().catch(() => null);
  return { status: res.status, body };
}

async function patchPostPhoto(baseUrl, actor, postId, name, bytes) {
  const form = new FormData();
  form.set("photo", new Blob([pngBytes(bytes)], { type: "image/png" }), `${name}.png`);
  const res = await fetch(`${baseUrl}/api/collections/posts/records/${postId}`, {
    method: "PATCH",
    headers: { Authorization: actor.token },
    body: form,
    signal: AbortSignal.timeout(20_000),
  });
  const body = await res.json().catch(() => null);
  return { status: res.status, body };
}

test("真实 PocketBase：update 换图不能绕过文件数配额", { timeout: 240_000 }, async (t) => {
  const { baseUrl, superuser } = await startPocketBase(t, {
    LEMO_MEDIA_MAX_FILES: "2",
    LEMO_MEDIA_MAX_BYTES: "1048576",
    LEMO_MEDIA_PAGE_SIZE: "100",
  });

  await t.test("posts：先建 3 条无图帖再逐条 PATCH 加图，只允许 2 条", async () => {
    const actor = await newMacroUser(baseUrl, superuser, "mqpostupd");
    const posts = [];
    for (let i = 0; i < 3; i += 1) {
      const created = await newPostJson(baseUrl, actor, `u${i}`);
      assert.equal(created.status, 200, JSON.stringify(created.body));
      posts.push(created.body.id);
    }
    const statuses = [];
    for (let i = 0; i < posts.length; i += 1) {
      const patched = await patchPostPhoto(baseUrl, actor, posts[i], `upd${i}`, 256);
      statuses.push(patched.status);
    }
    const okCount = statuses.filter((s) => s === 200).length;
    const rejected = statuses.filter((s) => s === 429).length;
    assert.equal(okCount, 2, `帖子换图应被文件数配额拦到只剩 2 次成功，实际 ${JSON.stringify(statuses)}`);
    assert.equal(rejected, 1, `第 3 次换图必须 429，实际 ${JSON.stringify(statuses)}`);
  });

  await t.test("mod_parts：超管建 3 条无图改件后作者 PATCH 加效果图，只允许 2 条", async () => {
    const actor = await newMacroUser(baseUrl, superuser, "mqpartupd");
    const parts = [];
    for (let i = 0; i < 3; i += 1) {
      const part = await superuser.create("mod_parts", {
        authorId: actor.id,
        title: `效果图配额测试改件 ${i}`,
        legacyId: `mq2_part_${i}_${randomBytes(3).toString("hex")}`,
        license: "online",
        /* 1797700000 的发布触发器要求 published 必须有效果图 → 用 draft 建空图行 */
        status: "draft",
      });
      parts.push(part.id);
    }
    const statuses = [];
    for (let i = 0; i < parts.length; i += 1) {
      const form = new FormData();
      form.set("effectPhotos", new Blob([pngBytes(256)], { type: "image/png" }), `effect${i}.png`);
      const res = await fetch(`${baseUrl}/api/collections/mod_parts/records/${parts[i]}`, {
        method: "PATCH",
        headers: { Authorization: actor.token },
        body: form,
        signal: AbortSignal.timeout(20_000),
      });
      statuses.push(res.status);
      await res.json().catch(() => null);
    }
    const okCount = statuses.filter((s) => s === 200).length;
    assert.equal(
      okCount,
      2,
      `改件补效果图应被文件数配额拦到只剩 2 次成功，实际 ${JSON.stringify(statuses)}`
    );
  });
});

test("真实 PocketBase：并发上传不突破配额（原子预留）", { timeout: 240_000 }, async (t) => {
  const { baseUrl, superuser } = await startPocketBase(t, {
    LEMO_MEDIA_MAX_FILES: "2",
    LEMO_MEDIA_MAX_BYTES: "1048576",
    LEMO_MEDIA_PAGE_SIZE: "100",
  });
  const actor = await newMacroUser(baseUrl, superuser, "mqrace");
  const results = await Promise.all(
    Array.from({ length: 8 }, (_, i) => newOwnedModel(baseUrl, actor, `race${i}`, 256))
  );
  const statuses = results.map((r) => r.status);
  const okCount = statuses.filter((s) => s === 200).length;
  const rejected = statuses.filter((s) => s === 429).length;
  assert.ok(
    statuses.every((s) => s === 200 || s === 429),
    `并发结果只应是 200/429，实际 ${JSON.stringify(statuses)}`
  );
  assert.equal(okCount, 2, `文件数上限 2：并发 8 个上传成功数必须正好 2，实际 ${JSON.stringify(statuses)}`);
  assert.equal(rejected, 6, `其余必须 429，实际 ${JSON.stringify(statuses)}`);

  const rows = await superuser.list("owned_models", `ownerId="${actor.id}"`);
  assert.equal(rows.length, 2, `落库记录数必须等于成功数，实际 ${rows.length}`);
  const { status, report } = await reconcileReport(baseUrl, superuser);
  assert.equal(status, 200, JSON.stringify(report));
  assert.equal(report.totalFiles, 2, `磁盘真实文件数必须 ≤ 配额，实际 ${JSON.stringify(report)}`);
});

/* ============================================================
 * R-11 复审：chunked（未知 Content-Length）仍按真实文件大小限流
 * ============================================================ */

async function chunkedOwnedModel(baseUrl, actor, name, bytes) {
  const boundary = `----lemoquota${randomBytes(6).toString("hex")}`;
  const chunks = [];
  const field = (k, v) => chunks.push(Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`
  ));
  field("ownerId", actor.id);
  field("legacyId", `mq2_chunk_${name}_${randomBytes(3).toString("hex")}`);
  field("modelName", name);
  field("status", "stash");
  chunks.push(Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="photo"; filename="${name}.png"\r\nContent-Type: image/png\r\n\r\n`
  ));
  chunks.push(pngBytes(bytes));
  chunks.push(Buffer.from(`\r\n--${boundary}--\r\n`));
  const payload = Buffer.concat(chunks);
  return new Promise((resolve, reject) => {
    const req = http.request(`${baseUrl}/api/collections/owned_models/records`, {
      method: "POST",
      /* 刻意不发 Content-Length：Node 走 Transfer-Encoding: chunked */
      headers: { Authorization: actor.token, "Content-Type": `multipart/form-data; boundary=${boundary}` },
    }, (res) => {
      let text = "";
      res.on("data", (d) => { text += d; });
      res.on("end", () => resolve({ status: res.statusCode, body: text }));
    });
    req.on("error", reject);
    const third = Math.floor(payload.length / 3);
    req.write(payload.subarray(0, third));
    setTimeout(() => {
      req.write(payload.subarray(third, third * 2));
      setTimeout(() => req.end(payload.subarray(third * 2)), 50);
    }, 50);
  });
}

test("真实 PocketBase：chunked 无 Content-Length 仍按真实文件大小限流", { timeout: 240_000 }, async (t) => {
  const { baseUrl, superuser } = await startPocketBase(t, {
    LEMO_MEDIA_MAX_BYTES: "1000",
    LEMO_MEDIA_MAX_FILES: "50",
    LEMO_MEDIA_PAGE_SIZE: "100",
  });
  const actor = await newMacroUser(baseUrl, superuser, "mqchunked");
  const first = await chunkedOwnedModel(baseUrl, actor, "chunk1", 700);
  assert.equal(first.status, 200, `首个 chunked 上传应通过，实际 ${first.status} ${first.body}`);
  const second = await chunkedOwnedModel(baseUrl, actor, "chunk2", 700);
  assert.equal(
    second.status,
    429,
    `未知 Content-Length 时也必须按真实文件大小拒绝超额，实际 ${second.status} ${second.body}`
  );
});

/* ============================================================
 * P12 复审缺陷①：对账扫描上限不得把「正常但未扫到」的记录目录误报为孤儿
 *   reconcile(limit) 的 known 只该用于快速跳过，判决孤儿前必须
 *   `findRecordById` 真正确认数据库里没有该记录。
 * ============================================================ */

async function ledgerOf(baseUrl, superuser, ownerId) {
  const rows = await superuser.list("media_usage", `ownerId="${ownerId}"`);
  assert.ok(rows.length <= 1, `media_usage 每个 owner 只应有一行，实际 ${rows.length}`);
  if (!rows.length) return { exists: false, bytes: 0, files: 0, version: 0 };
  const row = rows[0];
  return {
    exists: true,
    bytes: Number(row.bytes || 0),
    files: Number(row.files || 0),
    version: Number(row.version || 0),
  };
}

async function recalcRequest(baseUrl, superuser) {
  const res = await fetch(`${baseUrl}/api/lemo/media/recalc`, {
    method: "POST",
    headers: { Authorization: superuser.token, "Content-Type": "application/json" },
    body: "{}",
    signal: AbortSignal.timeout(60_000),
  });
  const report = await res.json().catch(() => null);
  return { status: res.status, report };
}

test("真实 PocketBase：对账扫描上限外的正常记录目录不得误报为孤儿", { timeout: 240_000 }, async (t) => {
  const { baseUrl, superuser } = await startPocketBase(t, {
    LEMO_MEDIA_MAX_BYTES: "10485760",
    LEMO_MEDIA_MAX_FILES: "100",
    LEMO_MEDIA_PAGE_SIZE: "100",
  });
  const actor = await newMacroUser(baseUrl, superuser, "mqscanlimit");
  for (let i = 0; i < 3; i += 1) {
    const created = await newOwnedModel(baseUrl, actor, `limit${i}`, 200);
    assert.equal(created.status, 200, JSON.stringify(created.body));
  }
  /* limit=2 → 第 3 条记录没被扫到。修复前它的目录会被整目录计成 orphanFiles。 */
  const { status, report } = await reconcileReport(baseUrl, superuser, 2);
  assert.equal(status, 200, JSON.stringify(report));
  assert.equal(
    report.orphanFiles,
    0,
    `扫描上限外仍然存在的正常记录目录不得计入孤儿，实际 ${JSON.stringify(report)}`
  );
  assert.equal(report.orphanRecordDirs, 0, `未删除的记录目录不得计入 orphanRecordDirs，实际 ${JSON.stringify(report)}`);
  assert.equal(report.unconfirmedDirs, 0, `正常路径不应有无法确认的目录，实际 ${JSON.stringify(report)}`);
  assert.equal(report.scanLimit, 2, `对账结果必须回显实际扫描上限，实际 ${JSON.stringify(report.scanLimit)}`);
  /* scanned 是各集合累加值（每个集合各自 limit），只断言至少扫到了本用例的记录 */
  assert.ok(report.scanned >= 2, `应至少扫到 2 条记录，实际 ${report.scanned}`);
});

test("真实 PocketBase：真孤儿文件与真缺记录目录仍然被发现", { timeout: 240_000 }, async (t) => {
  const { baseUrl, superuser, dataDir } = await startPocketBase(t, {
    LEMO_MEDIA_MAX_BYTES: "10485760",
    LEMO_MEDIA_MAX_FILES: "100",
    LEMO_MEDIA_PAGE_SIZE: "100",
  });
  const actor = await newMacroUser(baseUrl, superuser, "mqorphan");
  const created = await newOwnedModel(baseUrl, actor, "realorphan", 300);
  assert.equal(created.status, 200, JSON.stringify(created.body));

  /* ① 已存在记录的目录里放一个字段未引用的文件 → 真孤儿文件 */
  const recordDir = join(dataDir, "storage", created.body.collectionId, created.body.id);
  writeFileSync(join(recordDir, "orphan-extra.bin"), Buffer.alloc(32, 9));

  /* ② 记录 id 在数据库里根本不存在 → 整目录是真孤儿（确认后计入 orphanRecordDirs） */
  const ghostId = "zzzzzzzzzzzzzz1";
  const ghostDir = join(dataDir, "storage", created.body.collectionId, ghostId);
  mkdirSync(ghostDir, { recursive: true });
  writeFileSync(join(ghostDir, "ghost.png"), Buffer.alloc(64, 3));

  const { status, report } = await reconcileReport(baseUrl, superuser, 500);
  assert.equal(status, 200, JSON.stringify(report));
  assert.ok(report.orphanFiles >= 1, `已存在记录目录里的未引用文件必须计入孤儿，实际 ${JSON.stringify(report)}`);
  assert.ok(
    report.samples.some((s) => String(s).includes("orphan-extra.bin")),
    `样例里应出现孤儿文件名，实际 ${JSON.stringify(report.samples)}`
  );
  assert.ok(
    report.orphanRecordDirs >= 1,
    `记录不存在的目录必须计入 orphanRecordDirs，实际 ${JSON.stringify(report)}`
  );
  assert.ok(
    report.samples.some((s) => String(s).includes(ghostId)),
    `样例里应出现被确认不存在的记录 id，实际 ${JSON.stringify(report.samples)}`
  );
  assert.equal(report.unconfirmedDirs, 0, `正常路径不应有无法确认的目录，实际 ${JSON.stringify(report)}`);
});

/* ============================================================
 * P12 复审缺陷②：recalc 快照 vs 并发上传/结算的账本覆盖竞态
 *   LEMO_MEDIA_RECALC_SCAN_DELAY_MS 是仅用于测试/排障的注入点：
 *   扫描完成后、写回前 sleep，把竞态窗口放大到可确定复现。
 * ============================================================ */

test("真实 PocketBase：recalc 快照不覆盖扫描期间的并发结算（版本 CAS）", { timeout: 240_000 }, async (t) => {
  const { baseUrl, superuser } = await startPocketBase(t, {
    LEMO_MEDIA_MAX_BYTES: "10485760",
    LEMO_MEDIA_MAX_FILES: "50",
    LEMO_MEDIA_PAGE_SIZE: "100",
    LEMO_MEDIA_RECALC_SCAN_DELAY_MS: "800",
  });
  const actor = await newMacroUser(baseUrl, superuser, "mqrecalc");
  const first = await newOwnedModel(baseUrl, actor, "recalc1", 300);
  assert.equal(first.status, 200, JSON.stringify(first.body));
  const before = await ledgerOf(baseUrl, superuser, actor.id);
  assert.equal(before.files, 1, `首次上传结算后账本 files 应为 1，实际 ${JSON.stringify(before)}`);
  assert.ok(before.version >= 1, `结算写入必须 bump version，实际 ${JSON.stringify(before)}`);

  /* 发起 recalc（扫描后 sleep 800ms），在延迟窗口内并发上传第 2 个文件 */
  const recalcPromise = recalcRequest(baseUrl, superuser);
  await delay(250);
  const second = await newOwnedModel(baseUrl, actor, "recalc2", 300);
  assert.equal(second.status, 200, JSON.stringify(second.body));

  const { status, report } = await recalcPromise;
  assert.equal(status, 200, `recalc 路由应可用，实际 ${status} ${JSON.stringify(report)}`);
  const after = await ledgerOf(baseUrl, superuser, actor.id);
  assert.equal(
    after.files,
    2,
    `recalc 不得用扫描快照覆盖扫描期间的并发结算（账本倒退），实际 ${JSON.stringify(after)}`
  );
  assert.ok(after.bytes >= 600, `账本字节数必须同时包含两个文件，实际 ${JSON.stringify(after)}`);
  assert.ok(
    after.version > before.version,
    `并发结算必须留下版本痕迹，before=${JSON.stringify(before)} after=${JSON.stringify(after)}`
  );
  assert.ok(
    Number(report.skippedOwners) >= 1,
    `扫描期间被并发改过的 owner 必须被 CAS 跳过并计数，实际 ${JSON.stringify(report)}`
  );
});

