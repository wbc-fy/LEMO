import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import sharp from "sharp";
import Green from "@alicloud/green20220302";
import core from "@alicloud/openapi-core";
import { detector, verdict, once, run, reviewDelay, failureKind } from "../../scripts/green-review.mjs";

test("机审故障只记录分类和环节，失败不重复调用", async () => {
  assert.equal(failureKind({cause:{code:"ECONNREFUSED"}}), "offline");
  assert.equal(failureKind({name:"TimeoutError"}), "timeout");
  const stages = [], calls = [];
  const result = await once(async body=>{
    calls.push(body.action);
    if(body.action === "claim") return {text:"测试文本",images:0,expires:Date.now()+60000};
    assert.equal(body.error,true);
    return {state:"error"};
  }, {text:async()=>{throw Error("不应记录的私密正文");}}, (...args)=>stages.push(args));
  assert.equal(result,"error");
  assert.deepEqual(calls,["claim","finish"]);
  assert.deepEqual(stages,[["text","unknown"]]);
});
import { startPocketBase } from "./instance.mjs";
import helper from "../../backend/pb_hooks/_green.js";

const png = () =>
  sharp({ create: { width: 32, height: 32, channels: 3, background: "red" } })
    .png()
    .toBuffer();
test("默认关闭、北京时间换月与阿里云 SDK 模拟传输", async () => {
  assert.equal(await run({}), "off");
  assert.equal(reviewDelay("idle"), 2000);
  assert.equal(reviewDelay("clear"), 200);
  assert.equal(reviewDelay("error"), 60000);
  assert.equal(helper.price(1, 0), 20);
  assert.equal(helper.price(0, 1), 45);
  assert.equal(helper.price(1, 9), 425);
  assert.equal(helper.price(12500, 0), 250000);
  assert.equal(helper.price(0, 5555), 249975);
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
    assert.equal(req.body.Service, text ? "ugc_moderation_byllm_pro" : "postImageCheckByVL");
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
  const usage = async () => {
    const response = await admin.request("POST", "/api/lemo/patrol", {});
    assert.equal(response.status, 200);
    return response.body.ai;
  };
  const initial = await usage();
  assert.equal(initial.mode, "relaxed");
  assert.equal(initial.budget, 300000);
  assert.equal(initial.reserve, 50000);
  assert.equal(initial.cap, 250000);
  assert.equal(initial.remaining, initial.cap);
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
  assert.equal((await usage()).texts, 1);
  assert.equal((await usage()).reserved, 20);
  await assert.rejects(finish(first));
  const racing = await post(), pendingJob = await claim();
  assert.equal((await config("away", 0)).status, 200);
  await assert.rejects(finish(pendingJob));
  const held = await post();
  assert.equal(await claim(), null);
  assert.equal((await config("normal", 1)).status, 200);
  assert.equal(await claim(), null);
  assert.ok(!(await visible(held)) && !(await visible(racing)));
  const minute = (Math.floor(Date.now()/60000)+480)%1440;
  assert.equal((await admin.request("POST","/api/lemo/patrol",{
    action:"configure",revision:2,note:"模拟当前处于夜审时段",
    settings:{mode:"normal",night:true,start:(minute+1430)%1440,end:(minute+10)%1440,media:false}
  })).body.mode,"night");
  const nightPost=await post();
  assert.equal(await claim(),null);
  assert.equal((await config("normal",3)).status,200);
  assert.equal(await claim(),null);
  assert.ok(!(await visible(nightPost)));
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
  assert.equal((await config("stop", 4)).status, 200);
  await assert.rejects(finish(latest));
  assert.ok(!(await visible(edited)));
  assert.equal((await config("normal", 5)).status, 200);
  const model = await user.create("owned_models", {
    ownerId: authorId,
    legacyId: "test_item",
    modelName: "作品",
    note: "私人记录",
    status: "done",
    addedAt: new Date().toISOString(),
    cover: { gradient: ["#112233", "#223344"] },
  });
  assert.equal(await claim(), null);
  await user.update("owned_models", model.id, { isPublic: true });
  const withdrawn = await claim();
  assert.ok(withdrawn);
  await user.update("owned_models", model.id, { isPublic: false });
  await assert.rejects(finish(withdrawn));
  assert.equal(await claim(), null);
  await user.update("owned_models", model.id, { isPublic: true });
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
    covers: [{ gradient: ["#112233", "#334455"] }],
    status: "published",
    hasImages: true,
  });
  assert.equal(await claim(), null);
  const uploadPath = "/api/collections/posts/records/" + photo.id + "?postCoverIndex=";
  assert.equal((await user.request("PATCH", uploadPath + "8", form)).status, 400);
  assert.equal(await claim(), null);
  const uploaded = await user.request("PATCH", uploadPath + "0", form);
  assert.equal(uploaded.status, 200);
  assert.equal(uploaded.body.covers[0].photo, uploaded.body.photo[0]);
  assert.equal(uploaded.body.status, "pending");
  assert.equal((await user.get("posts", photo.id)).photo[0], uploaded.body.photo[0]);
  const withPhoto = await claim();
  assert.equal(withPhoto.images, 1);
  const afterPhoto = await usage();
  assert.equal(afterPhoto.reserved, 8 * 20 + 65);
  assert.equal(afterPhoto.images, 0);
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
  assert.equal((await usage()).images, 1);
  await user.update("users", authorId, { name: "机甲玩家" });
  assert.notEqual((await guest.get("users", authorId)).name, "机甲玩家");
  const profile = await claim();
  assert.equal(profile.text, "机甲玩家");
  await finish(profile);
  assert.equal((await guest.get("users", authorId)).name, "机甲玩家");
  const early = await post();
  await user.update("posts", early.id, form);
  const before = await usage();
  assert.equal(await once(call, { text: async () => "manual" }), "risk");
  const after = await usage();
  assert.equal(after.images, before.images);
  assert.equal(after.texts, before.texts + 1);
  assert.equal(after.reserved, before.reserved + 65);
  assert.ok(!(await visible(early)));

  // 新用户先保存资料、效果图和关联，明确提交后才允许机审。店铺和关联仍单独审核。
  const shop = await user.create("shops", {
    ownerId: authorId, platform: "other", url: "https://example.invalid/shop", label: "未核对店铺",
  });
  const partDraft = async (extra = {}) => {
    const part = await user.create("mod_parts", {
      authorId, status: "draft", license: "online", title: "图文作品", intro: "制作过程",
      fitText: "适配示例", shopIds: [shop.id], ...extra,
    });
    const photos = new FormData();
    photos.append("effectPhotos", new Blob([bytes], { type: "image/png" }), "front.png");
    photos.append("effectPhotos", new Blob([bytes], { type: "image/png" }), "back.png");
    return user.update("mod_parts", part.id, photos);
  };
  const publish = (part) => user.update("mod_parts", part.id, { status: "published", rev: part.rev });
  const draft = await partDraft();
  const link = await user.create("mod_part_kits", { partId: draft.id, kitId: "testkit" });
  assert.equal(await claim(), null);
  const submitted = await publish(draft);
  assert.equal(submitted.status, "pending");
  assert.equal(submitted.aiTicket, undefined);
  const pendingParts = () => admin.list("mod_parts", "status='pending'");
  assert.ok((await pendingParts()).some((r) => r.id === draft.id));
  assert.equal((await guest.tryGet("mod_parts", draft.id)).status, 404);
  const partBefore = await usage();
  const partJob = await claim();
  assert.equal(partJob.text, "图文作品\n制作过程\n适配示例");
  assert.equal(partJob.images, 2);
  assert.equal(await claim(), null);
  for (const index of [0, 1])
    assert.deepEqual(await call({ action: "image", ticket: partJob.ticket, nonce: partJob.nonce, index }), bytes);
  assert.equal((await finish(partJob, ["none", "none", "none"])).state, "clear");
  assert.equal((await usage()).reserved - partBefore.reserved, 110);
  assert.equal((await guest.get("mod_parts", draft.id)).status, "published");
  assert.ok(!(await pendingParts()).some((r) => r.id === draft.id));
  assert.equal((await guest.tryGet("shops", shop.id)).status, 404);
  assert.equal((await guest.tryGet("mod_part_kits", link.id)).status, 404);
  const expanded = await guest.request("GET", "/api/collections/mod_parts/records/" + draft.id + "?expand=shopIds");
  assert.equal(expanded.status, 200);
  assert.ok(!JSON.stringify(expanded.body).includes(shop.url));
  await assert.rejects(finish(partJob, ["none", "none", "none"]));

  // 模拟旧票残留。管理员暂停展示后只能由人工复核。
  db.prepare("UPDATE mod_parts SET aiTicket='stale' WHERE id=?").run(draft.id);
  const audit = (body) => admin.request("POST", "/api/lemo/patrol", {
    kind: "mod_parts", accountId: admin.user.id, ...body,
  });
  const inventory = await audit({ action: "inventory", filter: "all" });
  const itemVersion = inventory.body.items.find((row) => row.id === draft.id);
  assert.ok(itemVersion);
  assert.equal((await audit({
    action: "attest", id: draft.id, pause: true, confirmed: true, decision: "hold", note: "暂停展示复核",
    password, version: itemVersion.version, revision: itemVersion.revision,
  })).status, 200);
  assert.equal((await admin.get("mod_parts", draft.id)).status, "pending");
  assert.equal(await claim(), null);
  const word = await superuser.create("sensitive_words", { word: "适配禁词", category: "other" });
  const filtered = await partDraft({ fitText: "适配禁词" });
  assert.equal((await user.tryUpdate("mod_parts", filtered.id, { status: "published" })).status, 400);
  assert.equal(await claim(), null);
  await superuser.remove("sensitive_words", word.id);

  const uncertainPart = await publish(await partDraft());
  assert.equal((await finish(await claim(), ["none", "none"])).state, "risk");
  assert.ok((await pendingParts()).some((r) => r.id === uncertainPart.id));
  const manualDecision = (part) => admin.request("POST", "/api/lemo/patrol", {
    action: "approve", kind: "mod_parts", id: part.id, updated: part.updated, checked: true, note: "人工核验",
  });
  assert.equal((await manualDecision(uncertainPart)).status, 200);
  assert.equal((await guest.get("mod_parts", uncertainPart.id)).status, "published");
  const changed = await publish(await partDraft());
  const stalePart = await claim();
  const revised = await user.update("mod_parts", changed.id, { intro: "待审改稿", aiTicket: stalePart.ticket });
  await assert.rejects(finish(stalePart, ["none", "none", "none"]));
  assert.equal((await manualDecision(changed)).status, 409);
  assert.equal(await claim(), null);
  assert.equal(revised.status, "pending");
  assert.equal((await guest.tryGet("mod_parts", changed.id)).status, 404);
  const manual = await publish(await partDraft({ buyUrl: "https://example.invalid/item" }));
  const modelDraft = await superuser.create("mod_parts", {
    authorId, status: "draft", title: "附模型", license: "online", glbKey: "mod-parts/" + authorId + "/sample.glb",
  });
  const modelPart = await publish(modelDraft);
  assert.equal((await manualDecision(modelPart)).status, 400);
  assert.equal((await config("away", 6)).status, 200);
  const awayPart = await publish(await partDraft());
  assert.equal((await config("normal", 7)).status, 200);
  assert.equal(await claim(), null);
  const heldParts = await pendingParts();
  for (const part of [manual, modelPart, awayPart])
    assert.ok(heldParts.some((r) => r.id === part.id));

  // 原有分账本全额结转，其他月份不占本月额度。
  const m = helper.month(Date.now());
  db.prepare("INSERT INTO lemo_green_jobs(ticket,month,cents) VALUES('legacy',?,1),('old','2020-01',3000)").run(m);
  assert.equal((await usage()).legacy, 100);
  const left = (await usage()).remaining;
  db.prepare("INSERT INTO lemo_green_jobs(ticket,month,cents) VALUES('fixture',?,1)").run(m);
  db.prepare("INSERT INTO lemo_green_usage(ticket,reserved,texts,images) VALUES('fixture',?,1,0)").run(left - 20);
  assert.equal((await usage()).remaining, 20);
  const mixed = await post();
  await user.update("posts", mixed.id, form);
  assert.equal(await claim(), null);
  assert.ok(!(await visible(mixed)));
  assert.equal((await usage()).remaining, 20);
  const last = await post();
  const blocked = await post();
  const race = (await Promise.all([claim(), claim()])).filter(Boolean);
  assert.equal(race.length, 1);
  assert.equal((await finish(race[0])).state, "clear");
  assert.notEqual(await visible(last), await visible(blocked));
  assert.equal(await claim(), null);
  const end = await usage();
  assert.equal(end.reserved, 250000);
  assert.equal(end.remaining, 0);
  assert.equal(end.budget - end.reserved, 50000);
  assert.equal(db.prepare("SELECT count(*) n FROM lemo_green_jobs WHERE state='budget'").get().n, 2);
});
