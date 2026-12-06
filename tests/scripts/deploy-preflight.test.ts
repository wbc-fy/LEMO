import { describe, expect, it } from "vitest";
import { evaluateEnv, readComposeShape } from "../../scripts/preflight.mjs";
import {
  buildHealthCheck,
  buildServerPreflight,
  parseServerPreflight,
  DEPLOY_EXIT,
  COMPOSE_DEFAULTS,
} from "../../scripts/lib/deploy-checks.mjs";

/**
 * 部署体检与失败终止（#92 复审）：
 * 纯逻辑单测，覆盖公网直连、非法后端、端口冲突、worker 凭据/OSS、备份配置、
 * 服务器脚本契约（PASS/FAIL + 退出码）与健康检查的 PB 响应契约。
 */
const baseEnv = {
  NEXT_PUBLIC_POCKETBASE_URL: "http://203.0.113.10:8090",
  NEXT_PUBLIC_LEMO_BACKEND: "pocketbase",
  SUPERUSER_PASSWORD: "s3cure-superuser-password",
  LEMO_INTERNAL_SECRET: "0123456789abcdef0123456789abcdef",
  OSS_MODS_AK: "ak",
  OSS_MODS_SK: "sk",
  OSS_MODS_BUCKET: "bucket",
  OSS_MODS_ENDPOINT: "oss-cn-beijing.aliyuncs.com",
  OSS_BACKUP_AK: "bak",
  OSS_BACKUP_SK: "bsk",
  OSS_BUCKET: "backup-bucket",
  LEMO_SECURITY_STRICT: "1",
  LEMO_ALLOW_DEMO: "0",
  TURNSTILE_SECRET: "turnstile-real-secret",
  LEMO_RATE_LIMITS_ENABLED: "1",
  ADMIN_USER_ID: "admin0000000001",
  LEMO_ADMIN_ALLOW_IPS: "203.0.113.10",
  LEMO_BACKUP_ACL_VERIFIED: "1",
  NEXT_PUBLIC_LEMO_DEMO_PASSWORD: "",
};

const failNames = (env: Record<string, string>, opts?: { prod?: boolean; services?: string[] }) => evaluateEnv(env, opts).checks.filter((c) => !c.ok).map((c) => c.name);

describe("preflight.evaluateEnv", () => {
  it("完整生产配置全部通过", () => {
    const r = evaluateEnv(baseEnv, { prod: true, services: ["pocketbase", "web", "backup"] as string[] });
    expect(r.failed).toBe(0);
  });

  it("生产安全基线缺口 → 逐项失败（R-01/R-06/R-07/R-08/R-19）", () => {
    const failed = failNames(
      {
        ...baseEnv,
        LEMO_SECURITY_STRICT: "0",
        LEMO_ALLOW_DEMO: "1",
        TURNSTILE_SECRET: "",
        LEMO_RATE_LIMITS_ENABLED: "0",
        ADMIN_USER_ID: "",
        LEMO_ADMIN_ALLOW_IPS: "0.0.0.0/0",
        LEMO_BACKUP_ACL_VERIFIED: "",
      },
      { prod: true, services: ["pocketbase", "web", "backup"] as string[] },
    );
    expect(failed).toEqual(expect.arrayContaining([
      "生产 LEMO_SECURITY_STRICT=1",
      "生产 LEMO_ALLOW_DEMO 未开启",
      "生产 TURNSTILE_SECRET 已配置且非占位",
      "生产 LEMO_RATE_LIMITS_ENABLED=1",
      "生产 ADMIN_USER_ID 为 15 位 PB id",
      "生产 /_/ 来源白名单非空且非全网",
      "备份桶 ACL/SSE 已人工核查（LEMO_BACKUP_ACL_VERIFIED=1）",
    ]));
  });

  it("生产数据面指向 localhost → 失败", () => {
    const env = { ...baseEnv, NEXT_PUBLIC_POCKETBASE_URL: "http://127.0.0.1:8090" };
    expect(failNames(env, { prod: true })).toContain("生产数据面不是 localhost（公网直连）");
  });

  it("后端模式 mock 或非法值 → 失败", () => {
    expect(failNames({ ...baseEnv, NEXT_PUBLIC_LEMO_BACKEND: "mock" }, { prod: true })).toContain("后端模式合法（非 mock）");
    expect(failNames({ ...baseEnv, NEXT_PUBLIC_LEMO_BACKEND: "sqlite" }, { prod: true })).toContain("后端模式合法（非 mock）");
  });

  it("PB 与 Web 端口相同 → 失败", () => {
    expect(failNames({ ...baseEnv, PB_PORT: "8080", WEB_PORT: "8080" }, { prod: true })).toContain("PB 与 Web 端口不冲突");
  });

  it("HOST_BIND=0.0.0.0 但未启用 proxy → 失败", () => {
    expect(failNames({ ...baseEnv, HOST_BIND: "0.0.0.0" }, { prod: true })).toContain("公网绑定必须走反代");
    expect(
      failNames({ ...baseEnv, HOST_BIND: "0.0.0.0", COMPOSE_PROFILES: "proxy" }, { prod: true })
    ).not.toContain("公网绑定必须走反代");
  });

  it("worker 启用但 OSS 凭据不全 → 失败", () => {
    const env = { ...baseEnv, COMPOSE_PROFILES: "worker", OSS_MODS_BUCKET: "" };
    expect(failNames(env, { prod: true, services: ["pocketbase", "web", "worker"] as string[] })).toContain(
      "worker 启用时 OSS 凭据齐全"
    );
  });

  it("生产备份凭据缺失 → 失败", () => {
    const env = { ...baseEnv, OSS_BACKUP_AK: "", OSS_BACKUP_SK: "" };
    expect(failNames(env, { prod: true, services: ["pocketbase", "web", "backup"] as string[] })).toContain(
      "备份异地凭据完整（compass backup 服务）"
    );
  });

  it("故障注入与开发放行开关残留 → 失败", () => {
    const env = { ...baseEnv, LEMO_FAULT_WORKER_SETTLE: "modparts", LEMO_INTERNAL_ALLOW_OPEN: "1" };
    const failed = failNames(env, { prod: true });
    expect(failed).toContain("无故障注入变量残留");
    expect(failed).toContain("LEMO_INTERNAL_ALLOW_OPEN 未开启");
  });
});

