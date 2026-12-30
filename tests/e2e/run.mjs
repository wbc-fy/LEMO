/**
 * 浏览器 E2E 编排器（P2 最后一项；复审后隔离加固）。
 *
 * 顺序（每一步失败都带日志/退出码，不静默）：
 *   0) 依赖体检：Node / Next / Playwright CLI / Chromium / PocketBase 二进制 / 端口
 *   1) 从宿主环境**清洗**出 E2E 专用 env（只连回环、每轮随机内部密钥、关闭付费与外部通道）
 *   2) 起临时 PocketBase（全量迁移 + 超管 bootstrap）并灌确定性夹具
 *   3) 用本次 PB 地址做生产构建，写入**隔离目录 .e2e-next**；构建前后比对普通 .next 的 BUILD_ID
 *   4) next start 读同一隔离目录，等 /login 200
 *   5) 跑 Playwright（真实 Chromium，1 worker / 0 retry / 无固定 sleep）
 *   6) 收尾：停 Next/PB、删临时库；服务器日志留在 e2e-artifacts/
 *
 * 没有 E2E_NO_BUILD 之类的复用模式：每次都必须用当轮 PB 地址重新构建，
 * 从根上排除"复用内联了旧/真实数据库地址的构建"。
 *
 * 用法：
 *   npm run test:e2e                 # 全量（构建 + 全部规格）
 *   npm run test:e2e -- --grep 搜索   # 只跑匹配规格（仍会完整构建）
 */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createWriteStream, existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import {
  artifactsDir, e2eDir, host, pbUrl, repoRoot, resultsDir, setPbPort, webPort, webUrl,
} from "./support/config.mjs";
import { assertE2EIsolation, sanitizeE2EEnv } from "./support/env.mjs";
import { assertPortFree, getFreePort, resolvePocketBaseBinary, startPocketBase } from "./support/pocketbase.mjs";
import { seed, seedPart } from "./support/seed.mjs";

const runId = process.env.E2E_RUN_ID || Date.now().toString(36);
const extraArgs = process.argv.slice(2);
const webBuild = join(repoRoot, "apps", "build.mjs");
const nextBin = join(repoRoot, "node_modules", "next", "dist", "bin", "next");
const playwrightCli = join(repoRoot, "node_modules", "@playwright", "test", "cli.js");
const statePath = join(artifactsDir, "state.json");
const distDirName = ".e2e-next";
const distDir = join(repoRoot, distDirName);
const normalBuildId = join(repoRoot, ".next", "BUILD_ID");

/** 每轮随机内部密钥：不继承宿主（避免把真实 LEMO_INTERNAL_SECRET 带进 E2E）。 */
const internalSecret = randomBytes(24).toString("hex");
/** 动态 PB 端口在 main() 里选中后写入；sanitize 必须等端口确定。 */
let env;

function tail(text, lines = 40) {
  return String(text).trim().split(/\r?\n/).slice(-lines).join("\n");
}

function readBuildId(file) {
  try {
    return existsSync(file) ? readFileSync(file, "utf8").trim() : "";
  } catch {
    return "";
  }
}

async function preflightDependencies() {
  const major = Number(process.version.replace(/^v/, "").split(".")[0]);
  assert.ok(major >= 22, `需要 Node >= 22（当前 ${process.version}）`);
  assert.ok(existsSync(nextBin), `缺少 next：${nextBin}`);
  assert.ok(existsSync(playwrightCli), `缺少 Playwright：${playwrightCli}（先 npm ci）`);

  const { chromium } = await import("playwright");
  const executable = chromium.executablePath();
  assert.ok(
    executable && existsSync(executable),
    `Chromium 未安装（${executable}）：先运行 node node_modules/playwright/cli.js install chromium`,
  );

  const pbBinary = resolvePocketBaseBinary();
  assert.ok(
    existsSync(pbBinary),
    `缺少 PocketBase 可执行文件：${pbBinary}（本地放入 backend/ 或用 PB_BINARY 指定）`,
  );
  return { pbBinary, chromium: executable };
}

async function runLogged(label, command, args, { logName, environment = env }) {
  const log = createWriteStream(join(artifactsDir, logName), { flags: "a" });
  const result = spawnSync(command, args, { windowsHide: true, cwd: repoRoot, env: environment, encoding: "utf8", timeout: 15 * 60_000 });
  log.write(`$ ${label}\n${result.stdout || ""}${result.stderr || ""}\n`);
  await new Promise((done) => log.end(done));
  if (result.error) throw result.error;
  return { status: result.status, output: `${result.stdout || ""}${result.stderr || ""}` };
}

