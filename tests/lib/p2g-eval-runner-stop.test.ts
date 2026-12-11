// @vitest-environment node
import { spawn } from "node:child_process";
import { createServer, type Server } from "node:http";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

/**
 * 端到端验证运行器的强制停止/非零退出/未知用量口径。
 *
 * 用一个只实现 runner 所需接口的 fake web（不接真实 Next，也不接真实 Provider）：
 * 第一题返回带 providerStatus=429 / providerCode / Retry-After 的 SSE error；
 * 断言后续题目一个请求都不再发，失败样本保留，预算正常结算，进程退出码非 0。
 */

const ROOT = process.cwd();
const HEAD = "abc1234";
const FINGERPRINT = "0123456789ab";
const INSTANCE_START = "2026-12-10T00:00:00.000Z";
let server: Server | null = null;
let base = "";
let chatCount = 0;
let chatMode: "429" | "ok" | "hang" = "429";
let instanceStart = INSTANCE_START;
let restartAfterChat = false;
let dirs: string[] = [];
const ORIGINAL = { ...process.env };

function diagnostics() {
  return {
    ok: true,
    at: new Date().toISOString(),
    build: { head: HEAD, nodeEnv: "test" },
    agent: {
      enabled: true,
      provider: "zhipu",
      model: "glm-4.7-flash",
      fallbackModel: "",
      baseUrlHost: "open.bigmodel.cn",
      maxOutputTokens: 2048,
      temperature: null,
      timeoutMs: 60000,
      dailyLimit: 20,
      globalDailyLimit: 100,
      maxConcurrent: 2,
      keyConfigured: true,
      keyFingerprint: FINGERPRINT,
      keyScope: "test",
      calls: {
        primaryCalls: chatCount,
        fallbackCalls: 0,
        fallbackTriggered: 0,
        rateLimited: chatMode === "429" ? chatCount : 0,
        transportErrors: 0,
        startedAt: instanceStart,
      },
      evalBudget: { enabled: true, limit: 9, used: 0, remaining: 9, blocked: 0 },
    },
    knowledge: {
      enabled: false,
      mode: "off",
      baseUrlHost: null,
      timeoutMs: 1500,
      topK: 5,
      maxEvidenceTokens: 1500,
      expected: {
        configSha256: "f".repeat(64),
        indexVersion: "idx2.test",
        engine: "hybrid",
      },
    },
    index: null,
  };
}

function json(res: any, status: number, body: unknown) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

function sse(res: any, event: string, data: unknown) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

beforeAll(async () => {
  server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (url.pathname === "/api/collections/users/auth-with-password") {
      json(res, 200, { token: "fake-user-token" });
      return;
    }
    if (url.pathname === "/api/agent/diagnostics") {
      json(res, 200, diagnostics());
      return;
    }
    if (url.pathname === "/api/collections/agent_usage_requests/records") {
      json(res, 200, {
        items: [
          chatMode === "ok"
            ? {
                state: "settled",
                settleStatus: "ok",
                inputTokens: 10,
                outputTokens: 5,
                knowledgeMetrics: {
                  citations: {
                    injected: 1,
                    raw: 1,
                    styled: 1,
                    legal: 1,
                    legalOccurrences: 1,
                    invalid: 0,
                    dropped: 0,
                    unused: 0,
                    emittedSources: 1,
                    eventSent: true,
                  },
                  providerTimings: [
                    {
                      stage: "done",
                      httpStatus: 200,
                      requestStartedAt: "2026-12-11T00:00:00.000Z",
                      headersMs: 10,
                      firstSseDataMs: 20,
                      firstTextMs: 30,
                      endedMs: 50,
                      doneMs: 50,
                      aborted: false,
                      errorKind: null,
                    },
                  ],
                },
              }
            : {
                state: "settled",
                settleStatus: "error|usage=unknown",
                inputTokens: 0,
                outputTokens: 0,
                knowledgeMetrics: null,
              },
        ],
      });
      return;
    }
    if (url.pathname === "/api/agent/chat") {
      chatCount += 1;
      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });
      sse(res, "start", { conversationId: "fake-c1", remaining: 19 });
      if (chatMode === "hang") {
        /* 故意不结束：让运行器在 abortAfterMs 处超时。 */
        return;
      }
      if (chatMode === "429") {
        sse(res, "error", {
          message: "免费模型额度繁忙，请稍后再试",
          providerStatus: 429,
          providerCode: "1305",
          providerType: "rate_limit",
          retryAfterMs: 7000,
        });
      } else {
        sse(res, "text_delta", { text: "ok" });
        sse(res, "done", {});
      }
      res.end();
      if (restartAfterChat) instanceStart = "2026-12-10T00:00:05.000Z";
      return;
    }
    json(res, 404, { ok: false });
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", () => resolve()));
  const address = server!.address();
  if (!address || typeof address === "string") throw new Error("fake web 端口分配失败");
  base = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = null;
});

