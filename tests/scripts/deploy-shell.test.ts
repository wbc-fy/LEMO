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
  composeJson: composeJsonOverride,
}: {
  env?: Record<string, string>;
  script: string;
  fakeDocker?: string;
  fakeCurl?: string;
  compose?: string;
  composeJson?: Record<string, unknown>;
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
        environment: {
          WORKER_PASSWORD_FILE: "/run/lemo-worker/password",
          LEMO_SECURITY_STRICT: env.LEMO_SECURITY_STRICT ?? "1",
          LEMO_ALLOW_DEMO: env.LEMO_ALLOW_DEMO ?? "0",
          LEMO_RATE_LIMITS_ENABLED: env.LEMO_RATE_LIMITS_ENABLED ?? "1",
          ADMIN_USER_ID: env.ADMIN_USER_ID ?? "admin0000000001",
          TURNSTILE_SECRET: env.TURNSTILE_SECRET ?? "real-turnstile-secret",
        },
      },
      web: {
        ports: [{ host_ip: hostBind, target: 3000, published: webPort }],
        environment: {
          LEMO_PB_SERVER_URL: "http://pocketbase:8090",
          LEMO_SECURITY_STRICT: env.LEMO_SECURITY_STRICT ?? "1",
          TURNSTILE_SECRET: env.TURNSTILE_SECRET ?? "real-turnstile-secret",
        },
      },
    },
  };
  fs.writeFileSync(path.join(dir, "compose.json"), JSON.stringify(composeJsonOverride ?? composeJson));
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
    '    *"port web 3000"*)',
    '      if [ -n "${FAKE_NO_CONTAINER:-}" ]; then echo "no container" >&2; exit 1; fi',
    '      HB=$(sed -n "s/^HOST_BIND=//p" .env); WEB=$(sed -n "s/^WEB_PORT=//p" .env);',
    '      [ -n "$HB" ] || HB=127.0.0.1; [ -n "$WEB" ] || WEB=3000;',
    '      printf "%s:%s\n" "$HB" "$WEB" ;;',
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
  LEMO_SECURITY_STRICT: "1",
  LEMO_ALLOW_DEMO: "0",
  TURNSTILE_SECRET: "real-turnstile-secret",
  LEMO_RATE_LIMITS_ENABLED: "1",
  ADMIN_USER_ID: "admin0000000001",
  LEMO_ADMIN_ALLOW_IPS: "127.0.0.1",
  LEMO_BACKUP_ACL_VERIFIED: "1",
  NEXT_PUBLIC_LEMO_DEMO_PASSWORD: "",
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

  /* Windows 本地：deploy.mjs 用 spawnSync("ssh", {shell:false})，libuv 会命中系统
     OpenSSH 的 ssh.exe 而非 PATH 前缀里的假 ssh；CI（Linux）是权威。 */
  it.skipIf(process.platform === "win32")("配置失败 → exit 91（不是 SSH 失败）", () => {
    const r = runDeploy("config-fail");
    expect(r.status).toBe(DEPLOY_EXIT.config);
    expect(r.stdout).toContain("服务器端配置体检未通过");
  });

  it("SSH 通道失败（缺 __SSH_OK__）→ exit 2，且不误判为配置失败", () => {
    const r = runDeploy("no-marker");
    expect(r.status).toBe(DEPLOY_EXIT.ssh);
    expect(r.stdout).toContain("通道失败");
  });

  it.skipIf(process.platform === "win32")("体检通过 → --preflight-only 直接 exit 0，不进入构建", () => {
    const r = runDeploy("ok");
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("PREFLIGHT_ONLY=ok");
  });
});

