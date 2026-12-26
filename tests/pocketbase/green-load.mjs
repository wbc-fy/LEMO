import { test } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import sharp from "sharp";
import { startPocketBase } from "./instance.mjs";
import { detector, once, reviewDelay } from "../../scripts/green-review.mjs";

// Manual loopback benchmark. No provider client, OSS connection or production database.
const users = 6,
  waves = 4;
const mock = async (ms) => {
  await sleep(ms);
  return {
    statusCode: 200,
    body: { code: 200, requestId: "mock", data: { riskLevel: "none", result: [{ label: "nonLabel" }] } },
  };
};
const ai = detector(
  {
    textModerationPlusWithOptions: () => mock(20),
    imageModerationWithOptions: () => mock(40),
    describeUploadTokenWithOptions: async () => ({
      statusCode: 200,
      body: {
        code: 200,
        data: {
          securityToken: "mock",
          fileNamePrefix: "tmp/",
          accessKeyId: "mock",
          accessKeySecret: "mock",
          bucketName: "mock",
          ossInternetEndPoint: "oss-cn-shanghai.aliyuncs.com",
        },
      },
    }),
  },
  () => ({ put: async () => {} }),
);
async function sample(t, mode, file, metrics) {
  const token = randomBytes(32).toString("hex");
  const { api, superuser, dataDir, baseUrl } = await startPocketBase(t, {
    LEMO_AI_REVIEW: mode,
    LEMO_GREEN_WORKER_TOKEN: token,
  });
  assert.match(baseUrl, /^http:\/\/127\.0\.0\.1:\d+$/);
  const call = async (body) => {
    const r = await fetch(baseUrl + "/api/lemo/internal/green", {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json", "X-Lemo-Green": token },
      body: JSON.stringify(body),
    });
    assert.equal(r.status, 200);
    return body.action === "image" ? Buffer.from(await r.arrayBuffer()) : (await r.json()).result;
  };
  const actors = [];
  for (let i = 0; i < users; i++) {
    const password = randomBytes(18).toString("hex"),
      handle = "bench_" + i;
    await superuser.create("users", { name: handle, handle, password, passwordConfirm: password });
    const u = await api.signIn("users", handle, password),
      ownerId = u.user.id;
    const item = await u.create("owned_models", {
      ownerId,
      legacyId: "om_" + i,
      modelName: "模型",
      status: "done",
      addedAt: new Date().toISOString(),
      cover: { gradient: ["#112233", "#223344"] },
    });
    const set = await u.create("collection_sets", {
      ownerId,
      legacyId: "set_" + i,
      title: "私人收藏",
      updatedAt: new Date().toISOString(),
      isPublic: false,
    });
    actors.push({ u, ownerId, item, set });
  }
  const on = mode === "relaxed";
  if (on)
    for (let i = 0; i <= users; i++) {
      if ((await once(call, ai)) === "idle") break;
      assert.ok(i < users);
    }
  const db = new DatabaseSync(join(dataDir, "data.db"), { readOnly: true });
  const jobs = () => db.prepare("SELECT record,state FROM lemo_green_jobs").all();
  const seed = new Set(jobs().map((row) => row.record));
  const uploads = new Map();
  const initial = seed.size;
  let stop = false,
    cleared = 0;
  async function worker() {
    const deadline = performance.now() + 45000;
    while (on && !stop && cleared < users * waves) {
      assert.ok(performance.now() < deadline, "queue stalled");
      const state = await once(call, ai);
      if (state !== "idle") {
        assert.equal(state, "clear");
        cleared++;
        for (const row of jobs()) {
          if (seed.has(row.record) || row.state !== "clear") continue;
          assert.ok(uploads.has(row.record), "unexpected review");
          metrics.wait.push(performance.now() - uploads.get(row.record));
          seed.add(row.record);
        }
      }
      await sleep(reviewDelay(state));
    }
  }
  async function publish({ u, ownerId }, key) {
    const start = performance.now();
    const p = await u.create("posts", {
      legacyId: "load_" + key,
      authorId: ownerId,
      kind: "text",
      title: "模型作品" + key,
      status: "published",
      covers: [{ gradient: ["#112233", "#334455"] }],
      hasImages: true,
    });
    const f = new FormData();
    f.append("photo", file, "a.jpg");
    f.append("photo", file, "b.jpg");
    const r = await u.request("PATCH", "/api/collections/posts/records/" + p.id + "?postCoverIndex=1", f);
    const end = performance.now();
    metrics.post.push(end - start);
    assert.equal(r.status, 200);
    assert.equal(r.body.photo.length, 2);
    assert.equal(r.body.covers[0].photo, r.body.photo[1]);
    uploads.set(p.id, end);
    if (on) assert.equal(r.body.status, "pending");
    assert.equal((await api.tryGet("posts", p.id)).status, r.body.status === "pending" ? 404 : 200);
  }
  async function privateActions({ u, ownerId, item, set }, key) {
    const f = new FormData();
    for (const [k, v] of Object.entries({ ownerId, model: item.id, published: "false", title: "私人相册" }))
      f.set(k, v);
    f.append("photo", file, "private.jpg");
    const start = performance.now();
    const album = await u.create("owned_albums", f);
    const mid = performance.now();
    metrics.album.push(mid - start);
    const title = "私人收藏" + key;
    await u.update("collection_sets", set.id, { title });
    assert.equal((await u.get("collection_sets", set.id)).title, title);
    metrics.set.push(performance.now() - mid);
    for (const [kind, id] of [
      ["owned_albums", album.id],
      ["collection_sets", set.id],
    ]) {
      assert.equal((await api.tryGet(kind, id)).status, 404);
    }
  }
  const runner = worker().catch((e) => {
    stop = true;
    return e;
  });
  try {
    for (let wave = 0; wave < waves; wave++) {
      if (wave) await sleep(800);
      await Promise.all(
        actors.flatMap((a, i) => [publish(a, wave + "_" + i), privateActions(a, wave + "_" + i)]),
      );
    }
    const error = await runner;
    if (error) throw error;
    assert.equal(jobs().length, initial + (on ? users * waves : 0));
    assert.equal(jobs().length, seed.size);
    if (on) for (const id of uploads.keys()) assert.equal((await api.get("posts", id)).status, "published");
  } finally {
    stop = true;
    await runner;
    db.close();
  }
}
test("public uploads alongside private albums and collections", async (t) => {
  const bytes = await sharp(randomBytes(512 * 512 * 3), { raw: { width: 512, height: 512, channels: 3 } })
    .jpeg({ quality: 80 })
    .toBuffer();
  const file = new Blob([bytes], { type: "image/jpeg" });
  const results = {
    off: { post: [], album: [], set: [], wait: [] },
    relaxed: { post: [], album: [], set: [], wait: [] },
  };
  for (const mode of ["off", "relaxed", "relaxed", "off"]) {
    await t.test(mode, (child) => sample(child, mode, file, results[mode]));
  }
  for (const [mode, metrics] of Object.entries(results))
    for (const [name, times] of Object.entries(metrics)) {
      if (!times.length && mode === "off" && name === "wait") continue;
      assert.equal(times.length, users * waves * 2);
      times.sort((a, b) => a - b);
      console.log(
        "BENCH",
        file.size,
        mode,
        name,
        times.length,
        ...[0.5, 0.95, 1].map((p) => Math.round(times[Math.ceil(p * times.length) - 1])),
      );
    }
});