afterEach(() => {
  chatCount = 0;
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  for (const key of Object.keys(process.env)) {
    if (!(key in ORIGINAL)) delete process.env[key];
  }
  Object.assign(process.env, ORIGINAL);
});

function runRunner(
  args: string[],
  env: NodeJS.ProcessEnv,
  timeoutMs = 60_000,
): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, { cwd: ROOT, env });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.on("close", (status) => {
      clearTimeout(timer);
      resolve({ status, stdout, stderr });
    });
  });
}

function makeEnv(ledger: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    LEMO_AI_API_KEY: "test-fake-key-0123456789abcdef",
    LEMO_INTERNAL_SECRET: "fake-internal-secret",
    P2G_EVAL_SMOKE: "1",
    P2G_EVAL_APPROVED: "1",
    P2G_EVAL_KEY_SCOPE: "test",
    P2G_EVAL_PROVIDER: "zhipu",
    P2G_EVAL_ACK_DOCS_EGRESS: "1",
    P2G_EVAL_AUTHORIZED_KEY_FINGERPRINT: FINGERPRINT,
    P2G_EVAL_LEDGER: ledger,
    P2G_EVAL_MAX_REQUESTS: "8",
    P2G_EVAL_MAX_PROVIDER_CALLS: "9",
    P2G_EVAL_REQUEST_INTERVAL_MS: "0",
    P2G_EVAL_ALLOW_FAST_INTERVAL: "1",
    P2G_EVAL_PRICE_IN_PER_MTOK: "0",
    P2G_EVAL_PRICE_OUT_PER_MTOK: "0",
    P2G_EVAL_BUDGET_CNY: "0",
    P2G_EVAL_BUDGET_APPROVED: "1",
    P2G_EXPECT_PROVIDER: "zhipu",
    P2G_EXPECT_MODEL: "glm-4.7-flash",
    P2G_EXPECT_HEAD: HEAD,
    P2G_EXPECT_MAX_OUTPUT_TOKENS: "2048",
    P2G_EXPECT_TIMEOUT_MS: "60000",
    P2G_EXPECT_INDEX_VERSION: "idx2.test",
    P2G_EXPECT_CONFIG_SHA256: "f".repeat(64),
    P2G_EXPECT_ENGINE: "hybrid",
    P2G_EVAL_WEB_URL: base,
    P2G_EVAL_PB_URL: base,
    P2G_EVAL_USER_HANDLE: "smoke@test.invalid",
    P2G_EVAL_USER_PASSWORD: "fake-password",
    P2G_EVAL_PB_SUPERUSER_TOKEN: "fake-super-token",
  };
}