async function waitForWeb(base = webUrl, deadlineMs = 90_000) {
  const deadline = Date.now() + deadlineMs;
  let last = "";
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${base}/login`, { cache: "no-store" });
      if (res.status === 200) return;
      last = `HTTP ${res.status}`;
    } catch (error) {
      last = String(error);
    }
    await delay(150);
  }
  throw new Error(`Next 未就绪（${base}/login）：${last}`);
}

async function main() {
  if (extraArgs.some(arg => /^(?:--(?:headed|debug|ui(?:-host|-port)?|config|reporter)(?:=|$)|-c)/.test(arg)))
    throw Error("自动化测试仅允许后台运行，禁止开启界面或覆盖浏览器配置");
  const deps = await preflightDependencies();
  // 每轮挑一个空闲 PB 端口（避免固定 18090 与宿主服务/并行任务冲突）
  setPbPort(await getFreePort());
  env = sanitizeE2EEnv(process.env, {
    pbUrl: pbUrl(), webUrl, internalSecret, distDir: distDirName,
  });
  assertE2EIsolation(env);

  await rm(artifactsDir, { recursive: true, force: true });
  await rm(resultsDir, { recursive: true, force: true });
  await mkdir(artifactsDir, { recursive: true });

  await assertPortFree(webPort, "Next");
  console.log(`[e2e] run=${runId} web=${webUrl} pb=${pbUrl()} dist=${distDirName}`);
  console.log(`[e2e] chromium=${deps.chromium}`);
  console.log(`[e2e] pocketbase=${deps.pbBinary}`);

  let community;
  let communityDir;
  let gateway;
  let internationalPort;
  let internationalNext;
  let internationalExited;
  const editions = process.env.E2E_EDITIONS === "1";
  const shared = process.env.E2E_SHARED_ACCOUNT === "1";
  if (shared && !editions) throw Error("共享账号联验必须启用双站隔离");
  let site;
  const siteCleanup = [];
  delete env.E2E_SITE_PB;
  delete env.E2E_COMMUNITY_URL;
  let pocketbase;
  let next;
  let nextExited;
  try {
    let pbEnv = env;
    if (editions) {
      const secret = randomBytes(32).toString("hex");
      // localhost 和 127.0.0.1 是不同站点，能真实检查 Cookie、授权跳转和本地存储隔离。
      let port;
      do { port = await getFreePort(); } while (port === webPort || port === Number(new URL(pbUrl()).port));
      const origin = "http://localhost:" + port;
      if (shared) {
        internationalPort = port;
      } else {
        const { createCommunityServer } = await import("../../services/backend-global/index.mjs");
        const { serveInternational } = await import("./support/international.mjs");
        const { testAuthority } = await import("./support/publication-flow.mjs");
        communityDir = await mkdtemp(join(tmpdir(),"lemo-editions-"));
        community = createCommunityServer({ database: join(communityDir,"community.sqlite"), origin: webUrl,
          publicationAuthority: testAuthority, publicationDiscussion: true,
          communityOrigin: origin, issuer: pbUrl(), secret });
        await new Promise((resolve, reject) => {
          community.once("error", reject);
          community.listen(0, host, resolve);
        });
        do { internationalPort = await getFreePort(); } while ([port, webPort, Number(new URL(pbUrl()).port)].includes(internationalPort));
        gateway = await serveInternational(port, internationalPort, community.address().port, webUrl);
      }
      Object.assign(env, { NEXT_PUBLIC_LEMO_EDITION: "cn", NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN: origin, E2E_COMMUNITY_URL: origin });
      pbEnv = { ...env, LEMO_EDITION: "cn", LEMO_COMMUNITY_ORIGIN: origin, LEMO_BRIDGE_SECRET: secret,
        LEMO_COMMUNITY_VERSION: "test", LEMO_COMMUNITY_REGION: "测试区", LEMO_COMMUNITY_RECIPIENT: "临时社区",
        LEMO_COMMUNITY_CONTACT: "test@example.invalid", LEMO_COMMUNITY_RIGHTS: "测试帮助中心" };
    }
    if (shared) {
      pbEnv.LEMO_SHARED_ACCOUNT = "1";
      env.NEXT_PUBLIC_LEMO_SHARED_ACCOUNT = "1";
    }
    pocketbase = await startPocketBase({ env: pbEnv });
    if (shared) {
      const { startPocketBase: startSite } = await import("../pocketbase/instance.mjs");
      site = await startSite({ after(cleanup) { siteCleanup.push(cleanup); }, diagnostic() { /* 不回显临时账号日志 */ } }, {
        LEMO_EDITION: "legacy", LEMO_SHARED_ACCOUNT: "1", LEMO_PB_ORIGIN: pocketbase.baseUrl,
        LEMO_COMMUNITY_ORIGIN: env.E2E_COMMUNITY_URL, LEMO_BRIDGE_SECRET: pbEnv.LEMO_BRIDGE_SECRET,
        LEMO_SECURITY_STRICT: "1", LEMO_AI_REVIEW: "relaxed", LEMO_GREEN_WORKER_TOKEN: randomBytes(32).toString("hex"),
      }, { baseEnv: env });
    }
    if (site) {
      const password = randomBytes(24).toString("hex");
      const author = await site.superuser.create("users", {
        handle: "forumseed", name: "论坛样本", password, passwordConfirm: password, verified: true,
      });
      await seedPart(site.superuser, "site_part_sample", author, {title:"仅本站联验改件"});
      await site.superuser.create("kits", {id:"sitefixture0001",name:"仅本站联验型号", brand:"联验厂",siteCatalog:true});
      await site.superuser.create("kits", {name:"联验配套机体", brand:"联验厂",siteCatalog:true});
      await site.superuser.create("kits", {name:"联验隐藏机体", brand:"联验厂"});
      await site.superuser.create("posts", {
        legacyId: "forum_sample", authorId: author.id, authorName: author.name, authorHandle: author.handle,
        title: "回环论坛模型讨论", board: "模型讨论", kind: "text", status: "published",
        excerpt: "合成样本讨论模型的分色方案", time: new Date().toISOString(),
      });
      await site.superuser.create("comments", {
        legacyId: "sample_comment", authorId: author.id, postId: "forum_sample", targetType: "post",
        text: "期待看到更多配色", time: new Date().toISOString(),
      });
    }
    const seeded = await seed(pocketbase.baseUrl, {
      superuser: pocketbase.superuser,
      toolsOnly: Boolean(site),
      runId,
      statePath,
    });
    // 仅在编排器创建的临时库里植入一个虚构账号的粗粒度显示结果。
    const regionDb = new DatabaseSync(join(pocketbase.root, "pb_data", "data.db"));
    try {
      if (editions) {
        for (const account of [seeded.state.accounts.alice, seeded.state.accounts.tagReviewer]) {
          regionDb.prepare("UPDATE users SET youthBand='adult',smsReceipt=? WHERE id=?").run("v1." + "a".repeat(72), account.id);
        }
      }
      const id = seeded.state.accounts.raceOld.id;
      regionDb.prepare("UPDATE users SET youthBand='adult' WHERE id=?").run(id);
      regionDb.prepare("INSERT INTO lemo_profile_regions(owner,code,at) VALUES(?,?,?)").run(id, "CN-BJ", Date.now());
    } finally {
      regionDb.close();
    }
    console.log(`[e2e] 夹具就绪：${JSON.stringify(seeded.created)}`);

    // 每次都重建隔离目录：不允许复用上一轮（可能内联旧地址）的产物
    await rm(distDir, { recursive: true, force: true });
    const normalBefore = readBuildId(normalBuildId);
    console.log("[e2e] next build（隔离目录）…");
    const built = await runLogged("next build", process.execPath, editions ? [webBuild, "web-cn"] : [nextBin, "build"], { logName: "build.log" });
    assert.equal(built.status, 0, `next build 失败（见 e2e-artifacts/build.log）\n${tail(built.output)}`);
    assert.ok(existsSync(join(distDir, "BUILD_ID")), "隔离构建缺少 BUILD_ID");
    assert.equal(
      readBuildId(normalBuildId),
      normalBefore,
      "E2E 构建污染了普通 .next（BUILD_ID 变化）——构建目录隔离失效",
    );

    if (editions) {
      const name = ".e2e-international";
      const environment = {
        ...env, LEMO_E2E_DIST_DIR: name, NEXT_PUBLIC_LEMO_EDITION: "international",
        NEXT_PUBLIC_LEMO_DOMESTIC_ORIGIN: webUrl,
        ...(site ? {
          NEXT_PUBLIC_LEMO_EDITION: "legacy", NEXT_PUBLIC_LEMO_SHARED_ACCOUNT: "1",
          NEXT_PUBLIC_LEMO_TOOL_PB_URL: pocketbase.baseUrl,
          NEXT_PUBLIC_POCKETBASE_URL: site.baseUrl, LEMO_PB_SERVER_URL: site.baseUrl,
        } : {}),
      };
      assertE2EIsolation(environment);
      await rm(join(repoRoot, name), { recursive: true, force: true });
      console.log("[e2e] 国际版完整 Next 构建…");
      const built = await runLogged("international next build", process.execPath, [webBuild, "web-global"],
        { logName: "international-build.log", environment });
      assert.equal(built.status, 0, "国际站构建失败\n" + tail(built.output));
      assert.equal(readBuildId(normalBuildId), normalBefore, "国际站构建污染了主目录");
      const log = createWriteStream(join(artifactsDir, "international-next.log"), { flags: "a" });
      internationalNext = spawn(process.execPath, [nextBin, "start", "-p", String(internationalPort), "-H", host], {
        windowsHide: true, cwd: repoRoot, env: environment, stdio: ["ignore", "pipe", "pipe"],
      });
      internationalNext.stdout.on("data", chunk => log.write(chunk));
      internationalNext.stderr.on("data", chunk => log.write(chunk));
      internationalExited = new Promise(done => internationalNext.once("close", done));
      await waitForWeb("http://127.0.0.1:" + internationalPort);
    }

    console.log("[e2e] next start（隔离目录）…");
    const nextLog = createWriteStream(join(artifactsDir, "next.log"), { flags: "a" });
    // 名单只含一个存在于测试库的型号，其余占位编号不得生成卡片。
    const hotKits = ["cnmodel00000001", ...Array.from({ length: 99 }, (_, i) => "testhot" + String(i).padStart(8, "0"))];
    await writeFile(join(artifactsDir, "hot-kits.json"), JSON.stringify(hotKits));
    next = spawn(process.execPath, [nextBin, "start", "-p", String(webPort), "-H", host], {
      windowsHide: true, cwd: repoRoot,
      env: { ...env, LEMO_PRICE_DIR: artifactsDir },
      stdio: ["ignore", "pipe", "pipe"],
    });
    next.stdout.on("data", (chunk) => nextLog.write(chunk));
    next.stderr.on("data", (chunk) => nextLog.write(chunk));
    nextExited = new Promise((done) => next.once("close", done));
    await waitForWeb();
    assertE2EIsolation(env);
    console.log("[e2e] Next 就绪，开始 Playwright");

    const e2eEnv = {
      ...env,
      ...(communityDir ? { E2E_PUBLICATION_DB: join(communityDir,"community.sqlite") } : {}),
      E2E_STATE_FILE: statePath,
      E2E_BASE_URL: webUrl,
      E2E_PB_URL: pbUrl(),
      ...(site ? { E2E_SITE_PB: site.baseUrl } : {}),
      E2E_REPO_ROOT: repoRoot,
      E2E_RUN_ID: runId,
    };
    const code = await new Promise((resolve) => {
      const child = spawn(process.execPath, [
        playwrightCli, "test",
        "--config", join(e2eDir, "playwright.config.ts"),
        ...extraArgs,
      ], { windowsHide: true, cwd: repoRoot, env: e2eEnv, stdio: "inherit" });
      child.once("close", (exitCode) => resolve(exitCode ?? 1));
    });
    process.exitCode = code;
    if (code !== 0) {
      console.error(`[e2e] Playwright 失败（exit ${code}）；证据在 ${resultsDir}，服务器日志在 ${artifactsDir}`);
    } else {
      console.log("[e2e] 全部通过");
    }
  } finally {
    if (next) {
      next.kill();
      await Promise.race([nextExited, delay(5_000)]).catch(() => {});
      if (next.exitCode === null) next.kill("SIGKILL");
    }
    if (gateway) {
      gateway.closeAllConnections();
      await new Promise(done => gateway.close(done));
    }
    if (internationalNext) {
      internationalNext.kill();
      await Promise.race([internationalExited, delay(5000)]).catch(() => {});
      if (internationalNext.exitCode === null) internationalNext.kill("SIGKILL");
    }
    if (community) await new Promise(done => community.close(done));
    if (communityDir) await rm(communityDir,{ recursive:true,force:true });
    try { for (const cleanup of siteCleanup) await cleanup(); } finally { if (pocketbase) await pocketbase.stop(); }
  }
}

main().catch(async (error) => {
  console.error(`[e2e] 编排失败：${error?.stack || error}`);
  process.exitCode = 1;
});
