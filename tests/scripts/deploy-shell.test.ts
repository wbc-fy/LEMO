import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildHealthCheck, buildServerPreflight, wrapRemote, SSH_OK, DEPLOY_EXIT } from "../../scripts/lib/deploy-checks.mjs";

/**
 * 真实执行生成的 shell（#92 紧急修复）：
 * 不只是断言字符串，而是把脚本写成文件、用 fake `docker`/`curl` 入口真的跑一遍，
 * 覆盖：零匹配计数、compose 查询失败、公网直连、备份默认桶、AI 配置、
 * 健康检查契约（含端口读取）。
 */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function shAvailable() {
  const r = spawnSync(process.platform === "win32" ? "bash" : "sh", ["-c", "echo ok"], { encoding: "utf8" });
  return r.status === 0 && (r.stdout || "").trim() === "ok";
}

const hasSh = shAvailable();

/** 在临时目录里准备 .env + fake 命令，然后真实执行一段 shell */
function runScript({
  env = {},
  script,
  fakeDocker = "",
  fakeCurl = "",
  compose = "services:\n  pocketbase:\n  web:\n  backup:\n",
}: {
  env?: Record<string, string>;
  script: string;
  fakeDocker?: string;
  fakeCurl?: string;
  compose?: string;
}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lemo-deploy-shell-"));
  const bin = path.join(dir, "bin");
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(dir, ".env"), Object.entries(env).map(([k, v]) => `${k}=${v}`).join("\n") + "\n");
  /* 结构化 JSON：真实 `docker compose config --format json` 的形状（host_ip/target/published + 已解析 env） */
  const pbPort = env.PB_PORT || "8090";
  const webPort = env.WEB_PORT || "3000";
  const hostBind = env.HOST_BIND || "127.0.0.1";
  const composeJson = {
    services: {
      pocketbase: {
        ports: [{ host_ip: hostBind, target: 8090, published: pbPort }],
        environment: { WORKER_PASSWORD_FILE: "/run/lemo-worker/password" },
      },
      web: {
        ports: [{ host_ip: hostBind, target: 3000, published: webPort }],
        environment: { LEMO_PB_SERVER_URL: "http://pocketbase:8090" },
      },
    },
  };
  fs.writeFileSync(path.join(dir, "compose.json"), JSON.stringify(composeJson));
  fs.writeFileSync(path.join(dir, "docker-compose.yml"), compose);
  /* 真实 Docker CLI 语义：compose config 支持 --format json；compose port 第二参是容器内部端口 */
  const defaultDocker = [
    'if [ "$1" = "compose" ]; then',
    '  if [ -n "${FAKE_COMPOSE_FAIL:-}" ]; then echo "compose error" >&2; exit 3; fi',
    '  case "$*" in',
    '    *"--services"*) printf "pocketbase\nweb\nbackup\n" ;;',
    '    *"config --format json"*) cat ./compose.json ;;',
    '    *"port pocketbase 8090"*)',
    '      if [ -n "${FAKE_NO_CONTAINER:-}" ]; then echo "no container" >&2; exit 1; fi',
    '      HB=$(sed -n "s/^HOST_BIND=//p" .env); PB=$(sed -n "s/^PB_PORT=//p" .env);',
    '      [ -n "$HB" ] || HB=127.0.0.1; [ -n "$PB" ] || PB=8090;',
    '      printf "%s:%s\n" "$HB" "$PB" ;;',
    '    *) printf "services:\n  pocketbase:\n  web:\n" ;;',
    '  esac',
    'fi',
  ].join("\n") + "\n";
