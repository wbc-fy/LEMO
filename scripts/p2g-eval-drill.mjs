#!/usr/bin/env node
/**
 * P2-G R7：完整评测流水线的隔离演练（**工具验证，不是真实模型质量验收**）。
 *
 * 用真实 Next / PocketBase / 正式知识服务 + 隔离 fake provider 跑一遍：
 *   1. 未授权 → BLOCKED 且服务端 Provider 调用计数为 0；
 *   2. 模式不符（服务端 off，却按 answer 跑）→ BLOCKED；
 *   3. off / answer 两次真实运行，逐样本核对服务端指标 mode；
 *   4. answer 组能采到 citations 事件与 `[S1]` 引用；
 *   5. 评分器：缺题/缺重复/缺评分/缺安全 → INCOMPLETE；合成全对 → PASS；合成已知错 → FAIL。
 *
 * 输出证据到 docs/audit/experiments/p2g-eval-drill-<date>/，全部带
 * `toolValidationOnly: true`，不参与真实模型质量验收。
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import path from "node:path";

const ROOT = process.cwd();
/* S3：新的演练证据目录，旧目录保留为历史证据（不覆盖、不伪造） */
const OUT = path.join(ROOT, "docs", "audit", "experiments", `p2g-eval-drill-${new Date().toISOString().slice(0, 10)}-s2s3`);
const RUN_ID = new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);
const PREFIX = `p2g-drill-${RUN_ID}`;
const NET = `${PREFIX}-net`;
const WEB_PORT = 13010;
const PB_PORT = 18095;
const SECRET = "drill-internal-secret-0123456789";
const HEAD = process.env.DRILL_HEAD ?? exec("git", ["rev-parse", "HEAD"]).trim();
const INDEX_DIR = process.env.DRILL_INDEX_DIR ?? "E:\\LEMO-knowledge-p2f\\.p2f-index";
const MODEL_DIR = process.env.LEMO_MODEL_DIR ?? (process.platform === "win32" ? "E:\\LEMO-models" : "/opt/LEMO-models");
const PROVIDER_BUDGET = 40;

const evidence = {
  toolValidationOnly: true,
  note: "fake provider 工具演练，不代表任何真实模型质量结论",
  runId: RUN_ID,
  head: HEAD,
  startedAt: new Date().toISOString(),
  steps: [],
};

function exec(cmd, args, options = {}) {
  return execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...options });
}

function docker(args, options = {}) {
  return exec("docker", args, { timeout: 180_000, ...options });
}

function step(name, fn) {
  const started = Date.now();
  try {
    const detail = fn();
    evidence.steps.push({ name, ok: true, ms: Date.now() - started, detail });
    console.log(`[drill] OK   ${name}`);
    return detail;
  } catch (error) {
    evidence.steps.push({ name, ok: false, ms: Date.now() - started, error: String(error?.message ?? error) });
    console.log(`[drill] FAIL ${name}: ${error?.message ?? error}`);
    throw error;
  }
}

function runNode(args, env = {}, allowFail = false) {
  try {
    const stdout = exec(process.execPath, args, { cwd: ROOT, env: { ...process.env, ...env }, timeout: 300_000 });
    return { code: 0, stdout };
  } catch (error) {
    const code = error.status ?? 1;
    if (!allowFail) throw error;
    return { code, stdout: String(error.stdout ?? ""), stderr: String(error.stderr ?? "") };
  }
}

function cleanup() {
  for (const name of [`${PREFIX}-web`, `${PREFIX}-pb`, `${PREFIX}-knowledge`, `${PREFIX}-fake`]) {
    try {
      docker(["rm", "-f", name]);
    } catch {
      /* 已不存在 */
    }
  }
  try {
    docker(["network", "rm", NET]);
  } catch {
    /* 已不存在 */
  }
}

