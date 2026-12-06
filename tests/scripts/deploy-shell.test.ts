import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildHealthCheck, buildServerPreflight, wrapRemote, SSH_OK, DEPLOY_EXIT } from "../../scripts/lib/deploy-checks.mjs";

/**
 * 鐪熷疄鎵ц鐢熸垚鐨?shell锛?92 绱ф€ヤ慨澶嶏級锛?
 * 涓嶅彧鏄柇瑷€瀛楃涓诧紝鑰屾槸鎶婅剼鏈啓鎴愭枃浠躲€佺敤 fake `docker`/`curl` 鍏ュ彛鐪熺殑璺戜竴閬嶏紝
 * 瑕嗙洊锛氶浂鍖归厤璁℃暟銆乧ompose 鏌ヨ澶辫触銆佸叕缃戠洿杩炪€佸浠介粯璁ゆ《銆丄I 閰嶇疆銆?
 * 鍋ュ悍妫€鏌ュ绾︼紙鍚鍙ｈ鍙栵級銆?
 */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function shAvailable() {
  const r = spawnSync(process.platform === "win32" ? "bash" : "sh", ["-c", "echo ok"], { encoding: "utf8" });
  return r.status === 0 && (r.stdout || "").trim() === "ok";
}

const hasSh = shAvailable();

/** 鍦ㄤ复鏃剁洰褰曢噷鍑嗗 .env + fake 鍛戒护锛岀劧鍚庣湡瀹炴墽琛屼竴娈?shell */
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
  /* 缁撴瀯鍖?JSON锛氱湡瀹?`docker compose config --format json` 鐨勫舰鐘讹紙host_ip/target/published + 宸茶В鏋?env锛?*/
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
  fs.writeFileSync(path.join(dir, "compose.json"), JSON.stringify(composeJson));
  fs.writeFileSync(path.join(dir, "docker-compose.yml"), compose);
  /* 鐪熷疄 Docker CLI 璇箟锛歝ompose config 鏀寔 --format json锛沜ompose port 绗簩鍙傛槸瀹瑰櫒鍐呴儴绔彛 */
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
};

describe.skipIf(!hasSh)("鏈嶅姟鍣ㄧ浣撴鑴氭湰锛堢湡瀹?shell 鎵ц锛?, () => {
  it("瀹屾暣閰嶇疆 鈫?exit 0锛屼笖鏍囪 ok锛堥浂鍖归厤璁℃暟涓嶅嚭鐜颁袱涓?0锛?, () => {
    const r = runScript({ env: goodEnv, script: buildServerPreflight() });
    expect(r.stdout).toContain("鏃犳晠闅滄敞鍏ュ彉閲忔畫鐣?);
    expect(r.stdout).not.toMatch(/FAIL\s+鏃犳晠闅滄敞鍏ュ彉閲忔畫鐣?);
    expect(r.stdout).toContain("PREFLIGHT_FAIL=0");
    expect(r.stdout).toContain("DEPLOY_PREFLIGHT=ok");
    expect(r.status).toBe(0);
    /* 璁℃暟蹇呴』鏄崟涓?0锛岃€屼笉鏄?"0\n0" */
    expect(r.stdout.match(/鏃犳晠闅滄敞鍏ュ彉閲忔畫鐣?g)?.length).toBe(1);
  });

  it("缂哄浠藉嚟鎹?/ 鏄庢枃 http / PB 鐩存帴鏆撮湶 鈫?exit 91 涓旈€愰」 FAIL", () => {
    const r = runScript({
      env: { ...goodEnv, NEXT_PUBLIC_POCKETBASE_URL: "http://203.0.113.10:8090", HOST_BIND: "0.0.0.0", OSS_BACKUP_AK: "", OSS_BACKUP_SK: "" },
      script: buildServerPreflight(),
    });
    expect(r.status).toBe(DEPLOY_EXIT.config);
    expect(r.stdout).toContain("DEPLOY_PREFLIGHT=fail");
    expect(r.stdout).toMatch(/FAIL\s+鏁版嵁闈娇鐢?https/);
    expect(r.stdout).toMatch(/FAIL\s+PB 绔彛鏈洿鎺ュ叕缃戞毚闇?);
    expect(r.stdout).toMatch(/FAIL\s+澶囦唤寮傚湴鍑嵁瀹屾暣/);
  });

  it("compose 鏌ヨ澶辫触 鈫?浣撴澶辫触锛堜笉鑳藉綋鎴愭病鏈夋湇鍔★級", () => {
    const r = runScript({ env: goodEnv, script: buildServerPreflight(), fakeDocker: "exit 1\n" });
    expect(r.status).toBe(DEPLOY_EXIT.config);
    expect(r.stdout).toMatch(/FAIL\s+compose 閰嶇疆鍙В鏋?);
  });

  it("AI 鍚敤浣嗘病鏈?Key 鈫?FAIL锛涙湭鍚敤鍒欎笉鎻愯繖涓€椤?, () => {
    const on = runScript({ env: { ...goodEnv, LEMO_AGENT_ENABLED: "true" }, script: buildServerPreflight() });
    expect(on.stdout).toMatch(/FAIL\s+AI 閫氶亾宸查厤缃瘑閽?);

    const off = runScript({ env: goodEnv, script: buildServerPreflight() });
    expect(off.stdout).not.toContain("AI 閫氶亾宸查厤缃瘑閽?);
  });

  it("澶囦唤妗跺彲鐢?compose 榛樿鍊硷紙.env 涓嶅啓 OSS_BUCKET 涔熺畻閫氳繃锛?, () => {
    const r = runScript({ env: goodEnv, script: buildServerPreflight() });
    expect(r.stdout).toMatch(/PASS\s+澶囦唤寮傚湴鍑嵁瀹屾暣/);
    expect(r.stdout).toContain("bucket=lemo-backup-hb2");
  });

  it("杩滅▼鍖呰鍛戒护甯?__SSH_OK__锛屽彲鐩存帴琚?sshOnce 鍒ゅ畾", () => {
    const r = runScript({ env: goodEnv, script: wrapRemote(buildServerPreflight()) });
    expect(r.stdout).toContain(SSH_OK);
  });
});

