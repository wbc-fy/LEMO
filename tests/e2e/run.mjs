/**
 * 浏览器 E2E 编排器（P2 最后一项）。
 *
 * 顺序（每一步失败都带日志/退出码，不静默）：
 *   1) 端口体检（13100 / 18090 必须空闲，不杀占用者）
 *   2) 起临时 PocketBase（全量迁移 + 超管 bootstrap）并灌确定性夹具
 *   3) 用本次 PB 地址做生产构建（NEXT_PUBLIC_* 构建期内联）
 *   4) next start 起真实 Next，等 /login 200
 *   5) 跑 Playwright（真实 Chromium）；trace/截图留在 test-results/
 *   6) 收尾：停 Next/PB、删临时库；服务器日志留在 e2e-artifacts/
 *
 * 用法：
 *   npm run test:e2e                 # 全量（构建 + 全部规格）
 *   npm run test:e2e -- --grep 搜索   # 只跑匹配规格（仍会构建；调试可加 E2E_NO_BUILD=1）
 *   E2E_NO_BUILD=1 npm run test:e2e  # 复用当前 .next（本地反复调规格）
 */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createWriteStream, existsSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import {
  artifactsDir, e2eDir, host, pbPort, pbUrl, repoRoot, resultsDir, webPort, webUrl,
} from "./support/config.mjs";
import { assertPortFree, startPocketBase } from "./support/pocketbase.mjs";
import { seed } from "./support/seed.mjs";

const runId = process.env.E2E_RUN_ID || Date.now().toString(36);
const noBuild = process.env.E2E_NO_BUILD === "1";
const extraArgs = process.argv.slice(2);
const nextBin = join(repoRoot, "node_modules", "next", "dist", "bin", "next");
const playwrightCli = join(repoRoot, "node_modules", "@playwright", "test", "cli.js");
const statePath = join(artifactsDir, "state.json");

function baseEnv() {
  return {
    ...process.env,
    NEXT_TELEMETRY_DISABLED: "1",
    NEXT_PUBLIC_LEMO_BACKEND: "pocketbase",
    NEXT_PUBLIC_POCKETBASE_URL: pbUrl,
    LEMO_PB_SERVER_URL: pbUrl,
    TURNSTILE_SECRET: "",
    LEMO_INTERNAL_SECRET: process.env.LEMO_INTERNAL_SECRET || randomBytes(24).toString("hex"),
  };
}

function tail(text, lines = 40) {
  return text.trim().split(/\r?\n/).slice(-lines).join("\n");
}

async function runLogged(label, command, args, { env, logName }) {
  const log = createWriteStream(join(artifactsDir, logName), { flags: "a" });
  const result = spawnSync(command, args, { cwd: repoRoot, env, encoding: "utf8", timeout: 15 * 60_000 });
  log.write(`$ ${label}\n${result.stdout || ""}${result.stderr || ""}\n`);
  await new Promise((done) => log.end(done));
  if (result.error) throw result.error;
  return { status: result.status, output: `${result.stdout || ""}${result.stderr || ""}` };
}

async function waitForWeb(deadlineMs = 90_000) {
  const deadline = Date.now() + deadlineMs;
  let last = "";
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${webUrl}/login`, { cache: "no-store" });
      if (res.status === 200) return;
      last = `HTTP ${res.status}`;
    } catch (error) {
      last = String(error);
    }
    await delay(150);
  }
  throw new Error(`Next 未就绪（${webUrl}/login）：${last}`);
}

async function main() {
  assert.ok(existsSync(nextBin), `缺少 next：${nextBin}`);
  assert.ok(existsSync(playwrightCli), `缺少 Playwright：${playwrightCli}`);
  await rm(artifactsDir, { recursive: true, force: true });
  await rm(resultsDir, { recursive: true, force: true });
  await mkdir(artifactsDir, { recursive: true });

  await assertPortFree(pbPort, "PocketBase");
  console.log(`[e2e] run=${runId} web=${webUrl} pb=${pbUrl}`);

  let pocketbase;
  let next;
  let nextExited;
  try {
    pocketbase = await startPocketBase();
    const seeded = await seed(pocketbase.baseUrl, {
      superuser: pocketbase.superuser,
      runId,
      statePath,
    });
    console.log(`[e2e] 夹具就绪：${JSON.stringify(seeded.created)}`);

    if (!noBuild) {
      console.log("[e2e] next build …");
      const built = await runLogged("next build", process.execPath, [nextBin, "build"], {
        env: baseEnv(), logName: "build.log",
      });
      assert.equal(built.status, 0, `next build 失败（见 e2e-artifacts/build.log）\n${tail(built.output)}`);
    } else {
      console.log("[e2e] E2E_NO_BUILD=1，复用现有 .next");
      assert.ok(existsSync(join(repoRoot, ".next", "BUILD_ID")), "E2E_NO_BUILD=1 但 .next 不存在，先跑一次完整构建");
    }

    await assertPortFree(webPort, "Next");
    console.log("[e2e] next start …");
    const nextLog = createWriteStream(join(artifactsDir, "next.log"), { flags: "a" });
    next = spawn(process.execPath, [nextBin, "start", "-p", String(webPort), "-H", host], {
      cwd: repoRoot,
      env: baseEnv(),
      stdio: ["ignore", "pipe", "pipe"],
    });
    next.stdout.on("data", (chunk) => nextLog.write(chunk));
    next.stderr.on("data", (chunk) => nextLog.write(chunk));
    nextExited = new Promise((done) => next.once("close", done));
    await waitForWeb();
    console.log("[e2e] Next 就绪，开始 Playwright");

    const e2eEnv = {
      ...process.env,
      E2E_STATE_FILE: statePath,
      E2E_BASE_URL: webUrl,
      E2E_REPO_ROOT: repoRoot,
      E2E_RUN_ID: runId,
    };
    const code = await new Promise((resolve) => {
      const child = spawn(process.execPath, [
        playwrightCli, "test",
        "--config", join(e2eDir, "playwright.config.ts"),
        ...extraArgs,
      ], { cwd: repoRoot, env: e2eEnv, stdio: "inherit" });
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
    if (pocketbase) await pocketbase.stop();
  }
}

main().catch(async (error) => {
  console.error(`[e2e] 编排失败：${error?.stack || error}`);
  process.exitCode = 1;
});
