/** 本地真实 PB 验收。使用临时数据库和回环验证服务，不读取生产凭据。 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnTestPocketBase } from "./lib/test-pocketbase.mjs";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const dir = mkdtempSync(join(tmpdir(), "lemo-storage-check-"));
const binary = process.env.PB_BINARY || resolve("backend/pocketbase.exe");
const options = ["--dir", dir, "--migrationsDir", resolve("backend/pb_migrations"), "--hooksDir", resolve("backend/pb_hooks")];
const password = randomUUID();
const verifier = createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ verified: JSON.parse(body).token === "fixture" }));
});
let server;
let web;
async function freePort() {
  const socket = createServer();
  socket.listen(0, "127.0.0.1");
  await once(socket, "listening");
  const { port } = socket.address();
  await new Promise(resolve => socket.close(resolve));
  return port;
}
try {
  verifier.listen(0, "127.0.0.1");
  await once(verifier, "listening");
  const bootstrap = spawnSync(binary, ["superuser", "upsert", "admin@local.test", password, ...options], { windowsHide: true });
  assert.equal(bootstrap.status, 0, "临时库初始化失败");
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  server = spawnTestPocketBase(binary, "admin@local.test", ["--dev", "--http", `127.0.0.1:${port}`, ...options], {
    env: { ...process.env, TURNSTILE_SECRET: "fixture", LEMO_VERIFY_URL: `http://127.0.0.1:${verifier.address().port}/verify` },
    stdio: process.env.PB_CHECK_DEBUG ? "inherit" : "ignore",
  });
  for (let n = 0; n < 80; n++) {
    if (await fetch(base + "/api/health").then(r => r.ok).catch(() => false)) break;
    await wait(100);
  }
  async function api(path, { method, token, body, headers } = {}) {
    return fetch(base + "/api/collections/" + path, {
      method: method || (body ? "POST" : "GET"),
      headers: { "Content-Type": "application/json", Authorization: token || "", ...headers },
      body: body && JSON.stringify(body),
    });
  }
  async function data(response) {
    const r = await response;
    const body = await r.json();
    assert.ok(r.ok, r.url + " " + JSON.stringify(body));
    return body;
  }
  const login = async (collection, identity, pass = password) => (await data(api(collection + "/auth-with-password", { body: { identity, password: pass } }))).token;
  const admin = await login("_superusers", "admin@local.test");
  const account = { handle: "fixtureuser", name: "Fixture", password, passwordConfirm: password };
  assert.equal((await api("users/records", { body: account })).status, 400);
  const user = await data(api("users/records", { body: { ...account, turnstileToken: "fixture" } }));
  const token = await login("users", account.handle);
  const reserve = () => api("upload_reservations/records", { token, body: { ownerId: user.id, ext: "glb", bytes: 1024 } });
  let webBase, glbKey;
  if (process.argv.includes("--web")) {
    const webPort = await freePort();
    webBase = `http://127.0.0.1:${webPort}`;
    web = spawn(process.execPath, [resolve("node_modules/next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(webPort)], {
      windowsHide: true, stdio: "ignore", env: { ...process.env, LEMO_PB_SERVER_URL: base, LEMO_MOD_DELIVERY: "presigned",
        OSS_MODS_AK: "fixture", OSS_MODS_SK: password, OSS_MODS_BUCKET: "fixture", OSS_MODS_ENDPOINT: "example.invalid" },
    });
    for (let n = 0; n < 100; n++) {
      if (await fetch(webBase + "/login").then(r => r.ok).catch(() => false)) break;
      await wait(100);
    }
    const ticket = await data(fetch(webBase + "/api/mod-parts/upload-ticket", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify({ fileName: "model.glb", size: 1024 }),
    }));
    glbKey = ticket.key;
    assert.equal(ticket.fields.key, glbKey);
    assert.match(ticket.uploadUrl, /example\.invalid/);
  } else {
    const slot = await data(reserve());
    glbKey = `mod-parts/${user.id}/ticket-${slot.id}.glb`;
  }
  const part = await data(api("mod_parts/records", { token, body: { authorId: user.id, title: "Fixture", status: "draft", license: "online", glbKey } }));
  const credentials = join(dir, "worker-password");
  const setup = spawnSync(process.execPath, [resolve("backend/setup.mjs")], {
    windowsHide: true, env: { ...process.env, PB_URL: base, SUPERUSER_EMAIL: "admin@local.test", SUPERUSER_PASSWORD: password,
      WORKER_PASSWORD_FILE: credentials, SMTP_HOST: "", ADMIN_USER_EMAIL: "" },
  });
  assert.equal(setup.status, 0, "临时库 setup 引导工作身份");
  const worker = await login("processing_workers", "processor@lemo.local", readFileSync(credentials, "utf8"));
  const rows = async collection => (await data(api(collection + "/records", { token: worker }))).items;
  const job = (await rows("upload_jobs")).find(j => j.partId === part.id);
  assert.ok(job, "工作队列可读");
  const referenced = async () => (await data(fetch(base + "/api/lemo/worker/asset-reference?jobId=" + job.id,
    { headers: { Authorization: worker } }))).referenced;
  assert.equal(await referenced(), true);
  await data(api("upload_jobs/records/" + job.id, { token: worker, method: "PATCH", body: { status: "running" } }));
  const outputKey = glbKey.replace(/\.glb$/, ".processed.v1.glb");
  await data(api("upload_jobs/records/" + job.id, { token: worker, method: "PATCH", body: {
    status: "succeeded", outputKey, pieces: 2, originalBytes: 1024 } }));
  const kept = await data(api("mod_parts/records/" + part.id, { token, method: "PATCH", body: {
    processedKey: "", pieceCount: 0 } }));
  assert.equal(kept.processedKey, outputKey);
  assert.equal(kept.pieceCount, 2);
  if (webBase) {
    const url = webBase + "/api/mod-parts/play-url?partId=" + part.id;
    assert.equal((await fetch(url)).status, 404);
    const playback = await data(fetch(url, { headers: { Authorization: "Bearer " + token } }));
    assert.equal(playback.kind, "processed");
    assert.equal(new URL(playback.url).pathname, "/" + outputKey);
  }
  assert.equal((await api("processing_workers/records", { token: worker })).status, 403);
  const grants = await Promise.all(Array.from({ length: 23 }, reserve));
  assert.equal(grants.filter(r => r.ok).length, 19, "并发申请与已有作品合计最多 20 件");
  assert.equal((await api("mod_parts/records/" + part.id, { token, method: "DELETE" })).status, 204);
  assert.ok((await data(api("upload_jobs/records/" + job.id, { token: admin }))).partDeletedAt);
  assert.equal(await referenced(), false);
  console.log("注册验证、预留额度、作品绑定、加工身份及删除时间验收通过");
} finally {
  if (web && web.exitCode === null && web.kill()) await once(web, "exit");
  if (server && server.exitCode === null && server.kill()) await once(server, "exit");
  verifier.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