describe.skipIf(!hasSh)("HTTP 鍋ュ悍妫€鏌ョ墖娈碉紙鐪熷疄 shell + fake curl锛?, () => {
  it("PB 濂戠害杈炬爣 + 棣栭〉 200 鈫?涓嶇疆 GATE_FAIL", { timeout: 120000 }, () => {
    const r = runScript({
      env: { PB_PORT: "18090", WEB_PORT: "13000" },
      script: "GATE_FAIL=0\n" + buildHealthCheck() + '\necho "GATE_FAIL=$GATE_FAIL"',
      fakeCurl: `case "$*" in
  *api/health*) printf '{"code":200,"message":"API is healthy.","data":{}}' ;;
  *-w*) printf '200' ;;
esac
`,
    });
    expect(r.stdout).toContain("鉁?PB http://127.0.0.1:18090/api/health");
    expect(r.stdout).toContain("鉁?Web http://127.0.0.1:13000/ HTTP 200");
    expect(r.stdout).toContain("GATE_FAIL=0");
    expect(r.stdout).toContain("127.0.0.1:18090/api/health");
    expect(r.stdout).toContain("127.0.0.1:13000/");
  });

  it("PB 杩斿洖闈炲绾﹀唴瀹?鈫?GATE_FAIL=1锛堜笉璇姤鍋ュ悍锛?, { timeout: 120000 }, () => {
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

describe.skipIf(!hasSh)("deploy 鎺у埗娴侊紙fake ssh锛岀湡瀹炴墽琛岋級", () => {
  /** 鐢?fake ssh 椹卞姩 deploy.mjs锛岄獙璇侀€€鍑虹爜涓庡崗璁垽瀹?*/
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
    /* Windows 鏈湴璺戠湡瀹?deploy.mjs 鏃讹紝Node 鐨?spawn("ssh") 闇€瑕?PATHEXT 鍙В鏋愶紱
       Linux/CI 涓婅繖涓?.cmd 涓嶄細琚敤鍒般€?*/
    const cmdBody = {
      ok: "  PASS  x\r\nPREFLIGHT_FAIL=0\r\nPREFLIGHT_TOTAL=1\r\nDEPLOY_PREFLIGHT=ok\r\n__SSH_OK__",
      "config-fail": "  FAIL  x\r\nPREFLIGHT_FAIL=1\r\nPREFLIGHT_TOTAL=1\r\nDEPLOY_PREFLIGHT=fail\r\n__SSH_OK__",
      "no-marker": "  PASS  x\r\nPREFLIGHT_FAIL=0\r\nPREFLIGHT_TOTAL=1\r\nDEPLOY_PREFLIGHT=ok",
    }[mode];
    fs.writeFileSync(path.join(bin, "ssh.cmd"), "@echo off\r\n" + cmdBody + "\r\n");
    const r = spawnSync(process.execPath, [path.join(root, "scripts", "deploy.mjs"), "--host", "fake@example", "--preflight-only", "--dir", dir], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, PATH: bin + path.delimiter + process.env.PATH },
      timeout: 60000,
    });
    return { status: r.status, stdout: (r.stdout || "") + (r.stderr || "") };
  }

  /* Windows 鏈湴锛歞eploy.mjs 鐢?spawnSync("ssh", {shell:false})锛宭ibuv 浼氬懡涓郴缁?
     OpenSSH 鐨?ssh.exe 鑰岄潪 PATH 鍓嶇紑閲岀殑鍋?ssh锛屾棤娉曟湰鍦伴┍鍔紱CI锛圠inux锛夋槸鏉冨▉銆?
     涓?PR #99 宸茶褰曠殑 MSYS 鍋囩孩鍚岀被銆?*/
  it.skipIf(process.platform === "win32")("閰嶇疆澶辫触 鈫?exit 91锛堜笉鏄?SSH 澶辫触锛?, () => {
    const r = runDeploy("config-fail");
    expect(r.status).toBe(DEPLOY_EXIT.config);
    expect(r.stdout).toContain("鏈嶅姟鍣ㄧ閰嶇疆浣撴鏈€氳繃");
  });

  it("SSH 閫氶亾澶辫触锛堢己 __SSH_OK__锛夆啋 exit 2锛屼笖涓嶈鍒や负閰嶇疆澶辫触", () => {
    const r = runDeploy("no-marker");
    expect(r.status).toBe(DEPLOY_EXIT.ssh);
    expect(r.stdout).toContain("閫氶亾澶辫触");
  });

  it.skipIf(process.platform === "win32")("浣撴閫氳繃 鈫?--preflight-only 鐩存帴 exit 0锛屼笉杩涘叆鏋勫缓", () => {
    const r = runDeploy("ok");
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("PREFLIGHT_ONLY=ok");
  });
});

