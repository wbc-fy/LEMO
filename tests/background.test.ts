import { expect, it } from "vitest";
import { globSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { spawnTestPocketBase } from "../scripts/lib/test-pocketbase.mjs";
import { assertE2EIsolation, sanitizeE2EEnv } from "./e2e/support/env.mjs";

it("安卓离线验收限定独立模拟器、临时后端与本机短信替身", () => {
  const source = readFileSync("mobile/scripts/check-native-shelf.mjs", "utf8");
  for (const part of ["windowsHide: true", 'assert.notEqual(port, "5037")', '"phase2"',
    "airplane_mode_on", "startPocketBase(t", "http://127.0.0.1:", '"--remove", "tcp:18724"',
    "prepareLocalDraft", "editDisconnected", "reconnectAndRetry", "saveExistingOffline",
    "switchAndReturn", "restoreAndSubmit", "finishCoverOnly", "readOnlyAfterRestart"]) {
    expect(source).toContain(part);
  }
  expect(source).not.toMatch(/shell: true|https:\/\/|kill-server|pm clear/);
});

it("分层报价由无登录用户限额运行，不能读取生产数据库或付费密钥", () => {
  const service = readFileSync("scripts/ops/lemo-market.service","utf8");
  for (const line of ["User=lemo-quotes","CPUQuota=20%","MemoryMax=192M","ProtectSystem=strict",
    "InaccessiblePaths=-/opt/lemo/.env -/var/lib/docker","NoNewPrivileges=yes"]) {
    expect(service).toContain(line);
  }
  expect(service).not.toContain("EnvironmentFile=");
});

it("临时库缺少指定测试超管时在创建进程前失败，禁止回退到安装流程", () => {
  const dir = mkdtempSync(join(tmpdir(), "lemo-no-window-"));
  try {
    const db = new DatabaseSync(join(dir, "data.db"));
    db.exec("CREATE TABLE _superusers(email TEXT); INSERT INTO _superusers VALUES ('other@example.invalid')");
    db.close();
    const start = (...args: string[]) => spawnTestPocketBase("must-not-launch", "test@example.invalid", args, {});
    const local = "--http=127.0.0.1:18123";
    expect(() => start(local, "--dir", dir)).toThrow(/未完成测试超管/);
    expect(() => start(local, "--dir=" + dir)).toThrow(/未完成测试超管/);
    expect(() => start(local, "--dir=" + dir, "--dir", dir)).toThrow(/重复/);
    expect(() => start("--http=0.0.0.0:8080", "--dir", dir)).toThrow(/本机/);
    expect(() => start(local)).toThrow(/缺少/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it("E2E 不继承前台调试、浏览器连接和报告自启设置", () => {
  const env = sanitizeE2EEnv({
    PWDEBUG: "1", npm_config_pwdebug: "1", PW_TEST_CONNECT_WS_ENDPOINT: "ws://localhost",
    PLAYWRIGHT_HTML_OPEN: "always", PW_TEST_HTML_REPORT_OPEN: "on-failure",
  }, { pbUrl: "http://127.0.0.1:18123", webUrl: "http://127.0.0.1:13100", internalSecret: "fixture".repeat(6) });
  for (const key of ["PWDEBUG", "npm_config_pwdebug", "PW_TEST_CONNECT_WS_ENDPOINT"]) expect(env).not.toHaveProperty(key);
  expect(env.PLAYWRIGHT_HTML_OPEN).toBe("never");
  expect(env.PW_TEST_HTML_REPORT_OPEN).toBe("never");
});

it("国际站只允许本轮两个不同回环主机，不继承部署目的地或服务密钥", () => {
  const env = sanitizeE2EEnv({
    E2E_EDITIONS: "1", E2E_COMMUNITY_URL: "https://lemo67.net",
    NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN: "https://lemo67.net", LEMO_BRIDGE_SECRET: "private",
  }, { pbUrl: "http://127.0.0.1:18123", webUrl: "http://127.0.0.1:13100", internalSecret: "fixture".repeat(6) });
  expect(env).not.toHaveProperty("E2E_COMMUNITY_URL");
  expect(env).not.toHaveProperty("NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN");
  expect(env).not.toHaveProperty("LEMO_BRIDGE_SECRET");
  const withOrigin = (origin: string) => ({ ...env, E2E_COMMUNITY_URL: origin, NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN: origin });
  for (const url of ["https://lemo67.net", "http://127.0.0.1:13100", "http://localhost:8123/path"])
    expect(() => assertE2EIsolation(withOrigin(url))).toThrow();
  expect(assertE2EIsolation(withOrigin("http://localhost:8123"))).toBe(true);
});

it("照片压测只用临时库、回环对象服务和独立无头浏览器", () => {
  const source = readFileSync("scripts/bench-cabinet-photos.mjs", "utf8");
  expect(source).toContain('from "../tests/pocketbase/instance.mjs"');
  expect(source).toContain('server.listen(0, "127.0.0.1")');
  expect(source).toContain("headless: true");
  expect(source).toContain("server.closeAllConnections()");
  expect(source).toContain("browser.close()");
  expect(source).toContain('page.exposeFunction("recordPhoto"');
  const replay = readFileSync("scripts/lib/photo-journal.mjs", "utf8");
  expect(replay).not.toMatch(/\b(fetch|spawn|exec|launch)\s*\(/);
});

it("导购追踪只在后台读取固定公开链接",()=>{
  const watcher = readFileSync("scripts/guide_watch.py","utf8");
  expect(watcher).toContain("CREATE_NO_WINDOW");
  const reader = readFileSync("scripts/guide-pages.mjs","utf8");
  expect(reader).toContain("accessCheck()");
  expect(reader).not.toMatch(/launch|playwright|login|onebound/i);
});

it("帖子压测只连接临时实例且不继承业务配置，日志汇总只读标准输入", () => {
  const bench = readFileSync("scripts/perf/post-capacity.mjs", "utf8");
  expect(bench).toContain("await startPocketBase(");
  expect(bench).toContain("baseEnv, onOutput:");
  expect(bench).toContain("await cleanup()");
  expect(bench).not.toMatch(/https?:|\b(fetch|spawn|exec|launch)\s*\(/);
  const latency = readFileSync("scripts/perf/api-latency.mjs", "utf8");
  expect(latency).toContain("apiLatency(process.stdin");
  expect(latency).not.toMatch(/node:(?:fs|child_process|net|http)|\b(fetch|launch)\s*\(/);
});

it("禁止测试脚本直接启动 PB 安装程序或有头浏览器", () => {
  const files = globSync(["scripts/**/*.{mjs,cjs,js,ts}", "tests/**/*.{mjs,cjs,js,ts}"], { exclude: ["**/node_modules/**"] });
  const guarded: string[] = [];
  for (const path of files) {
    const file = path.replaceAll("\\", "/");
    if (file === "scripts/lib/test-pocketbase.mjs" || file === "tests/background.test.ts") continue;
    const source = readFileSync(path, "utf8");
    expect(source, file).not.toMatch(/\[\s*["'\x60]serve["'\x60]\s*,|headless\s*:\s*false|\.connectOverCDP\s*\(/);
    if (source.includes("spawnTestPocketBase(")) guarded.push(file);
  }
  expect(guarded).toEqual(expect.arrayContaining([
    "scripts/drill-sms.mjs", "scripts/migration-drill.mjs", "scripts/restore-drill.mjs",
    "scripts/bench-ops.mjs", "scripts/verify-storage-guards.mjs",
    "tests/e2e/support/pocketbase.mjs", "tests/pocketbase/instance.mjs",
  ]));
});

it("磁盘巡检仅后台运行且默认不启动，不挂载整个业务卷", () => {
  const config = readFileSync("docker-compose.yml", "utf8").split("  disk-watch:")[1].split("  web:")[0];
  expect(config).toContain('profiles: ["disk-monitoring"]');
  expect(config).toContain('"--disk-only"');
  expect(config.match(/create_host_path: false/g)).toHaveLength(2);
  expect(config.match(/read_only: true/g)).toHaveLength(3);
  expect(config).not.toMatch(/docker\.sock|pb_data:|caddy_logs:|tty:|stdin_open:/);
  const source = readFileSync("scripts/ops/community-watch.mjs", "utf8");
  expect(source).not.toMatch(/child_process|playwright|puppeteer|readFile/);
});

it("归档演练默认走本地模拟，外运入口必须显式开启并隐藏窗口", () => {
  const job = readFileSync("scripts/ops/log-vault-job.mjs", "utf8");
  expect(job).toContain('args[1] === "--confirm-locked-offsite"');
  expect(job).toContain("shell: false, windowsHide: true");
  const drill = readFileSync("scripts/ops/log-vault.test.mjs", "utf8");
  expect(drill).not.toMatch(/process\.env|child_process|https?:|fetch\(|--confirm-locked-offsite/);
  expect(drill).toContain("deliver(args, invoke)");
});