describe.skipIf(!hasSh)("部署边界：AI 默认基址 / compose 结构化端口 / 参数组合", () => {
  it("AI 启用且基址留空 → 视为官方 https 默认，通过", () => {
    const r = runScript({ env: { ...goodEnv, LEMO_AGENT_ENABLED: "true", LEMO_AI_API_KEY: "k" }, script: buildServerPreflight() });
    expect(r.stdout).toMatch(/PASS\s+AI 基址为 https（留空=官方默认）/);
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

  it("compose 退出码非 0 → 体检失败", () => {
    const r = runScript({ env: goodEnv, script: buildServerPreflight(), fakeDocker: 'echo "boom" >&2; exit 3\n' });
    expect(r.status).toBe(DEPLOY_EXIT.config);
    expect(r.stdout).toMatch(/FAIL\s+compose 配置可解析/);
  });

  it("冲突参数被拒绝（--preflight-only 组合 / --skip-preflight + --init）", () => {
    const runFlags = (flags: string[]) =>
      spawnSync(process.execPath, [path.join(root, "scripts", "deploy.mjs"), "--host", "fake@example", ...flags], {
        cwd: root, encoding: "utf8", timeout: 30000,
      });
    expect(runFlags(["--preflight-only", "--skip-preflight"]).status).toBe(DEPLOY_EXIT.ssh);
    expect(runFlags(["--preflight-only", "--init"]).status).toBe(DEPLOY_EXIT.ssh);
    expect(runFlags(["--skip-preflight", "--init"]).status).toBe(DEPLOY_EXIT.ssh);
  });
});

/** 直接跑一段 shell（带自定义 compose.json / docker / curl） */
function runShell({ env = {}, script, composeJson, fakeDocker, fakeCurl = "exit 7\n", noContainer = false }: {
  env?: Record<string, string>;
  script: string;
  composeJson?: unknown;
  fakeDocker?: string;
  fakeCurl?: string;
  noContainer?: boolean;
}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lemo-port-case-"));
  const bin = path.join(dir, "bin");
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(dir, ".env"), Object.entries(env).map(([k, v]) => k + "=" + v).join("\n") + "\n");
  if (composeJson !== undefined) fs.writeFileSync(path.join(dir, "compose.json"), JSON.stringify(composeJson));
  const docker = fakeDocker ?? [
    'if [ "$1" = "compose" ]; then',
    '  case "$*" in',
    '    *"--services"*) printf "pocketbase\\nweb\\n" ;;',
    '    *"config --format json"*) cat ./compose.json ;;',
    '    *"port pocketbase 8090"*) ' + (noContainer ? 'echo "no container" >&2; exit 1' : 'HB=$(sed -n "s/^HOST_BIND=//p" .env); PB=$(sed -n "s/^PB_PORT=//p" .env); [ -n "$HB" ] || HB=127.0.0.1; [ -n "$PB" ] || PB=8090; printf "%s:%s\\n" "$HB" "$PB"') + ' ;;',
    '    *"port web 3000"*) ' + (noContainer ? 'echo "no container" >&2; exit 1' : 'HB=$(sed -n "s/^HOST_BIND=//p" .env); WEB=$(sed -n "s/^WEB_PORT=//p" .env); [ -n "$HB" ] || HB=127.0.0.1; [ -n "$WEB" ] || WEB=3000; printf "%s:%s\\n" "$HB" "$WEB"') + ' ;;',
    '    *) printf "" ;;',
    '  esac',
    'fi',
  ].join("\n") + "\n";
  fs.writeFileSync(path.join(bin, "docker"), "#!/bin/sh\n" + docker);
  fs.writeFileSync(path.join(bin, "curl"), "#!/bin/sh\n" + fakeCurl);
  fs.chmodSync(path.join(bin, "docker"), 0o755);
  fs.chmodSync(path.join(bin, "curl"), 0o755);
  const file = path.join(dir, "run.sh");
  fs.writeFileSync(file, "#!/bin/sh\n" + script + "\n");
  const r = spawnSync("bash", [file], {
    cwd: dir, encoding: "utf8",
    env: { ...process.env, PATH: bin + path.delimiter + process.env.PATH, HOME: dir },
  });
  return { status: r.status, stdout: (r.stdout || "") + (r.stderr || "") };
}

const securityEnv = {
  LEMO_SECURITY_STRICT: "1",
  LEMO_ALLOW_DEMO: "0",
  LEMO_RATE_LIMITS_ENABLED: "1",
  ADMIN_USER_ID: "admin0000000001",
  TURNSTILE_SECRET: "real-turnstile-secret",
};
const goodComposeJson = (over: Record<string, unknown> = {}) => ({
  services: {
    pocketbase: { ports: [{ host_ip: "127.0.0.1", target: 8090, published: "8090" }], environment: { ...securityEnv, WORKER_PASSWORD_FILE: "/run/lemo-worker/password" } },
    web: { ports: [{ host_ip: "127.0.0.1", target: 3000, published: "3000" }], environment: { ...securityEnv, LEMO_PB_SERVER_URL: "http://pocketbase:8090" } },
    caddy: { environment: { LEMO_ADMIN_ALLOW_IPS: "127.0.0.1" } },
    backup: { environment: { LEMO_BACKUP_ACL_VERIFIED: "1", OSS_BACKUP_AK: "bak", OSS_BACKUP_SK: "bsk", OSS_BUCKET: "backup-bucket" } },
    ...over,
  },
});

describe.skipIf(!hasSh)("compose 结构化端口校验（真实 JSON 语义）", () => {
  it("合法但 published 与 PB_PORT 不一致（端口漂移）→ FAIL", () => {
    const r = runShell({
      env: { ...goodEnv, PB_PORT: "18090" },
      composeJson: goodComposeJson({
        pocketbase: { ports: [{ host_ip: "127.0.0.1", target: 8090, published: "9090" }], environment: {} },
      }),
      script: buildServerPreflight(),
    });
    expect(r.status).toBe(DEPLOY_EXIT.config);
    expect(r.stdout).toMatch(/FAIL\s+compose 真实 ports/);
    expect(r.stdout).toContain("published=9090!=18090");
  });

  it("trusted 缺失 host_ip → FAIL（不允许空值放行）", () => {
    const r = runShell({
      env: { ...goodEnv },
      composeJson: goodComposeJson({
        pocketbase: { ports: [{ target: 8090, published: "8090" }], environment: {} },
      }),
      script: buildServerPreflight(),
    });
    expect(r.status).toBe(DEPLOY_EXIT.config);
    expect(r.stdout).toContain("host_ip-missing");
  });

  it("正常回环映射 + 不同 target 的额外映射且缺 host_ip → FAIL（缺 host_ip 不得放行）", () => {
    const r = runShell({
      env: { ...goodEnv },
      composeJson: goodComposeJson({
        pocketbase: {
          ports: [
            { host_ip: "127.0.0.1", target: 8090, published: "8090" },
            { target: 9000, published: "9000" },
          ],
          environment: {},
        },
      }),
      script: buildServerPreflight(),
    });
    expect(r.status).toBe(DEPLOY_EXIT.config);
    expect(r.stdout).toMatch(/FAIL\s+compose 真实 ports/);
    expect(r.stdout).toContain("extra-map target=9000");
  });

  it("同一端口存在额外公网映射（0.0.0.0）→ FAIL", () => {
    const r = runShell({
      env: { ...goodEnv },
      composeJson: goodComposeJson({
        pocketbase: {
          ports: [
            { host_ip: "127.0.0.1", target: 8090, published: "8090" },
            { host_ip: "0.0.0.0", target: 8090, published: "8091" },
          ],
          environment: {},
        },
      }),
      script: buildServerPreflight(),
    });
    expect(r.status).toBe(DEPLOY_EXIT.config);
    /* 同 target 的第二个公网映射会被逐条检查出来（host_ip=0.0.0.0），
       不同 target 的额外映射则报 extra-map；两种都算拒绝 */
    expect(r.stdout).toMatch(/host_ip=0\.0\.0\.0|extra-map/);
  });

  it("自定义宿主端口一致 → PASS", () => {
    const r = runShell({
      env: { ...goodEnv, PB_PORT: "18090", WEB_PORT: "13000" },
      composeJson: {
        services: {
          pocketbase: { ports: [{ host_ip: "127.0.0.1", target: 8090, published: "18090" }], environment: { ...securityEnv } },
          web: { ports: [{ host_ip: "127.0.0.1", target: 3000, published: "13000" }], environment: { ...securityEnv } },
        },
      },
      script: buildServerPreflight(),
    });
    expect(r.stdout).toMatch(/PASS\s+compose 真实 ports/);
    expect(r.status).toBe(0);
  });

  /* ---- 2026-12-07 复审 P1：白名单不再只盯 pb/web ---- */
  it("proxy 反代只开 80/443 → PASS", () => {
    const r = runShell({
      env: { ...goodEnv, COMPOSE_PROFILES: "proxy" },
      composeJson: goodComposeJson({
        caddy: {
          ports: [{ target: 80, published: "80" }, { target: 443, published: "443" }],
          environment: { LEMO_ADMIN_ALLOW_IPS: "127.0.0.1" },
        },
      }),
      script: buildServerPreflight(),
    });
    expect(r.stdout).toMatch(/PASS\s+compose 真实 ports/);
    expect(r.status).toBe(0);
  });

  it("反代多开 8080 → FAIL（extra-map）", () => {
    const r = runShell({
      env: { ...goodEnv, COMPOSE_PROFILES: "proxy" },
      composeJson: goodComposeJson({
        caddy: { ports: [{ target: 80, published: "80" }, { target: 443, published: "443" }, { target: 8080, published: "8080" }] },
      }),
      script: buildServerPreflight(),
    });
    expect(r.status).toBe(DEPLOY_EXIT.config);
    expect(r.stdout).toContain("caddy:extra-map target=8080");
  });

  it("反代漏掉 443 → FAIL（target-443-missing）", () => {
    const r = runShell({
      env: { ...goodEnv, COMPOSE_PROFILES: "proxy" },
      composeJson: goodComposeJson({ caddy: { ports: [{ target: 80, published: "80" }] } }),
      script: buildServerPreflight(),
    });
    expect(r.status).toBe(DEPLOY_EXIT.config);
    expect(r.stdout).toContain("caddy:target-443-missing");
  });

  it("worker 发布了宿主端口 → FAIL（零端口服务）", () => {
    const r = runShell({
      env: { ...goodEnv, COMPOSE_PROFILES: "worker" },
      composeJson: goodComposeJson({ worker: { ports: [{ target: 9300, published: "9300" }] } }),
      script: buildServerPreflight(),
    });
    expect(r.status).toBe(DEPLOY_EXIT.config);
    expect(r.stdout).toContain("worker:extra-map target=9300");
  });

  it("未知服务（redis）→ FAIL（白名单外一律拒绝）", () => {
    const r = runShell({
      env: goodEnv,
      composeJson: goodComposeJson({ redis: { ports: [{ target: 6379, published: "6379" }] } }),
      script: buildServerPreflight(),
    });
    expect(r.status).toBe(DEPLOY_EXIT.config);
    expect(r.stdout).toContain("redis:unknown-service");
  });

  it("network_mode: host → FAIL（换网络模式绕过端口审查）", () => {
    const r = runShell({
      env: goodEnv,
      composeJson: goodComposeJson({ web: { network_mode: "host", ports: [], environment: {} } }),
      script: buildServerPreflight(),
    });
    expect(r.status).toBe(DEPLOY_EXIT.config);
    expect(r.stdout).toContain("web:network_mode=host");
    expect(r.stdout).toContain("web:target-3000-missing");
  });

  /* ---- 2026-12-07 复审 P0：必需服务存在性 + 端口协议 ---- */
  it("缺 PocketBase 服务 → FAIL（missing-service，不能静默跳过）", () => {
    const r = runShell({
      env: goodEnv,
      composeJson: {
        services: {
          web: { ports: [{ host_ip: "127.0.0.1", target: 3000, published: "3000", protocol: "tcp" }], environment: {} },
        },
      },
      script: buildServerPreflight(),
    });
    expect(r.status).toBe(DEPLOY_EXIT.config);
    expect(r.stdout).toContain("pocketbase:missing-service");
  });

  it("缺 Web 服务 → FAIL（missing-service，防止只验 PB）", () => {
    const r = runShell({
      env: goodEnv,
      composeJson: {
        services: {
          pocketbase: { ports: [{ host_ip: "127.0.0.1", target: 8090, published: "8090", protocol: "tcp" }], environment: {} },
        },
      },
      script: buildServerPreflight(),
    });
    expect(r.status).toBe(DEPLOY_EXIT.config);
    expect(r.stdout).toContain("web:missing-service");
  });

  it("PocketBase 端口协议 udp → FAIL（只接受 tcp）", () => {
    const r = runShell({
      env: goodEnv,
      composeJson: goodComposeJson({
        pocketbase: {
          ports: [{ host_ip: "127.0.0.1", target: 8090, published: "8090", protocol: "udp" }],
          environment: {},
        },
      }),
      script: buildServerPreflight(),
    });
    expect(r.status).toBe(DEPLOY_EXIT.config);
    expect(r.stdout).toContain("pocketbase:protocol=udp");
  });

  /* ---- PR #101：compose 解析后的安全配置与 .env 保持一致 ---- */
  it("compose 解析后 LEMO_SECURITY_STRICT 不一致 → FAIL（不只看 .env 原文）", () => {
    const r = runShell({
      env: goodEnv,
      composeJson: goodComposeJson({
        pocketbase: {
          ports: [{ host_ip: "127.0.0.1", target: 8090, published: "8090" }],
          environment: { ...securityEnv, LEMO_SECURITY_STRICT: "0" },
        },
      }),
      script: buildServerPreflight(),
    });
    expect(r.status).toBe(DEPLOY_EXIT.config);
    expect(r.stdout).toContain("pocketbase:security-strict");
  });

  it("R-12 复审：生产设置了 LEMO_LIMIT_WINDOW_SCALE → FAIL（测试专用窗口缩放不得上生产）", () => {
    const r = runShell({
      env: goodEnv,
      composeJson: goodComposeJson({
        pocketbase: {
          ports: [{ host_ip: "127.0.0.1", target: 8090, published: "8090" }],
          environment: { ...securityEnv, LEMO_LIMIT_WINDOW_SCALE: "30" },
        },
      }),
      script: buildServerPreflight(),
    });
    expect(r.status).toBe(DEPLOY_EXIT.config);
    expect(r.stdout).toContain("pocketbase:limit-window-scale");
  });

  /* 回归：backup 容器消费的是 RCLONE_CONFIG_OSS_* 命名，预检必须认它，
     否则"配置齐全但永远 FAIL"会把发版锁死（2026-12-08 生产部署实测）。 */
  it("backup 用 rclone 命名暴露凭据 → 通过（不再误判 backup:verified）", () => {
    const r = runShell({
      env: goodEnv,
      composeJson: goodComposeJson({
        backup: {
          environment: {
            LEMO_BACKUP_ACL_VERIFIED: "1",
            OSS_BUCKET: "backup-bucket",
            RCLONE_CONFIG_OSS_ACCESS_KEY_ID: "bak",
            RCLONE_CONFIG_OSS_SECRET_ACCESS_KEY: "bsk",
          },
        },
      }),
      script: buildServerPreflight(),
    });
    expect(r.stdout).not.toContain("backup:verified");
  });

  it("backup 凭据是占位符 → 仍 FAIL", () => {
    const r = runShell({
      env: goodEnv,
      composeJson: goodComposeJson({
        backup: {
          environment: {
            LEMO_BACKUP_ACL_VERIFIED: "1",
            OSS_BUCKET: "backup-bucket",
            RCLONE_CONFIG_OSS_ACCESS_KEY_ID: "<your-ak>",
            RCLONE_CONFIG_OSS_SECRET_ACCESS_KEY: "bsk",
          },
        },
      }),
      script: buildServerPreflight(),
    });
    expect(r.status).toBe(DEPLOY_EXIT.config);
    expect(r.stdout).toContain("backup:verified");
  });
});

describe.skipIf(!hasSh)("部署后验收（真实 buildHealthCheck 组合：健康检查 + 端口复核）", () => {
  const healthyCurl = 'case "$*" in *api/health*) printf \'{"code":200,"message":"API is healthy."}\' ;; *-w*) printf \'200\' ;; esac\n';
  const runner = (opts: { noContainer?: boolean; env?: Record<string, string>; dockerOverride?: string }) =>
    runShell({
      env: opts.env ?? { PB_PORT: "8090", WEB_PORT: "3000", HOST_BIND: "127.0.0.1" },
      composeJson: goodComposeJson(),
      script: "GATE_FAIL=0\n" + buildHealthCheck() + '\necho "GATE_FAIL=$GATE_FAIL"',
      fakeCurl: healthyCurl,
      noContainer: opts.noContainer,
      fakeDocker: opts.dockerOverride,
    });

  it("成功场景：不出现 pf: not found，GATE_FAIL=0", () => {
    const r = runner({});
    expect(r.stdout).not.toContain("pf: not found");
    expect(r.stdout).toContain("GATE_FAIL=0");
    expect(r.stdout).toMatch(/✓ 部署后 PocketBase 映射/);
  });

  it("真实端口漂移（映射到 127.0.0.1:9090）→ GATE_FAIL=1", () => {
    const r = runner({
      dockerOverride: 'if [ "$1" = "compose" ]; then case "$*" in *"--services"*) printf "pocketbase\\nweb\\n" ;; *"config --format json"*) cat ./compose.json ;; *"port pocketbase 8090"*) printf "127.0.0.1:9090\\n" ;; esac; fi\n',
    });
    expect(r.stdout).toContain("GATE_FAIL=1");
    expect(r.stdout).toMatch(/✗ 部署后 PocketBase 映射/);
  });

  it("容器不存在（compose port 失败）→ GATE_FAIL=1", () => {
    const r = runner({ noContainer: true });
    expect(r.stdout).toContain("GATE_FAIL=1");
    expect(r.stdout).toMatch(/✗ 部署后可查询 PocketBase 映射/);
  });

  it("web 端口漂移（映射到 127.0.0.1:3999）→ GATE_FAIL=1（复审 P1：不再只查 PB）", () => {
    const r = runner({
      dockerOverride:
        'if [ "$1" = "compose" ]; then case "$*" in *"--services"*) printf "pocketbase\\nweb\\n" ;; *"config --format json"*) cat ./compose.json ;; *"port pocketbase 8090"*) printf "127.0.0.1:8090\\n" ;; *"port web 3000"*) printf "127.0.0.1:3999\\n" ;; esac; fi\n',
    });
    expect(r.stdout).toMatch(/✓ 部署后 PocketBase 映射/);
    expect(r.stdout).toMatch(/✗ 部署后 Web 映射/);
    expect(r.stdout).toContain("GATE_FAIL=1");
  });
});