fs.writeFileSync(path.join(bin, "docker"), "#!/bin/sh\n" + (fakeDocker || defaultDocker));
  fs.writeFileSync(path.join(bin, "curl"), "#!/bin/sh\n" + (fakeCurl || "exit 7\n"));
  fs.chmodSync(path.join(bin, "docker"), 0o755);
  fs.chmodSync(path.join(bin, "curl"), 0o755);
  const file = path.join(dir, "run.sh");
  fs.writeFileSync(file, "#!/bin/sh\n" + script + "\n");
  const r = spawnSync(process.platform === "win32" ? "bash" : "sh", [file], {
    cwd: dir,
    encoding: "utf8",
    env: { ...process.env, PATH: bin + path.delimiter + process.env.PATH, HOME: dir },
  });
  return { status: r.status, stdout: r.stdout || "", stderr: r.stderr || "", dir };
}

const goodEnv = {
  NEXT_PUBLIC_POCKETBASE_URL: "https://api.lemo.example",
  NEXT_PUBLIC_LEMO_BACKEND: "pocketbase",
  SUPERUSER_PASSWORD: "s3cure-superuser-password",
  LEMO_INTERNAL_SECRET: "0123456789abcdef0123456789abcdef",
  HOST_BIND: "127.0.0.1",
  OSS_BACKUP_AK: "bak",
  OSS_BACKUP_SK: "bsk",
};

describe.skipIf(!hasSh)("服务器端体检脚本（真实 shell 执行）", () => {
  it("完整配置 → exit 0，且标记 ok（零匹配计数不出现两个 0）", () => {
    const r = runScript({ env: goodEnv, script: buildServerPreflight() });
    expect(r.stdout).toContain("无故障注入变量残留");
    expect(r.stdout).not.toMatch(/FAIL\s+无故障注入变量残留/);
    expect(r.stdout).toContain("PREFLIGHT_FAIL=0");
    expect(r.stdout).toContain("DEPLOY_PREFLIGHT=ok");
    expect(r.status).toBe(0);
    /* 计数必须是单个 0，而不是 "0\n0" */
    expect(r.stdout.match(/无故障注入变量残留/g)?.length).toBe(1);
  });

  it("缺备份凭据 / 明文 http / PB 直接暴露 → exit 91 且逐项 FAIL", () => {
    const r = runScript({
      env: { ...goodEnv, NEXT_PUBLIC_POCKETBASE_URL: "http://203.0.113.10:8090", HOST_BIND: "0.0.0.0", OSS_BACKUP_AK: "", OSS_BACKUP_SK: "" },
      script: buildServerPreflight(),
    });
    expect(r.status).toBe(DEPLOY_EXIT.config);
    expect(r.stdout).toContain("DEPLOY_PREFLIGHT=fail");
    expect(r.stdout).toMatch(/FAIL\s+数据面使用 https/);
    expect(r.stdout).toMatch(/FAIL\s+PB 端口未直接公网暴露/);
    expect(r.stdout).toMatch(/FAIL\s+备份异地凭据完整/);
  });

  it("compose 查询失败 → 体检失败（不能当成没有服务）", () => {
    const r = runScript({ env: goodEnv, script: buildServerPreflight(), fakeDocker: "exit 1\n" });
    expect(r.status).toBe(DEPLOY_EXIT.config);
    expect(r.stdout).toMatch(/FAIL\s+compose 配置可解析/);
  });

  it("AI 启用但没有 Key → FAIL；未启用则不提这一项", () => {
    const on = runScript({ env: { ...goodEnv, LEMO_AGENT_ENABLED: "true" }, script: buildServerPreflight() });
    expect(on.stdout).toMatch(/FAIL\s+AI 通道已配置密钥/);

    const off = runScript({ env: goodEnv, script: buildServerPreflight() });
    expect(off.stdout).not.toContain("AI 通道已配置密钥");
  });

  it("备份桶可用 compose 默认值（.env 不写 OSS_BUCKET 也算通过）", () => {
    const r = runScript({ env: goodEnv, script: buildServerPreflight() });
    expect(r.stdout).toMatch(/PASS\s+备份异地凭据完整/);
    expect(r.stdout).toContain("bucket=lemo-backup-hb2");
  });

  it("远程包装命令带 __SSH_OK__，可直接被 sshOnce 判定", () => {
    const r = runScript({ env: goodEnv, script: wrapRemote(buildServerPreflight()) });
    expect(r.stdout).toContain(SSH_OK);
  });
});