describe.skipIf(!hasSh)("閮ㄧ讲杈圭晫锛欰I 榛樿鍩哄潃 / compose 缁撴瀯鍖栫鍙?/ 鍙傛暟缁勫悎", () => {
  it("AI 鍚敤涓斿熀鍧€鐣欑┖ 鈫?瑙嗕负瀹樻柟 https 榛樿锛岄€氳繃", () => {
    const r = runScript({ env: { ...goodEnv, LEMO_AGENT_ENABLED: "true", LEMO_AI_API_KEY: "k" }, script: buildServerPreflight() });
    expect(r.stdout).toMatch(/PASS\s+AI 鍩哄潃涓?https锛堢暀绌?瀹樻柟榛樿锛?);
    expect(r.status).toBe(0);
  });

  it("AI 鍩哄潃鍐欐垚 http 鈫?FAIL", () => {
    const r = runScript({
      env: { ...goodEnv, LEMO_AGENT_ENABLED: "true", LEMO_AI_API_KEY: "k", LEMO_AI_BASE_URL: "http://api.example" },
      script: buildServerPreflight(),
    });
    expect(r.status).toBe(DEPLOY_EXIT.config);
    expect(r.stdout).toMatch(/FAIL\s+AI 鍩哄潃涓?https/);
  });

  it("compose 閫€鍑虹爜闈?0 鈫?浣撴澶辫触", () => {
    const r = runScript({ env: goodEnv, script: buildServerPreflight(), fakeDocker: 'echo "boom" >&2; exit 3\n' });
    expect(r.status).toBe(DEPLOY_EXIT.config);
    expect(r.stdout).toMatch(/FAIL\s+compose 閰嶇疆鍙В鏋?);
  });

  it("鍐茬獊鍙傛暟琚嫆缁濓紙--preflight-only 缁勫悎 / --skip-preflight + --init锛?, () => {
    const runFlags = (flags: string[]) =>
      spawnSync(process.execPath, [path.join(root, "scripts", "deploy.mjs"), "--host", "fake@example", ...flags], {
        cwd: root, encoding: "utf8", timeout: 30000,
      });
    expect(runFlags(["--preflight-only", "--skip-preflight"]).status).toBe(DEPLOY_EXIT.ssh);
    expect(runFlags(["--preflight-only", "--init"]).status).toBe(DEPLOY_EXIT.ssh);
    expect(runFlags(["--skip-preflight", "--init"]).status).toBe(DEPLOY_EXIT.ssh);
  });
});