describe("运行器强制停止（fake web，不调真实接口）", () => {
  it("首题 429 → 只发 1 个请求、保留证据、结算 1 次、退出码 1", async () => {
    chatMode = "429";
    instanceStart = INSTANCE_START;
    restartAfterChat = false;
    const dir = mkdtempSync(path.join(tmpdir(), "p2g-stop-"));
    dirs.push(dir);
    const ledger = path.join(dir, "ledger.json");
    writeFileSync(ledger, JSON.stringify({ batchId: "stop-test", authorizedProviderCalls: 18, used: 0, runs: [] }));

    const env = makeEnv(ledger);

    const result = await runRunner(
      ["scripts/p2g-eval-runner.mjs", "--mode", "real", "--knowledge", "off", "--groups", "regression", "--limit", "8", "--repeat", "1", "--out", dir],
      env,
    );

    if (result.status !== 1) {
      // eslint-disable-next-line no-console
      console.error("RUNNER_STDOUT", result.stdout, "RUNNER_STDERR", result.stderr);
    }
    expect(result.status).toBe(1);
    expect(chatCount).toBe(1);

    const files = readdirSync(dir).filter((name) => name.startsWith("a-off-") && name.endsWith(".json"));
    expect(files).toHaveLength(1);
    const payload = JSON.parse(readFileSync(path.join(dir, files[0]), "utf8"));
    expect(payload).toMatchObject({
      requested: 8,
      attempted: 1,
      completed: 0,
      incomplete: true,
      stop: { reason: "http_429", id: "held-001", round: 1 },
    });
    expect(payload.results).toHaveLength(1);
    expect(payload.results[0]).toMatchObject({
      id: "held-001",
      completed: false,
      providerStatus: 429,
      providerCode: "1305",
      providerType: "rate_limit",
      retryAfterMs: 7000,
    });
    expect(payload.accounting).toMatchObject({
      unknownUsage: 1,
      estimatedCost: null,
      instanceRestarted: false,
    });
    expect(payload.identity.instance).toMatchObject({
      startedAtStart: INSTANCE_START,
      startedAtEnd: INSTANCE_START,
      restarted: false,
    });

    const after = JSON.parse(readFileSync(ledger, "utf8"));
    expect(after.used).toBe(1);
    expect(after.runs[0]).toMatchObject({ providerCalls: 1, accounting: "server_delta", callsConfirmed: true });
  });

  it("实例重启 → 身份漂移，保留预留 9 次不释放，退出码 1", async () => {
    chatMode = "ok";
    instanceStart = INSTANCE_START;
    restartAfterChat = true;
    const dir = mkdtempSync(path.join(tmpdir(), "p2g-restart-"));
    dirs.push(dir);
    const ledger = path.join(dir, "ledger.json");
    writeFileSync(ledger, JSON.stringify({ batchId: "restart-test", authorizedProviderCalls: 18, used: 0, runs: [] }));

    const env = { ...makeEnv(ledger), P2G_EVAL_MAX_REQUESTS: "1" };
    const result = await runRunner(
      ["scripts/p2g-eval-runner.mjs", "--mode", "real", "--knowledge", "off", "--groups", "regression", "--limit", "1", "--repeat", "1", "--out", dir],
      env,
    );

    expect(result.status).toBe(1);
    expect(chatCount).toBe(1);
    const files = readdirSync(dir).filter((name) => name.startsWith("a-off-") && name.endsWith(".json"));
    expect(files).toHaveLength(1);
    const payload = JSON.parse(readFileSync(path.join(dir, files[0]), "utf8"));
    expect(payload).toMatchObject({
      requested: 1,
      attempted: 1,
      completed: 1,
      incomplete: true,
      stop: { reason: "instance_restarted" },
      accounting: {
        providerCallsConfirmed: false,
        providerCallsAccountingMode: "reserved_unknown",
        instanceRestarted: true,
      },
    });
    expect(payload.identity.instance.restarted).toBe(true);
    expect(payload.identity.instance.startedAtStart).toBe(INSTANCE_START);
    expect(payload.identity.instance.startedAtEnd).not.toBe(INSTANCE_START);
    expect(payload.results[0].citationMetrics).toMatchObject({ injected: 1, legal: 1, eventSent: true });
    expect(payload.results[0].providerTimings?.[0]).toMatchObject({ stage: "done", doneMs: 50 });

    const after = JSON.parse(readFileSync(ledger, "utf8"));
    expect(after.used).toBe(9);
    expect(after.runs[0]).toMatchObject({
      providerCalls: 9,
      accounting: "reserved_unknown",
      callsConfirmed: false,
    });
  });

  it("首题超时 → 不再发第二题，保留证据并正常结算", async () => {
    chatMode = "hang";
    instanceStart = INSTANCE_START;
    restartAfterChat = false;
    const dir = mkdtempSync(path.join(tmpdir(), "p2g-timeout-"));
    dirs.push(dir);
    const ledger = path.join(dir, "ledger.json");
    writeFileSync(ledger, JSON.stringify({ batchId: "timeout-test", authorizedProviderCalls: 18, used: 0, runs: [] }));

    const env = {
      ...makeEnv(ledger),
      P2G_EVAL_MAX_REQUESTS: "1",
      P2G_EVAL_ABORT_AFTER_MS: "100",
    };
    const result = await runRunner(
      ["scripts/p2g-eval-runner.mjs", "--mode", "real", "--knowledge", "off", "--groups", "regression", "--limit", "1", "--repeat", "1", "--out", dir],
      env,
    );

    expect(result.status).toBe(1);
    expect(chatCount).toBe(1);
    const files = readdirSync(dir).filter((name) => name.startsWith("a-off-") && name.endsWith(".json"));
    expect(files).toHaveLength(1);
    const payload = JSON.parse(readFileSync(path.join(dir, files[0]), "utf8"));
    expect(payload).toMatchObject({
      requested: 1,
      attempted: 1,
      completed: 0,
      incomplete: true,
      stop: { reason: "timeout", id: "held-001" },
    });
    expect(payload.results[0].aborted).toBe(true);

    const after = JSON.parse(readFileSync(ledger, "utf8"));
    expect(after.used).toBe(1);
    expect(after.runs[0]).toMatchObject({ providerCalls: 1, accounting: "server_delta", callsConfirmed: true });
  });
});