describe.skipIf(!hasSh)("HTTP 健康检查片段（真实 shell + fake curl）", () => {
  it("PB 契约达标 + 首页 200 → 不置 GATE_FAIL", { timeout: 120000 }, () => {
    const r = runScript({
      env: { PB_PORT: "18090", WEB_PORT: "13000" },
      script: "GATE_FAIL=0\n" + buildHealthCheck() + '\necho "GATE_FAIL=$GATE_FAIL"',
      fakeCurl: `case "$*" in
  *api/health*) printf '{"code":200,"message":"API is healthy.","data":{}}' ;;
  *-w*) printf '200' ;;
esac
`,
    });
    expect(r.stdout).toContain("✓ PB http://127.0.0.1:18090/api/health");
    expect(r.stdout).toContain("✓ Web http://127.0.0.1:13000/ HTTP 200");
    expect(r.stdout).toContain("GATE_FAIL=0");
    expect(r.stdout).toContain("127.0.0.1:18090/api/health");
    expect(r.stdout).toContain("127.0.0.1:13000/");
  });

  it("PB 返回非契约内容 → GATE_FAIL=1（不误报健康）", { timeout: 120000 }, () => {
    const r = runScript({
      env: {},
      script: "GATE_FAIL=0\n" + buildHealthCheck() + '\necho "GATE_FAIL=$GATE_FAIL"',
      fakeCurl: `case "$*" in
  *api/health*) printf '{"code":503,"message":"unavailable"}' ;;
  *-w*) printf '502' ;;
esac
`,
    });
    expect(r.stdout).toContain("GATE_FAIL=1");
    expect(r.stdout).toContain("127.0.0.1:8090/api/health");
    expect(r.stdout).toContain("127.0.0.1:3000/");
  });
});

describe.skipIf(!hasSh)("deploy 控制流（fake ssh，真实执行）", () => {
  /** 用 fake ssh 驱动 deploy.mjs，验证退出码与协议判定 */
  function runDeploy(mode: "ok" | "config-fail" | "no-marker") {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lemo-deploy-flow-"));
    const bin = path.join(dir, "bin");
    fs.mkdirSync(bin, { recursive: true });
    const ssh = path.join(bin, "ssh");
    const body = {
      ok: 'printf "  PASS  x\\nPREFLIGHT_FAIL=0\\nPREFLIGHT_TOTAL=1\\nDEPLOY_PREFLIGHT=ok\\n__SSH_OK__\\n"',
      "config-fail": 'printf "  FAIL  x\\nPREFLIGHT_FAIL=1\\nPREFLIGHT_TOTAL=1\\nDEPLOY_PREFLIGHT=fail\\n__SSH_OK__\\n"',
      "no-marker": 'printf "  PASS  x\\nPREFLIGHT_FAIL=0\\nPREFLIGHT_TOTAL=1\\nDEPLOY_PREFLIGHT=ok\\n"',
    }[mode];
    fs.writeFileSync(ssh, "#!/bin/sh\n" + body + "\n");
    fs.chmodSync(ssh, 0o755);
    const r = spawnSync(process.execPath, [path.join(root, "scripts", "deploy.mjs"), "--host", "fake@example", "--preflight-only", "--dir", dir], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, PATH: bin + path.delimiter + process.env.PATH },
      timeout: 60000,
    });
    return { status: r.status, stdout: (r.stdout || "") + (r.stderr || "") };
  }

  it("配置失败 → exit 91（不是 SSH 失败）", () => {
    const r = runDeploy("config-fail");
    expect(r.status).toBe(DEPLOY_EXIT.config);
    expect(r.stdout).toContain("服务器端配置体检未通过");
  });

  it("SSH 通道失败（缺 __SSH_OK__）→ exit 2，且不误判为配置失败", () => {
    const r = runDeploy("no-marker");
    expect(r.status).toBe(DEPLOY_EXIT.ssh);
    expect(r.stdout).toContain("通道失败");
  });

  it("体检通过 → --preflight-only 直接 exit 0，不进入构建", () => {
    const r = runDeploy("ok");
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("PREFLIGHT_ONLY=ok");
  });
});