/** 鐩存帴璺戜竴娈?shell锛堝甫鑷畾涔?compose.json / docker / curl锛?*/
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

describe.skipIf(!hasSh)("compose 缁撴瀯鍖栫鍙ｆ牎楠岋紙鐪熷疄 JSON 璇箟锛?, () => {
  it("鍚堟硶浣?published 涓?PB_PORT 涓嶄竴鑷达紙绔彛婕傜Щ锛夆啋 FAIL", () => {
    const r = runShell({
      env: { ...goodEnv, PB_PORT: "18090" },
      composeJson: goodComposeJson({
        pocketbase: { ports: [{ host_ip: "127.0.0.1", target: 8090, published: "9090" }], environment: { ...securityEnv } },
      }),
      script: buildServerPreflight(),
    });
    expect(r.status).toBe(DEPLOY_EXIT.config);
    expect(r.stdout).toMatch(/FAIL\s+compose 鐪熷疄 ports/);
    expect(r.stdout).toContain("published=9090!=18090");
  });

  it("trusted 缂哄け host_ip 鈫?FAIL锛堜笉鍏佽绌哄€兼斁琛岋級", () => {
    const r = runShell({
      env: { ...goodEnv },
      composeJson: goodComposeJson({
        pocketbase: { ports: [{ target: 8090, published: "8090" }], environment: { ...securityEnv } },
      }),
      script: buildServerPreflight(),
    });
    expect(r.status).toBe(DEPLOY_EXIT.config);
    expect(r.stdout).toContain("host_ip-missing");
  });

  it("姝ｅ父鍥炵幆鏄犲皠 + 涓嶅悓 target 鐨勯澶栨槧灏勪笖缂?host_ip 鈫?FAIL锛堢己 host_ip 涓嶅緱鏀捐锛?, () => {
    const r = runShell({
      env: { ...goodEnv },
      composeJson: goodComposeJson({
        pocketbase: {
          ports: [
            { host_ip: "127.0.0.1", target: 8090, published: "8090" },
            { target: 9000, published: "9000" },
          ],
          environment: { ...securityEnv },
        },
      }),
      script: buildServerPreflight(),
    });
    expect(r.status).toBe(DEPLOY_EXIT.config);
    expect(r.stdout).toMatch(/FAIL\s+compose 鐪熷疄 ports/);
    expect(r.stdout).toContain("extra-map target=9000");
  });

  it("鍚屼竴绔彛瀛樺湪棰濆鍏綉鏄犲皠锛?.0.0.0锛夆啋 FAIL", () => {
    const r = runShell({
      env: { ...goodEnv },
      composeJson: goodComposeJson({
        pocketbase: {
          ports: [
            { host_ip: "127.0.0.1", target: 8090, published: "8090" },
            { host_ip: "0.0.0.0", target: 8090, published: "8091" },
          ],
          environment: { ...securityEnv },
        },
      }),
      script: buildServerPreflight(),
    });
    expect(r.status).toBe(DEPLOY_EXIT.config);
    /* 鍚?target 鐨勭浜屼釜鍏綉鏄犲皠浼氳閫愭潯妫€鏌ュ嚭鏉ワ紙host_ip=0.0.0.0锛夛紝
       涓嶅悓 target 鐨勯澶栨槧灏勫垯鎶?extra-map锛涗袱绉嶉兘绠楁嫆缁?*/
    expect(r.stdout).toMatch(/host_ip=0\.0\.0\.0|extra-map/);
  });

  it("鑷畾涔夊涓荤鍙ｄ竴鑷?鈫?PASS", () => {
    const r = runShell({
      env: { ...goodEnv, PB_PORT: "18090", WEB_PORT: "13000" },
      composeJson: goodComposeJson({
        pocketbase: { ports: [{ host_ip: "127.0.0.1", target: 8090, published: "18090" }], environment: { ...securityEnv } },
        web: { ports: [{ host_ip: "127.0.0.1", target: 3000, published: "13000" }], environment: { ...securityEnv } },
      }),
      script: buildServerPreflight(),
    });
    expect(r.stdout).toMatch(/PASS\s+compose 鐪熷疄 ports/);
    expect(r.status).toBe(0);
  });

  /* ---- PR #99：白名单不再只盯 pb/web ---- */
  it("proxy 反代只开 80/443 → PASS", () => {
    const r = runShell({
      env: { ...goodEnv, COMPOSE_PROFILES: "proxy" },
      composeJson: goodComposeJson({
        caddy: { ports: [{ target: 80, published: "80" }, { target: 443, published: "443" }], environment: { LEMO_ADMIN_ALLOW_IPS: "127.0.0.1" } },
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
      composeJson: goodComposeJson({ web: { network_mode: "host", ports: [], environment: { ...securityEnv } } }),
      script: buildServerPreflight(),
    });
    expect(r.status).toBe(DEPLOY_EXIT.config);
    expect(r.stdout).toContain("web:network_mode=host");
    expect(r.stdout).toContain("web:target-3000-missing");
  });

  /* ---- PR #99 复审 P0：必需服务存在性 + 端口协议 ---- */
  it("缺 PocketBase 服务 → FAIL（missing-service，不能静默跳过）", () => {
    const r = runShell({
      env: goodEnv,
      composeJson: {
        services: {
          web: { ports: [{ host_ip: "127.0.0.1", target: 3000, published: "3000", protocol: "tcp" }], environment: { ...securityEnv } },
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
          pocketbase: { ports: [{ host_ip: "127.0.0.1", target: 8090, published: "8090", protocol: "tcp" }], environment: { ...securityEnv } },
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
          environment: { ...securityEnv },
        },
      }),
      script: buildServerPreflight(),
    });
    expect(r.status).toBe(DEPLOY_EXIT.config);
    expect(r.stdout).toContain("pocketbase:protocol=udp");
  });

  /* ---- PR #101：compose 解析后的安全配置与 .env 一致 ---- */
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
});