describe("compose 默认值来自真实文件", () => {
  it("读到服务清单与端口默认值", () => {
    const shape = readComposeShape();
    expect(shape.services).toEqual(expect.arrayContaining(["pocketbase", "web", "backup"]));
    /* volumes 名不得被当成服务（曾把 worker_auth/pb_data 混进来） */
    expect(shape.services).not.toContain("worker_auth");
    expect(shape.services).not.toContain("pb_data");
    expect(shape.defaults.PB_PORT).toBe(COMPOSE_DEFAULTS.PB_PORT);
    expect(shape.defaults.WEB_PORT).toBe(COMPOSE_DEFAULTS.WEB_PORT);
  });
});

describe("服务器端体检脚本契约", () => {
  const script = buildServerPreflight();

  it("只回 PASS/FAIL，不打印密钥值", () => {
    expect(script).toContain("PASS");
    expect(script).toContain("FAIL");
    /* 脚本里不得有把密钥 echo 出来的语句 */
    expect(script).not.toMatch(/echo\s+"?\$\(VAL (SUPERUSER_PASSWORD|LEMO_INTERNAL_SECRET)/);
    expect(script).toContain("LEN SUPERUSER_PASSWORD");
  });

  it("失败时以配置退出码（91）终止", () => {
    expect(script).toContain(`exit ${DEPLOY_EXIT.config}`);
    expect(script).toContain("DEPLOY_PREFLIGHT=fail");
  });

  it("通过/失败判定解析可靠", () => {
    expect(parseServerPreflight("  PASS  a\nPREFLIGHT_FAIL=0\nDEPLOY_PREFLIGHT=ok").ok).toBe(true);
    const bad = parseServerPreflight("  FAIL  a\n  FAIL  b\nPREFLIGHT_FAIL=2\nDEPLOY_PREFLIGHT=fail");
    expect(bad.ok).toBe(false);
    expect(bad.failed).toBe(2);
  });
});

describe("HTTP 健康检查按 PB 契约", () => {
  const health = buildHealthCheck();

  it("同时要求 code:200 与 healthy，并且有有限重试", () => {
    expect(health).toContain('"code":200');
    expect(health).toContain("healthy");
    expect(health).toContain("i -lt 12");
  });

  it("使用真实 compose 端口（含默认值回退）", () => {
    expect(health).toContain("PB_PORT=$(hv PB_PORT)");
    expect(health).toContain(`|| PB_PORT="${COMPOSE_DEFAULTS.PB_PORT}"`);
    expect(health).toContain(`|| WEB_PORT="${COMPOSE_DEFAULTS.WEB_PORT}"`);
    expect(health).toContain("/api/health");
    expect(health).toContain("WEB_PORT");
  });

  it("不达标时置 GATE_FAIL（失败不会被误报成健康）", () => {
    expect(health).toContain("GATE_FAIL=1");
  });
});