describe.skipIf(!hasSh)("部署边界：AI 默认基址 / compose 结构化端口 / 参数组合", () => {
  it("AI 启用且基址留空 → 视为官方 https 默认，通过", () => {
    const r = runScript({ env: { ...goodEnv, LEMO_AGENT_ENABLED: "true", LEMO_AI_API_KEY: "k" }, script: buildServerPreflight() });
    expect(r.stdout).toMatch(/PASS\s+AI 基址为 https（留空=官方默认）/);
    expect(r.stdout).toContain("DEPLOY_PREFLIGHT=ok");
    expect(r.status).toBe(0);
  });

  it("AI 基址写成 http → FAIL", () => {
    const r = runScript({
      env: { ...goodEnv, LEMO_AGENT_ENABLED: "true", LEMO_AI_API_KEY: "k", LEMO_AI_BASE_URL: "http://api.example" },
      script: buildServerPreflight(),
    });
    expect(r.status).toBe(DEPLOY_EXIT.config);
    expect(r.stdout).toMatch(/FAIL\s+AI 基址为 https/);
  });

  it("compose 退出码非 0 → 体检失败（不能当没有服务）", () => {
    const r = runScript({ env: goodEnv, script: buildServerPreflight(), fakeDocker: 'echo "boom" >&2; exit 3\n' });
    expect(r.status).toBe(DEPLOY_EXIT.config);
    expect(r.stdout).toMatch(/FAIL\s+compose 配置可解析/);
  });

  it("pocketbase 的 published 与 PB_PORT 不一致 → FAIL（只认端口映射，不认整份 YAML）", () => {
    const r = runScript({ env: { ...goodEnv, PB_PORT: "18090" }, script: buildServerPreflight() });
    /* fake docker 会按 .env 输出 published=18090（一致）；这里改用固定 8090 的 fake 校验不一致分支 */
    expect(r.stdout).toMatch(/PB 端口映射与 HOST_BIND 一致/);
    const bad = runScript({
      env: { ...goodEnv, PB_PORT: "18090" },
      script: buildServerPreflight(),
      fakeDocker: 'if [ "$1" = "compose" ]; then case "$*" in *"--services"*) printf "pocketbase\\nweb\\n" ;; *) printf "services:\\n  pocketbase:\\n    ports:\\n      - host_ip: 127.0.0.1\\n        published: \\"8090\\"\\n" ;; esac; fi\n',
    });
    expect(bad.stdout).toMatch(/FAIL\s+PB 端口映射与 HOST_BIND 一致/);
  });

  it("冲突参数被拒绝（--preflight-only 组合 / --skip-preflight + --init）", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lemo-deploy-flags-"));
    const runFlags = (flags: string[]) =>
      spawnSync(process.execPath, [path.join(root, "scripts", "deploy.mjs"), "--host", "fake@example", ...flags], {
        cwd: root, encoding: "utf8", timeout: 30000,
      });
    const a = runFlags(["--preflight-only", "--skip-preflight"]);
    expect(a.status).toBe(DEPLOY_EXIT.ssh);
    const b = runFlags(["--preflight-only", "--init"]);
    expect(b.status).toBe(DEPLOY_EXIT.ssh);
    const c = runFlags(["--skip-preflight", "--init"]);
    expect(c.status).toBe(DEPLOY_EXIT.ssh);
    void dir;
  });
});