describe.skipIf(!hasSh)("閮ㄧ讲鍚庨獙鏀讹紙鐪熷疄 buildHealthCheck 缁勫悎锛氬仴搴锋鏌?+ 绔彛澶嶆牳锛?, () => {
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

  it("鎴愬姛鍦烘櫙锛氫笉鍑虹幇 pf: not found锛孏ATE_FAIL=0", () => {
    const r = runner({});
    expect(r.stdout).not.toContain("pf: not found");
    expect(r.stdout).toContain("GATE_FAIL=0");
    expect(r.stdout).toMatch(/鉁?閮ㄧ讲鍚?PocketBase 鏄犲皠/);
  });

  it("鐪熷疄绔彛婕傜Щ锛堟槧灏勫埌 127.0.0.1:9090锛夆啋 GATE_FAIL=1", () => {
    const r = runner({
      dockerOverride: 'if [ "$1" = "compose" ]; then case "$*" in *"--services"*) printf "pocketbase\\nweb\\n" ;; *"config --format json"*) cat ./compose.json ;; *"port pocketbase 8090"*) printf "127.0.0.1:9090\\n" ;; esac; fi\n',
    });
    expect(r.stdout).toContain("GATE_FAIL=1");
    expect(r.stdout).toMatch(/鉁?閮ㄧ讲鍚?PocketBase 鏄犲皠/);
  });

  it("瀹瑰櫒涓嶅瓨鍦紙compose port 澶辫触锛夆啋 GATE_FAIL=1", () => {
    const r = runner({ noContainer: true });
    expect(r.stdout).toContain("GATE_FAIL=1");
    expect(r.stdout).toMatch(/鉁?閮ㄧ讲鍚庡彲鏌ヨ PocketBase 鏄犲皠/);
  });

  it("web 绔彛婕傜Щ锛堟槧灏勫埌 127.0.0.1:3999锛夆啋 GATE_FAIL=1锛堝瀹?P1锛氫笉鍐嶅彧鏌?PB锛?, () => {
    const r = runner({
      dockerOverride:
        'if [ "$1" = "compose" ]; then case "$*" in *"--services"*) printf "pocketbase\\nweb\\n" ;; *"config --format json"*) cat ./compose.json ;; *"port pocketbase 8090"*) printf "127.0.0.1:8090\\n" ;; *"port web 3000"*) printf "127.0.0.1:3999\\n" ;; esac; fi\n',
    });
    expect(r.stdout).toMatch(/鉁?閮ㄧ讲鍚?PocketBase 鏄犲皠/);
    expect(r.stdout).toMatch(/鉁?閮ㄧ讲鍚?Web 鏄犲皠/);
    expect(r.stdout).toContain("GATE_FAIL=1");
  });
});
