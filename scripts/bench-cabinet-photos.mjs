// 仅回环，真实照片客户端 + 路由 + 临时 PB。对象服务只作隔离传输测试，不代表阿里云。
import test from "node:test";
import { journal, partition, replay } from "./lib/photo-journal.mjs";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { randomUUID, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { rolldown } from "rolldown";
import ts from "typescript";
import sharp from "sharp";
import { chromium } from "playwright";
import { startPocketBase } from "../tests/pocketbase/instance.mjs";

test("展柜照片本机隔离压测", async (t) => {
  const secret = randomUUID();
  const purged = new Set();
  Object.assign(process.env, {
    PHOTO_INTERNAL_KEY: secret,
    PHOTO_PREFIX: "test-" + randomUUID(),
    PHOTO_BUCKET: "test",
    PHOTO_ENDPOINT: "oss-cn-beijing.example.invalid",
    PHOTO_AK: "fixture",
    PHOTO_SK: randomUUID(),
  });
  process.env.NEXT_PUBLIC_PHOTO_CDN = "https://photos.example.invalid/" + process.env.PHOTO_PREFIX;
  process.env.PHOTO_CDN_KEY = randomBytes(32).toString("hex");
  const bundle = await rolldown({
    input: "src/app/api/cabinet/photos/route.ts",
    platform: "node",
    resolve: { alias: { "@": resolve("src") } },
  });
  const { output } = await bundle.generate({ format: "esm" });
  await bundle.close();
  const { POST, GET } = await import(
    "data:text/javascript;base64," + Buffer.from(output[0].code).toString("base64")
  );
  const objects = new Map();
  let firstByte = Infinity;
  const native = global.fetch;
  const origin = "https://test.oss-cn-beijing.example.invalid/";
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://127.0.0.1");
      if (req.url === "/") return res.end("<!doctype html><title>本机压测</title>");
      if (req.method === "DELETE") {
        objects.delete(url.pathname.slice(1));
        return res.writeHead(204).end();
      }
      if (req.method === "GET") {
        if (url.pathname === "/api/cabinet/photos") {
          const answer = await GET(new Request(url));
          if (answer.status !== 307) return res.writeHead(answer.status).end();
          const signed = new URL(answer.headers.get("location"));
          assert.ok(signed.searchParams.has("auth_key"));
          return res.writeHead(307, { Location: signed.pathname, "Cache-Control": "no-store" }).end();
        }
        const data = objects.get(url.pathname.slice(1));
        if (!data) return res.writeHead(404).end();
        if (!req.headers.range) return res.writeHead(200, { "Content-Type": "image/jpeg" }).end(data);
        res.writeHead(206, {
          "Content-Type": "image/jpeg",
          "Content-Range": "bytes 0-" + Math.min(4095, data.length - 1) + "/" + data.length,
        });
        return res.end(data.subarray(0, 4096));
      }
      const request = new Request(url, {
        method: req.method,
        headers: req.headers,
        duplex: "half",
        body: req,
      });
      if (req.url === "/upload") {
        firstByte = Math.min(firstByte, Date.now());
        const form = await request.formData();
        assert.equal(form.get("x-oss-signature-version"), "OSS4-HMAC-SHA256");
        assert.match(form.get("x-oss-signature"), /^[a-f0-9]{64}$/);
        assert.equal(form.has("Signature"), false);
        const key = form.get("key");
        assert.ok(key.startsWith(process.env.PHOTO_PREFIX + "/"));
        if (objects.has(key)) return res.writeHead(409).end();
        objects.set(key, Buffer.from(await form.get("file").arrayBuffer()));
        return res.writeHead(204).end();
      }
      if (url.pathname === "/api/cabinet/photos/purge") {
        if (request.headers.get("x-photo-key") !== secret) return res.writeHead(403).end();
        purged.add((await request.json()).id);
        return res.writeHead(204).end();
      }
      const answer = await POST(request);
      res.writeHead(answer.status, { "Content-Type": "application/json" });
      res.end((await answer.text()).replaceAll(origin, local + "/upload"));
    } catch (e) {
      console.error(e.message);
      res.writeHead(500).end();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const local = "http://127.0.0.1:" + server.address().port;
  global.fetch = (input, init) =>
    native(
      typeof input === "string" && input.startsWith(origin)
        ? local + "/" + input.slice(origin.length)
        : input,
      init,
    );
  t.after(() => {
    global.fetch = native;
    server.closeAllConnections();
    server.close();
    objects.clear();
  });
  const { api, superuser, baseUrl } = await startPocketBase(t, {
    PHOTO_INTERNAL_KEY: secret,
    PHOTO_GC_URL: local + "/api/cabinet/photos",
  });
  process.env.LEMO_PB_SERVER_URL = baseUrl;
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  async function setup() {
    const page = await browser.newPage();
    await page.route("https://photos.example.invalid/**", route =>
      route.fulfill({ body: objects.get(new URL(route.request().url()).pathname.slice(1)), contentType: "image/jpeg" }));
    await page.goto(local);
    page.on("console", (m) => console.log(m.text()));
    await page.evaluate((prefix) => {
      window.prefix = prefix;
      window.process = { env: { NEXT_PUBLIC_PHOTO_CDN: "https://photos.example.invalid/" + prefix } };
    }, process.env.PHOTO_PREFIX);
    return page;
  }
  const source = await sharp(randomBytes(2560 * 1700 * 3), {
    raw: { width: 2560, height: 1700, channels: 3 },
  })
    .blur(1.15)
    .jpeg({ quality: 95 })
    .toBuffer();
  const code = ts.transpileModule(
    readFileSync("src/lib/cabinetPhotos.ts", "utf8").replace(
      'import { pb } from "./pocketbase";',
      "const pb=()=>({authStore:{token}});",
    ),
    { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } },
  ).outputText;
  async function preparePage() {
    const page = await setup();
    await page.evaluate(
      async ({ code, b64 }) => {
        window.sources = Array.from(
          { length: 9 },
          (_, i) =>
            new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], i + ".jpg", {
              type: "image/jpeg",
            }),
        );
        window.client = new Function("token", "exports", "fetch", code + ";return exports");
      },
      { code, b64: source.toString("base64") },
    );
    return page;
  }
  const collection = "owned_models";
  const shard = process.argv.indexOf("--shard");
  const [run, time, size, parts, number] = process.argv.slice(shard + 1);
  for (const total of shard >= 0 ? [Number(size)] : process.argv.includes("--load") ? [1, 100] : [1]) {
    const nodes = shard >= 0 ? Number(parts) : 1;
    const node = shard >= 0 ? Number(number) : 0;
    const { offset, count } = partition(total, nodes, node);
    const users = [];
    for (let i = 0; i < count; i++) {
      const handle = "bench" + total + "x" + (offset + i);
      const password = randomUUID();
      const u = await superuser.create("users", {
        handle,
        name: handle,
        email: handle + "@example.invalid",
        password,
        passwordConfirm: password,
        verified: true,
      });
      const user = await api.signIn("users", handle, password);
      const row = await user.create(collection, {
        ownerId: u.id,
        legacyId: randomUUID(),
        modelName: "压测",
        status: "display",
      });
      assert.notEqual((await user.tryUpdate(collection, row.id, { cloudPhotos: "fake" })).status, 200);
      users.push({ token: user.token, id: row.id, index: i });
    }
    const pages = await Promise.all(Array.from({ length: Math.ceil(count / 10) }, preparePage));
    console.log("起跑", count, "原图字节", source.length);
    firstByte = Infinity;
    const start = shard >= 0 ? Number(time) : Date.now() + 1200;
    const log = journal(".shots/photo-runs", {
      mode: "offline", run: shard >= 0 ? run : randomUUID(), epoch: start, total, nodes, node,
    });
    console.log("实时记录", log.file);
    t.after(() => log.close());
    await Promise.all(pages.map(page => page.exposeFunction("recordPhoto", log.record)));
    assert.ok(start > Date.now(), "已错过统一起跑时刻");
    const groups = await Promise.all(
      pages.map((page, i) =>
        page.evaluate(
          async ({ users, start }) => {
            const elapsed = () => Date.now() - start;
            let first = Infinity;
            const runs = users.map(({ token, id, index }) => {
              const writes = [];
              const record = (stage, ms, slot = -1) => {
                const write = window.recordPhoto(index, stage, ms, slot);
                write.catch(() => {});
                writes.push(write);
              };
              let started = false, done;
              const complete = new Promise(resolve => { done = resolve; });
              const track = async (url, opts) => {
                if (url.endsWith("/upload") && !started) {
                  started = true;
                  const at = elapsed();
                  first = Math.min(first, at);
                  record("first", at);
                }
                const res = await fetch(url, opts);
                if (url.startsWith("/api/") && JSON.parse(opts.body).action === "hd") {
                  const at = elapsed();
                  record(res.ok ? "hd" : "failed", at);
                  done(res.ok ? at : -1);
                }
                return res;
              };
              return { id, client: window.client(token, {}, track), record, writes, complete };
            });
            await new Promise((r) => setTimeout(r, start - Date.now()));
            const out = await Promise.all(
              runs.map(async ({ id, client, record, writes, complete }) => {
                record("start", elapsed());
                const add = await client.prepareDirect(
                  window.sources,
                  new AbortController().signal,
                  () => {},
                );
                const encoded = elapsed();
                record("encoded", encoded);
                const row = await client.commitDirect("owned_models", id, { add, keep: [], remove: [] });
                const saved = elapsed();
                record("saved", saved);
                const ids = row.cloudPhotos.split(",");
                if (ids.length !== 9) throw Error("照片数量错误");
                await Promise.all(
                  ids.map(async (key, slot) => {
                    const image = new Image();
                    const display = new URL(client.currentDisplayUrl("/api/cabinet/photos?id=" + key + "&edge=1440"));
                    if (display.hostname !== "photos.example.invalid" || !display.searchParams.has("auth_key"))
                      throw Error("缺少展示图签名");
                    image.src = display.href;
                    await image.decode();
                    if (image.naturalWidth !== 1440) throw Error("展示图尺寸错误");
                    record("decoded", elapsed(), slot);
                  }),
                );
                const available = elapsed();
                const hd = await Promise.race([complete, new Promise((r) => setTimeout(() => r(-1), 180000))]);
                await Promise.all(writes);
                return { encoded, saved, available, hd };
              }),
            );
            return { first, out };
          },
          { users: users.slice(i * 10, i * 10 + 10), start },
        ),
      ),
    );
    log.close();
    assert.equal(replay([log.file]).timing.available.count, count);
    const timings = { first: Math.min(...groups.map((g) => g.first)), out: groups.flatMap((g) => g.out) };
    await Promise.all(pages.map((page) => page.close()));
    const check = async (user, body) =>
      native(local + "/api/cabinet/photos", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: user.token },
        body: JSON.stringify(body),
      });
    assert.ok(timings.out.every((v) => v.hd > 0));
    const firstRow = await superuser.get(collection, users[0].id);
    const items = firstRow.cloudPhotos.split(",").map((v) => v.slice(0, 28));
    const confirm = { collection, action: "confirm", items, recordId: firstRow.id };
    const signed = await (await check(users[0], confirm)).json();
    assert.equal(signed.displays.length, 9);
    for (const [i, display] of signed.displays.entries()) {
      assert.equal(new URL(display).pathname, "/" + process.env.PHOTO_PREFIX + "/" + items[i] + "/1440.jpg");
      assert.ok(new URL(display).searchParams.has("auth_key"));
    }
    assert.equal((await check(users[0], { ...confirm, items: [...items, items[0]] })).status, 400);
    if (count > 1) assert.equal((await check(users[1], confirm)).status, 403);
    for (const { id } of users) {
      const row = await superuser.get(collection, id);
      assert.equal(row.cloudPhotos.split(",").filter((v) => v.endsWith("+")).length, 9);
    }
    console.log(
      "字节",
      [...new Set(Array.from(objects.values()).map((b) => b.length))].sort((a, b) => a - b),
    );
    console.log(
      "首个上传到达对象端",
      firstByte - start,
      "至全批确认",
      Math.max(...timings.out.map((v) => v.saved)) - (firstByte - start),
    );
    for (const k of ["encoded", "saved", "available", "hd"]) {
      const values = timings.out.map((x) => x[k]).sort((a, b) => a - b);
      console.log(
        k,
        "成功",
        values.filter((n) => n > 0).length,
        "p50/p95/p99/max",
        ...[0.5, 0.95, 0.99, 1].map((p) => values[Math.ceil(count * p) - 1]),
      );
    }
    console.log(
      "首传",
      timings.first,
      "首传至全批确认",
      Math.max(...timings.out.map((v) => v.saved)) - timings.first,
    );
    const read = () => GET(new Request(local + "/api/cabinet/photos?id=" + items[0] + "&edge=2560"));
    const full = await read();
    assert.equal(full.status, 307);
    assert.ok(full.headers.get("location").includes("/2560.jpg?auth_key="));
    const sample = process.env.PHOTO_PREFIX + "/" + items[0] + "/1440.jpg";
    const jpeg = objects.get(sample);
    objects.set(sample, Buffer.alloc(jpeg.length));
    assert.equal((await check(users[0], confirm)).status, 422);
    objects.set(sample, jpeg);
    assert.equal(
      (
        await native(baseUrl + "/api/lemo/cabinet/photos", {
          method: "POST",
          headers: { Authorization: users[0].token, "Content-Type": "application/json" },
          body: JSON.stringify(confirm),
        })
      ).status,
      403,
    );
    const keep = items.slice(1).map((v) => "oss:" + v);
    const remove = ["oss:" + items[0]];
    const deletion = { ...confirm, items: [], keep, remove };
    assert.equal((await check(users[0], deletion)).status, 200);
    assert.equal((await check(users[0], deletion)).status, 200);
    assert.equal((await superuser.get(collection, firstRow.id)).cloudPhotos.split(",").length, 8);
    assert.equal((await read()).status, 404);
    assert.equal((await superuser.request("POST", "/api/crons/cabinet_photo_gc")).status, 204);
    for (let retry = 0; retry < 50 && !purged.has(items[0]); retry++) {
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.ok(purged.has(items[0]), "未提交删除后的缓存刷新");
    assert.equal(objects.size, count * 27 - 3);
    if (count === 1) {
      const reserve = { action: "reserve", items: Array(9).fill([180000, 700000, 2200000]) };
      for (let n = 0; n < 8; n++) assert.equal((await check(users[0], reserve)).status, 200);
      assert.equal((await check(users[0], reserve)).status, 429);
    }
    objects.clear();
  }
});