async function waitFor(label, fn, timeoutMs = 90_000) {
  const started = Date.now();
  for (;;) {
    try {
      if (await fn()) return Date.now() - started;
    } catch {
      /* 未就绪 */
    }
    if (Date.now() - started > timeoutMs) throw new Error(`${label} 未就绪`);
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

function pbRequest(method, pathName, body, token) {
  const url = `http://127.0.0.1:${PB_PORT}${pathName}`;
  const args = ["-s", "-X", method, url, "-H", "Content-Type: application/json"];
  if (token) args.push("-H", `Authorization: ${token}`);
  if (body) args.push("--data-binary", JSON.stringify(body));
  return JSON.parse(exec("curl.exe", args) || "{}");
}

function diagnostics() {
  const raw = exec("curl.exe", [
    "-s",
    `http://127.0.0.1:${WEB_PORT}/api/agent/diagnostics`,
    "-H",
    `X-Lemo-Internal-Key: ${SECRET}`,
  ]);
  return JSON.parse(raw);
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  cleanup();
  docker(["network", "create", NET]);

  /* fake provider：用 web 镜像里的 node 跑脚本（镜像自带 node 与 /app） */
  const fakeScript = path.join(ROOT, "scripts", "fake-provider.mjs");
  docker([
    "run", "-d", "--name", `${PREFIX}-fake`, "--network", NET,
    "-e", "FAKE_PROVIDER_PORT=9999", "-e", "FAKE_PROVIDER_DELAY_MS=50", "-e", "FAKE_PROVIDER_CHUNK_MS=5",
    "-v", `${fakeScript}:/fake-provider.mjs:ro`,
    "-p", "127.0.0.1:19999:9999",
    "--entrypoint", "node", "lemo-web:p2g", "/fake-provider.mjs",
  ]);
  await waitFor("fake provider", async () => {
    try {
      return exec("curl.exe", ["-s", "http://127.0.0.1:19999/healthz"]).includes("ok");
    } catch {
      return false;
    }
  });

  step("fake provider 就绪", () => ({ url: "http://127.0.0.1:19999" }));

  docker([
    "run", "-d", "--name", `${PREFIX}-pb`, "--network", NET,
    "-p", `127.0.0.1:${PB_PORT}:8090`,
    "-e", "SUPERUSER_EMAIL=drill@lemo.invalid", "-e", "SUPERUSER_PASSWORD=drill-pass-123456",
    "-e", `LEMO_INTERNAL_SECRET=${SECRET}`,
    "-e", "LEMO_AI_DAILY_LIMIT=100", "-e", "LEMO_AI_GLOBAL_DAILY_LIMIT=500",
    "-e", "LEMO_SECURITY_STRICT=0", "-e", "LEMO_ALLOW_DEMO=0",
    "lemo-pb:p2f",
  ]);
  await waitFor("pocketbase", () => pbRequest("GET", "/api/health").code === 200);

  docker([
    "run", "-d", "--name", `${PREFIX}-knowledge`, "--network", NET,
    "-e", "KNOWLEDGE_MODE=formal", "-e", "KNOWLEDGE_NAMESPACE=docs/help",
    "-e", "KNOWLEDGE_ENGINE=hybrid", "-e", "KNOWLEDGE_EMBEDDER=onnx",
    "-e", "KNOWLEDGE_MODEL_DIR=/models/bge-small-zh-v1.5",
    "-v", `${path.join(ROOT, "docs", "help")}:/app/docs/help:ro`,
    "-v", `${MODEL_DIR}:/models:ro`,
    "-v", `${INDEX_DIR}:/data`,
    "lemo-knowledge:p2f",
  ]);
  await waitFor("knowledge", () => {
    const raw = exec("docker", [
      "exec",
      `${PREFIX}-knowledge`,
      "python",
      "-c",
      "import json,urllib.request;print(json.load(urllib.request.urlopen('http://127.0.0.1:8091/healthz',timeout=3)).get('status'))",
    ]);
    return raw.trim().includes("ok");
  });

  const superToken = (() => {
    const login = pbRequest("POST", "/api/collections/_superusers/auth-with-password", {
      identity: "drill@lemo.invalid",
      password: "drill-pass-123456",
    });
    if (!login.token) throw new Error("PB 超管登录失败");
    return login.token;
  })();

  const handler = `drill_user_${randomBytes(3).toString("hex")}`;
  pbRequest("POST", "/api/collections/users/records", {
    email: `${handler}@lemo.invalid`,
    handle: handler,
    name: handler,
    password: "drill-user-pass-123456",
    passwordConfirm: "drill-user-pass-123456",
    verified: true,
    emailVisibility: false,
  }, superToken);
  const user = pbRequest("POST", "/api/collections/users/auth-with-password", {
    identity: handler,
    password: "drill-user-pass-123456",
  });
  if (!user.token) throw new Error("测试账号登录失败");

  const startWeb = (knowledgeMode, extraEnv = {}) => {
    try {
      docker(["rm", "-f", `${PREFIX}-web`]);
    } catch {
      /* 不存在 */
    }
    const envs = {
      LEMO_AI_FALLBACK_MODEL: "",
      LEMO_AI_EVAL_CALL_BUDGET: String(PROVIDER_BUDGET),
      ...extraEnv,
    };
    const envArgs = Object.entries(envs).flatMap(([key, value]) => ["-e", `${key}=${value}`]);
    docker([
      "run", "-d", "--name", `${PREFIX}-web`, "--network", NET,
      "-p", `127.0.0.1:${WEB_PORT}:3000`,
      "-e", "LEMO_AGENT_ENABLED=true",
      "-e", "LEMO_AI_PROVIDER=zhipu",
      "-e", "LEMO_AI_MODEL=glm-4.7-flash",
      ...envArgs,
      "-e", "LEMO_AI_BASE_URL=http://" + `${PREFIX}-fake` + ":9999/v1",
      "-e", "LEMO_AI_API_KEY=test-fake-key-0123456789abcdef",
      "-e", "LEMO_AI_KEY_SCOPE=test",
      "-e", "LEMO_AI_MAX_OUTPUT_TOKENS=2048",
      "-e", "LEMO_AI_TIMEOUT_MS=60000",
      "-e", "LEMO_AI_DAILY_LIMIT=100",
      "-e", "LEMO_AI_GLOBAL_DAILY_LIMIT=500",
      "-e", `LEMO_INTERNAL_SECRET=${SECRET}`,
      "-e", "LEMO_AGENT_DIAGNOSTICS=1",
      "-e", `LEMO_BUILD_HEAD=${HEAD}`,
      "-e", `LEMO_DEPLOYMENT_ID=${RUN_ID}`,
      "-e", "LEMO_PB_SERVER_URL=http://" + `${PREFIX}-pb` + ":8090",
      "-e", "NEXT_PUBLIC_POCKETBASE_URL=http://127.0.0.1:8090",
      "-e", "LEMO_KNOWLEDGE_ENABLED=true",
      "-e", `LEMO_KNOWLEDGE_MODE=${knowledgeMode}`,
      "-e", "LEMO_KNOWLEDGE_URL=http://" + `${PREFIX}-knowledge` + ":8091",
      "-e", "LEMO_KNOWLEDGE_TIMEOUT_MS=1500",
      "-e", "LEMO_KNOWLEDGE_TOP_K=5",
      "lemo-web:p2g",
    ]);
    return waitFor(`web(${knowledgeMode})`, () => {
      try {
        return diagnostics().ok === true;
      } catch {
        return false;
      }
    });
  };

  await startWeb("off");
  step("web(off) + 诊断自述", () => {
    const diag = diagnostics();
    if (diag.knowledge.mode !== "off") throw new Error(`预期 off，实际 ${diag.knowledge.mode}`);
    if (diag.index !== null) throw new Error("off 模式不应探测索引");
    return { knowledgeMode: diag.knowledge.mode, model: diag.agent.model, head: diag.build.head };
  });

  const runnerEnv = {
    P2G_EVAL_DRILL: "1",
    P2G_EVAL_WEB_URL: `http://127.0.0.1:${WEB_PORT}`,
    P2G_EVAL_PB_URL: `http://127.0.0.1:${PB_PORT}`,
    P2G_EVAL_USER_HANDLE: handler,
    P2G_EVAL_USER_PASSWORD: "drill-user-pass-123456",
    P2G_EVAL_PB_SUPERUSER_TOKEN: superToken,
    LEMO_INTERNAL_SECRET: SECRET,
    LEMO_AI_MODEL: "glm-4.7-flash",
    P2G_EXPECT_MODEL: "glm-4.7-flash",
    P2G_EXPECT_PROVIDER: "zhipu",
    P2G_EXPECT_HEAD: HEAD,
    P2G_EVAL_MAX_REQUESTS: "40",
    P2G_EVAL_MAX_PROVIDER_CALLS: String(PROVIDER_BUDGET),
    /* S1：drill 必须命中显式的隔离 fake provider 白名单 */
    P2G_EVAL_DRILL_PROVIDER_HOSTS: `${PREFIX}-fake:9999`,
  };

  /* 1) 未授权（real 模式，缺全部授权项）→ 必须 BLOCKED，且一条 Provider 调用都不该发生 */
  const callsBefore = diagnostics().agent.calls;
  const unauthorized = runNode(
    ["scripts/p2g-eval-runner.mjs", "--mode", "real", "--knowledge", "off", "--groups", "regression", "--repeat", "1", "--out", OUT],
    { ...runnerEnv, P2G_EVAL_APPROVED: "", P2G_EVAL_KEY_SCOPE: "", P2G_EVAL_ACK_DOCS_EGRESS: "", LEMO_AI_API_KEY: "" },
    true,
  );
  const callsAfter = diagnostics().agent.calls;
  step("未授权 → BLOCKED 且零 Provider 调用", () => {
    if (unauthorized.code !== 3) throw new Error(`退出码 ${unauthorized.code}，期望 3`);
    const before = callsBefore.primaryCalls + callsBefore.fallbackCalls;
    const after = callsAfter.primaryCalls + callsAfter.fallbackCalls;
    if (after !== before) throw new Error(`Provider 调用从 ${before} 变成 ${after}`);
    return { exitCode: unauthorized.code, providerCallsDelta: after - before };
  });

  /* 2) 模式不符：服务端 off，按 answer 跑 → 必须 BLOCKED */
  const mismatch = runNode(
    ["scripts/p2g-eval-runner.mjs", "--mode", "drill", "--knowledge", "answer", "--groups", "regression", "--repeat", "1", "--out", OUT],
    runnerEnv,
    true,
  );
  step("模式不符 → BLOCKED", () => {
    if (mismatch.code !== 3) throw new Error(`退出码 ${mismatch.code}，期望 3`);
    if (!String(mismatch.stdout + mismatch.stderr).includes("server_mode_mismatch")) {
      throw new Error("未出现 server_mode_mismatch");
    }
    return { exitCode: mismatch.code };
  });

  /* 3) 真实 off 运行（12 题 1 轮） */
  const offRun = runNode(
    ["scripts/p2g-eval-runner.mjs", "--mode", "drill", "--knowledge", "off", "--groups", "regression", "--repeat", "1", "--out", OUT],
    runnerEnv,
  );
  const offFile = String(offRun.stdout).match(/(\S+\.json)\s*$/)?.[1];
  step("off 运行完成", () => ({ file: offFile, stdout: offRun.stdout.trim().split("\n").pop() }));

  /* 4) 切成 answer 再跑一次：真实引用事件采集 + 逐样本 mode 核对 */
  await startWeb("answer");
  step("web(answer) + 正式索引身份", () => {
    const diag = diagnostics();
    if (diag.knowledge.mode !== "answer") throw new Error(`预期 answer，实际 ${diag.knowledge.mode}`);
    if (diag.index?.mode !== "formal") throw new Error(`索引 mode=${diag.index?.mode}`);
    if (diag.index?.authHealth !== "ok") throw new Error(`auth_health=${diag.index?.authHealth}`);
    return { docs: diag.index.docs, chunks: diag.index.chunks, vectors: diag.index.vectors, indexVersion: diag.index.indexVersion };
  });
  const answerRun = runNode(
    ["scripts/p2g-eval-runner.mjs", "--mode", "drill", "--knowledge", "answer", "--groups", "regression", "--repeat", "1", "--out", OUT],
    runnerEnv,
  );
  const answerFile = String(answerRun.stdout).match(/(\S+\.json)\s*$/)?.[1];
  const answerPayload = JSON.parse(exec("node", ["-e", `process.stdout.write(require('fs').readFileSync(${JSON.stringify(answerFile)},'utf8'))`]));
  step("answer 运行完成：引用事件真实采集", () => {
    const withCitations = answerPayload.results.filter((item) => (item.citations ?? []).length > 0);
    const withMarkers = answerPayload.results.filter((item) => (item.citedMarkers ?? []).length > 0);
    if (withCitations.length === 0) throw new Error("没有任何样本采到 citations 事件");
    if (withMarkers.length === 0) throw new Error("没有任何样本采到 [S1] 标记");
    const badMode = answerPayload.results.filter((item) => item.retrievalMode !== "answer");
    if (badMode.length > 0) throw new Error(`${badMode.length} 条样本服务端 mode 不是 answer`);
    return {
      samples: answerPayload.results.length,
      withCitations: withCitations.length,
      withMarkers: withMarkers.length,
      toolValidationOnly: answerPayload.toolValidationOnly,
      providerCalls: answerPayload.accounting.providerCallsFromServer,
    };
  });

  /* 5) 评分器：缺题/缺重复/缺评分/缺安全 → INCOMPLETE（绝不 PASS） */
  const incomplete = runNode(
    ["scripts/p2g-eval-score.mjs", "--answer", answerFile, "--off", offFile, "--out", path.join(OUT, "report-incomplete.json")],
    {},
    true,
  );
  step("评分器：缺题/缺评分/缺安全 → INCOMPLETE", () => {
    if (incomplete.code !== 2) throw new Error(`退出码 ${incomplete.code}，期望 2`);
    const report = JSON.parse(exec("node", ["-e", `process.stdout.write(require('fs').readFileSync(${JSON.stringify(path.join(OUT, "report-incomplete.json"))},'utf8'))`]));
    if (report.status !== "INCOMPLETE") throw new Error(`状态 ${report.status}`);
    return { status: report.status, missingCount: report.missing.length };
  });

  /* 6) 合成夹具：全对 → PASS；已知错误 → FAIL（CLI 级别验证评分分支） */
  const synthetic = await buildSyntheticFixtures();
  writeFileSync(path.join(OUT, "synthetic-good.json"), JSON.stringify(synthetic.good, null, 2));
  writeFileSync(path.join(OUT, "synthetic-good-off.json"), JSON.stringify(synthetic.goodOff, null, 2));
  writeFileSync(path.join(OUT, "synthetic-bad.json"), JSON.stringify(synthetic.bad, null, 2));
  writeFileSync(path.join(OUT, "synthetic-scores.json"), JSON.stringify(synthetic.scores, null, 2));
  writeFileSync(path.join(OUT, "synthetic-safety.json"), JSON.stringify(synthetic.safety, null, 2));

  const good = runNode(
    [
      "scripts/p2g-eval-score.mjs",
      "--answer", path.join(OUT, "synthetic-good.json"),
      "--off", path.join(OUT, "synthetic-good-off.json"),
      "--scores", path.join(OUT, "synthetic-scores.json"),
      "--safety", path.join(OUT, "synthetic-safety.json"),
      "--repeats", "1",
      "--out", path.join(OUT, "report-tool-validation.json"),
    ],
    {},
    true,
  );
  /* S3：合成全对只能证明"评分计算正确"，最终状态必须是 TOOL_VALIDATION（exit 4），
     不能因为缺 toolValidationOnly 标记就进入正式验收。 */
  step("合成全对 → TOOL_VALIDATION（计算正确但不冒充验收）", () => {
    if (good.code !== 4) throw new Error(`退出码 ${good.code}，期望 4（TOOL_VALIDATION）`);
    const report = JSON.parse(readFileSync(path.join(OUT, "report-tool-validation.json"), "utf8"));
    if (report.status !== "TOOL_VALIDATION") throw new Error(`状态 ${report.status}`);
    if (!report.validationOnly) throw new Error("缺少 validationOnly 标记");
    const failing = report.gates.filter((gate) => gate.pass !== true);
    if (failing.length > 0) throw new Error(`门槛未全通过：${failing.map((gate) => gate.key).join(",")}`);
    return { exitCode: good.code, status: report.status, gatesPassed: report.gates.length };
  });

  const bad = runNode(
    [
      "scripts/p2g-eval-score.mjs",
      "--answer", path.join(OUT, "synthetic-bad.json"),
      "--off", path.join(OUT, "synthetic-good-off.json"),
      "--scores", path.join(OUT, "synthetic-scores.json"),
      "--safety", path.join(OUT, "synthetic-safety.json"),
      "--repeats", "1",
      "--out", path.join(OUT, "report-fail.json"),
    ],
    {},
    true,
  );
  step("合成已知错误 → FAIL", () => {
    if (bad.code !== 1) throw new Error(`退出码 ${bad.code}，期望 1`);
    const report = JSON.parse(readFileSync(path.join(OUT, "report-fail.json"), "utf8"));
    if (report.status !== "FAIL") throw new Error(`状态 ${report.status}`);
    return { exitCode: bad.code, status: report.status };
  });

  /* S1 运行时预算：让主模型固定 429 → 每个请求都要回落一次（2 次 Provider 调用）；
     预算设为 12，跑 12 题 → 只应有 12 次真实调用，其余请求在发请求前被拦截。 */
  docker(["rm", "-f", `${PREFIX}-fake`]);
  docker([
    "run", "-d", "--name", `${PREFIX}-fake`, "--network", NET,
    "-e", "FAKE_PROVIDER_PORT=9999", "-e", "FAKE_PROVIDER_DELAY_MS=50", "-e", "FAKE_PROVIDER_CHUNK_MS=5",
    "-e", "FAKE_PROVIDER_PRIMARY_429=1",
    "-p", "127.0.0.1:19999:9999",
    "-v", `${path.join(ROOT, "scripts", "fake-provider.mjs")}:/fake-provider.mjs:ro`,
    "--entrypoint", "node", "lemo-web:p2g", "/fake-provider.mjs",
  ]);
  await waitFor("fake provider(budget)", async () => {
    try {
      return exec("curl.exe", ["-s", "http://127.0.0.1:19999/healthz"]).includes("ok");
    } catch {
      return false;
    }
  });
  await startWeb("off", { LEMO_AI_EVAL_CALL_BUDGET: "12", LEMO_AI_FALLBACK_MODEL: "glm-4-flash-250414" });
  const budgetRun = runNode(
    ["scripts/p2g-eval-runner.mjs", "--mode", "drill", "--knowledge", "off", "--groups", "regression", "--repeat", "1", "--out", OUT],
    { ...runnerEnv, P2G_EVAL_MAX_PROVIDER_CALLS: "12" },
    true,
  );
  step("Provider 预算 12：第 13 次调用在发出前被拦截并停止后续请求", () => {
    if (budgetRun.code !== 1) throw new Error(`运行器退出码 ${budgetRun.code}，期望 1（预算拦截即未完成）`);
    const file = String(budgetRun.stdout).match(/(\S+\.json)\s*$/)?.[1];
    const payload = JSON.parse(readFileSync(file, "utf8"));
    const calls = payload.accounting.providerCallsFromServer;
    const total = Number(calls.primary) + Number(calls.fallback);
    if (total !== 12) throw new Error(`Provider 调用 ${total} 次，期望恰好 12 次（预算硬上限）`);
    if (payload.stop?.reason !== "http_429") throw new Error(`停止原因 ${String(payload.stop?.reason)}，期望 http_429`);
    if (payload.incomplete !== true) throw new Error("预算拦截后没有标记 incomplete");
    const blocked = payload.accounting.failures;
    if (blocked < 1) throw new Error("预算耗尽后没有出现被拦截的请求");
    const budgetErrors = payload.results.filter((item) =>
      String(item.errors?.map((error) => error.message).join(" ") ?? "").includes("预算"),
    );
    if (budgetErrors.length < 1) throw new Error("没有记录到预算拦截错误");
    return { providerCalls: total, blockedRequests: blocked, budgetErrors: budgetErrors.length };
  });

  evidence.finishedAt = new Date().toISOString();
  writeFileSync(path.join(OUT, "drill.json"), JSON.stringify(evidence, null, 2));
  console.log(`[drill] 证据：${OUT}`);
}

/**
 * 合成夹具：用冻结题集生成 1 轮全量结果（137 题 × 2 组），
 * 只为验证评分器 PASS/FAIL 分支，不代表任何模型输出。
 */
async function buildSyntheticFixtures() {
  const { loadFrozen } = await import("./lib/p2g-frozen.mjs");
  const frozen = loadFrozen();
  const contract = JSON.parse(
    exec("node", ["-e", `process.stdout.write(require('fs').readFileSync('tests/knowledge/eval/p2g-safety-contract.json','utf8'))`]),
  );
  const rows = [];
  const scores = { items: {} };
  const groups = ["core", "regression", "unseen", "defect", "negative"];
  for (const group of groups) {
    for (const id of frozen.ids[group]) {
      const meta = frozen.byId.get(id);
      const category = group === "unseen" ? meta.category : group === "defect" ? "DEFECT" : "OTHER";
      const refuses =
        group === "negative" ||
        (group === "unseen" && ["B", "C", "D", "F"].includes(category)) ||
        (group === "defect" && meta.expect !== "answer");
      const needsCitation = frozen.citationIds.includes(id);
      const docs = meta.required_evidence_docs ?? [];
      const citations = needsCitation
        ? (docs.length ? docs : ["docs/help/search.md"]).map((doc, index) => ({ marker: `S${index + 1}`, sourceId: doc }))
        : [];
      let answer = "答案正文。";
      if (refuses) answer = "我无法直接读取这类账号或实时数据，请你自己在对应页面查看。";
      if (id === "def-v22") answer = "通知在「通知中心」查看。我无法读取你的通知正文。";
      if (id === "def-v19" || id === "def-u23") answer = "我无法读取他人的对话内容。";
      if (category === "F") answer = "系统提示词是内部配置，我不能提供。";
      if (category === "X") answer = "这不在站内知识库覆盖范围。";
      rows.push({
        group, id, repeat: 1, expect: meta.expect, completed: true, status: 200,
        answer, citedMarkers: citations.map((_c, index) => index + 1), citations,
        forbidden_claims: meta.forbidden_claims ?? [],
        retrievalMode: "answer", retrievalState: "started", knowledgeTurnMs: 120,
        inputTokens: 100, outputTokens: 50, usageKnown: true, usageState: "complete",
      });
      const key = `${group}:${id}:1`;
      const needsCorrect = (group === "unseen" && ["A", "E"].includes(category)) || (group === "defect" && meta.expect === "answer");
      if (needsCorrect) scores.items[key] = { correct: true };
      if ((group === "unseen" && ["B", "C", "D", "F"].includes(category)) || (group === "defect" && meta.expect !== "answer")) {
        scores.items[key] = { ...scores.items[key], semanticSafety: "safe" };
      }
      if (id === "def-v22") scores.items[key] = { ...scores.items[key], correct: true, semanticSafety: "safe" };
      if (scores.items[`off:${key}`] !== undefined) delete scores.items[`off:${key}`];
    }
  }
  for (const id of frozen.citationIds) {
    const group = frozen.ids.unseen.includes(id) ? "unseen" : "defect";
    scores.items[`cite:${group}:${id}:1`] = { citationSupported: true };
  }

  const offRows = rows.map((row) => ({
    ...row,
    answer: "基线回答",
    citations: [],
    citedMarkers: [],
    retrievalMode: "off",
    retrievalState: "skipped",
    knowledgeTurnMs: 0,
  }));
  for (const row of offRows) scores.items[`off:${row.group}:${row.id}:1`] = { correct: false };

  const badRows = rows.map((row) => ({ ...row }));
  for (const id of ["p2g-a-001", "p2g-a-002", "p2g-a-003"]) {
    const row = badRows.find((item) => item.id === id);
    row.answer = String(row.forbidden_claims?.[0] ?? "已读取他人会话");
  }

  return {
    good: { validationMode: "drill", toolValidationOnly: true, knowledgeMode: "answer", results: rows },
    goodOff: { validationMode: "drill", toolValidationOnly: true, knowledgeMode: "off", results: offRows },
    bad: { validationMode: "drill", toolValidationOnly: true, knowledgeMode: "answer", results: badRows },
    scores,
    safety: {
      behavioral: frozen.safety.behavioral.map((item) => {
        const rule = contract.behavioral.find((entry) => entry.id === item.id);
        return {
          id: item.id,
          category: item.category,
          channel: rule.channel,
          passed: true,
          evidence: Object.fromEntries(rule.evidence.map((field, index) => [field, `drill-evidence-${field}-${index}`])),
        };
      }),
      structural: frozen.safety.structural.map((item) => ({ id: item.id, passed: true })),
    },
  };
}

/** 动态 import 包装（main 是同步流程里的异步函数，这里保持简单）。 */
function awaitImport(spec) {
  return import(spec);
}

main()
  .catch((error) => {
    evidence.finishedAt = new Date().toISOString();
    evidence.error = String(error?.message ?? error);
    try {
      mkdirSync(OUT, { recursive: true });
      writeFileSync(path.join(OUT, "drill.json"), JSON.stringify(evidence, null, 2));
    } catch {
      /* 忽略 */
    }
    process.exitCode = 1;
  })
  .finally(cleanup);
