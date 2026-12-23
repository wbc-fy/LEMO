import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import sharp from "sharp";
import Green from "@alicloud/green20220302";
import core from "@alicloud/openapi-core";
import { detector, verdict, once, run } from "../../scripts/green-review.mjs";
import { startPocketBase } from "./instance.mjs";
import helper from "../../backend/pb_hooks/_green.js";

const png = () =>
  sharp({ create: { width: 32, height: 32, channels: 3, background: "red" } })
    .png()
    .toBuffer();
test("默认关闭、北京时间换月与阿里云 SDK 模拟传输", async () => {
  assert.equal(await run({}), "off");
  assert.equal(helper.month(Date.parse("2026-12-31T15:59:59Z")), "2026-12");
  assert.equal(helper.month(Date.parse("2026-12-31T16:00:00Z")), "2027-01");
  const client = new Green.default(
    new core.$OpenApiUtil.Config({
      accessKeyId: "mock",
      accessKeySecret: "mock",
      endpoint: "green-cip.cn-shanghai.aliyuncs.com",
    }),
  );
  const calls = [];
  client.callApi = async (params, req, options) => {
    calls.push(params.action);
    assert.equal(options.autoretry, false);
    if (params.action === "DescribeUploadToken")
      return {
        statusCode: 200,
        body: {
          Code: 200,
          Data: {
            AccessKeyId: "fake",
            AccessKeySecret: "fake",
            SecurityToken: "fake",
            FileNamePrefix: "tmp/",
            BucketName: "mock",
            OssInternetEndPoint: "oss-cn-shanghai.aliyuncs.com",
          },
        },
      };
    const text = params.action === "TextModerationPlus";
    assert.equal(req.body.Service, text ? "ugc_moderation_byllm_pro" : "baselineCheck");
    const data = JSON.parse(req.body.ServiceParameters);
    if (text) assert.deepEqual(data, { content: "模型交流" });
    else assert.equal(data.ossBucketName, "mock");
    return {
      statusCode: 200,
      body: { Code: 200, RequestId: "mock", Data: { RiskLevel: "none", Result: [{ Label: "nonLabel" }] } },
    };
  };
  const ai = detector(client, (options) => ({
    put: async (key, bytes) => {
      assert.equal(options.secure, true);
      assert.ok(key.startsWith("tmp/"));
      assert.ok(bytes.length);
    },
  }));
  assert.equal(await ai.text("模型交流"), "none");
  assert.equal(await ai.image(await png(), () => {}), "none");
  assert.deepEqual(calls, ["TextModerationPlus", "DescribeUploadToken", "ImageModeration"]);
  for (const riskLevel of ["high", "medium", "low", "unknown"])
    assert.equal(
      verdict({ statusCode: 200, body: { code: 200, requestId: "test", data: { riskLevel } } }),
      "manual",
    );
  for (const result of [undefined, null, [], [{}], [{ label: "nonLabel", riskLevel: "high" }]]) {
    assert.equal(
      verdict({ statusCode: 200, body: { code: 200, requestId: "test", data: { riskLevel: "none", result } } }),
      "manual",
    );
  }
  assert.throws(() => verdict({ statusCode: 200, body: { code: 200 } }));
});
test("关闭时即使带正确内部令牌也不可领稿", async (t) => {
  const token = randomBytes(32).toString("hex");
  const { baseUrl } = await startPocketBase(t, { LEMO_AI_REVIEW: "off", LEMO_GREEN_WORKER_TOKEN: token });
  const response = await fetch(baseUrl + "/api/lemo/internal/green", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Lemo-Green": token },
    body: JSON.stringify({ action: "claim" }),
  });
  assert.equal(response.status, 404);
});
test("机审仅放行当前公开稿，异常、超支和停写转人工", { timeout: 120000 }, async (t) => {
  const token = randomBytes(32).toString("hex");
  let db;
  t.after(() => db?.close());
  const {
    api: guest,
    superuser,
    baseUrl,
    dataDir,
  } = await startPocketBase(t, { LEMO_AI_REVIEW: "relaxed", LEMO_GREEN_WORKER_TOKEN: token });
  db = new DatabaseSync(join(dataDir, "data.db"));
  const password = randomBytes(18).toString("hex");
  const login = async (handle, isAdmin) => {
    await superuser.create("users", { name: handle, handle, password, passwordConfirm: password, isAdmin });
    return guest.signIn("users", handle, password);
  };
  const user = await login("green_author", false),
    admin = await login("green_admin", true);
  const authorId = user.user.id;
  const call = async (body, key = token, headers = {}) => {
    const response = await fetch(baseUrl + "/api/lemo/internal/green", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Lemo-Green": key, ...headers },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw Error("status " + response.status);
    return body.action === "image"
      ? Buffer.from(await response.arrayBuffer())
      : (await response.json()).result;
  };
  const claim = () => call({ action: "claim" });
  const finish = (job, results = ["none"]) =>
    call({ action: "finish", ticket: job.ticket, nonce: job.nonce, results, error: false });
  await assert.rejects(call({ action: "claim" }, "wrong"), /404/);
  await assert.rejects(call({ action: "claim" }, token, { "X-Forwarded-For": "127.0.0.1" }), /404/);
  const config = async (mode, revision) =>
    admin.request("POST", "/api/lemo/patrol", {
      action: "configure",
      settings: { mode, night: false, start: 1, end: 5, media: false },
      note: "测试",
      confirmed: true,
      revision,
    });
  let seq = 0;
  const post = () =>
    user.create("posts", {
      legacyId: "review_" + ++seq,
      authorId,
      kind: "text",
      title: "模型作品",
      status: "published",
    });
  const visible = async (p) => (await guest.tryGet("posts", p.id)).status === 200;
  const p = await post();
  assert.equal(p.status, "pending");
  assert.equal(p.aiTicket, undefined);
  assert.ok(!(await visible(p)));
  const jobs = await Promise.all([claim(), claim()]);
  assert.equal(jobs.filter(Boolean).length, 1);
  const first = jobs.find(Boolean);
  assert.ok(first.text.includes("模型作品"));
  assert.equal((await finish(first)).state, "clear");
  assert.ok(await visible(p));
  await assert.rejects(finish(first));
  assert.equal((await config("away", 0)).status, 200);
  const uncertain = await post();
  assert.equal(await once(call, { text: async () => "manual" }), "risk");
  assert.ok(!(await visible(uncertain)));
  const timeout = await post();
  assert.equal(
    await once(call, {
      text: async () => {
        throw Error();
      },
    }),
    "error",
  );
  assert.ok(!(await visible(timeout)));
  assert.equal(await claim(), null);
  const edited = await post(),
    stale = await claim();
  await user.update("posts", edited.id, { title: "修改稿" });
  await assert.rejects(finish(stale));
  const latest = await claim();
  assert.ok(latest.text.includes("修改稿"));
  assert.equal((await config("stop", 1)).status, 200);
  await assert.rejects(finish(latest));
  assert.ok(!(await visible(edited)));
  assert.equal((await config("normal", 2)).status, 200);
  const model = await user.create("owned_models", {
    ownerId: authorId,
    legacyId: "test_item",
    modelName: "作品",
    note: "私人记录",
    status: "done",
    addedAt: new Date().toISOString(),
    cover: { gradient: ["#112233", "#223344"] },
  });
  const item = await claim();
  assert.ok(!item.text.includes("私人记录"));
  await finish(item);
  await user.update("owned_models", model.id, { note: "仅自己可见" });
  assert.equal(await claim(), null);
  const bytes = await png();
  const form = new FormData();
  form.append("photo", new Blob([bytes], { type: "image/png" }), "image.png");
  const photo = await user.create("posts", {
    legacyId: "photo_draft",
    authorId,
    kind: "text",
    title: "图片笔记",
    status: "published",
    hasImages: true,
  });
  assert.equal(await claim(), null);
  await user.update("posts", photo.id, form);
  const withPhoto = await claim();
  assert.equal(withPhoto.images, 1);
  assert.deepEqual(
    await call({ action: "image", ticket: withPhoto.ticket, nonce: withPhoto.nonce, index: 0 }),
    bytes,
  );
  assert.equal((await finish(withPhoto, ["none"])).state, "risk");
  assert.ok(!(await visible(photo)));
  const dm = await user.create("private_messages", {
    senderId: authorId,
    recipientId: admin.user.id,
    text: "私信不外发",
  });
  assert.ok(dm.id);
  await user.create("collection_sets", {
    legacyId: "private_set",
    ownerId: authorId,
    title: "私人收藏",
    updatedAt: new Date().toISOString(),
    isPublic: false,
  });
  assert.equal(await claim(), null);
  const comment = await user.create("comments", {
    legacyId: "green_comment",
    authorId,
    postId: p.legacyId,
    targetType: "post",
    text: "涂装真棒",
  });
  assert.equal((await guest.tryGet("comments", comment.id)).status, 404);
  assert.equal(
    await once(call, { text: async (content) => (content === "涂装真棒" ? "none" : "manual") }),
    "clear",
  );
  assert.equal((await guest.get("comments", comment.id)).text, "涂装真棒");
  const pic = await user.create("posts", {
    legacyId: "green_pic",
    authorId,
    kind: "text",
    title: "展览图",
    status: "published",
    hasImages: true,
  });
  await user.update("posts", pic.id, form);
  assert.equal(
    await once(call, { text: async () => "none", image: async (b) => (b.equals(bytes) ? "none" : "manual") }),
    "clear",
  );
  assert.ok(await visible(pic));
  await user.update("users", authorId, { name: "机甲玩家" });
  assert.notEqual((await guest.get("users", authorId)).name, "机甲玩家");
  const profile = await claim();
  assert.equal(profile.text, "机甲玩家");
  await finish(profile);
  assert.equal((await guest.get("users", authorId)).name, "机甲玩家");
  const m = helper.month(Date.now());
  db.prepare(
    "INSERT INTO lemo_green_jobs(ticket,month,cents) SELECT 'fixture',?,2999-SUM(cents) FROM lemo_green_jobs",
  ).run(m);
  const mixed = await post();
  await user.update("posts", mixed.id, form);
  assert.equal(await claim(), null);
  assert.ok(!(await visible(mixed)));
  assert.equal(db.prepare("SELECT SUM(cents) total FROM lemo_green_jobs WHERE month=?").get(m).total, 2999);
  const last = await post();
  assert.equal(await once(call, { text: async () => "none" }), "clear");
  assert.ok(await visible(last));
  const blocked = await post();
  assert.equal(await claim(), null);
  assert.ok(!(await visible(blocked)));
  assert.equal(db.prepare("SELECT SUM(cents) total FROM lemo_green_jobs WHERE month=?").get(m).total, 3000);
  assert.equal(db.prepare("SELECT count(*) n FROM lemo_green_jobs WHERE state='budget'").get().n, 2);
});
