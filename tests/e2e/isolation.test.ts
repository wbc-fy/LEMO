/**
 * E2E 环境隔离回归（P1.3）：用**假的生产地址与配置**验证清洗/拒绝行为，
 * 不发起任何网络请求、不连接真实系统。
 */
import { describe, expect, it } from "vitest";
import { assertE2EIsolation, isLoopbackUrl, sanitizeE2EEnv } from "./support/env.mjs";

const PB_URL = "http://127.0.0.1:18090";
const WEB_URL = "http://127.0.0.1:13100";
const SECRET = "e2e-临时密钥-".padEnd(32, "x");

/** 模拟宿主 shell 误 export 了生产 .env 的样子（全部是假地址/假凭据） */
const FAKE_PRODUCTION = {
  PATH: process.env.PATH,
  NEXT_PUBLIC_LEMO_BACKEND: "pocketbase",
  NEXT_PUBLIC_POCKETBASE_URL: "https://api.lemo.example",
  LEMO_PB_SERVER_URL: "https://pocketbase.prod.example",
  LEMO_AI_API_KEY: "sk-prod-fake-key",
  LEMO_AI_BASE_URL: "https://ai.prod.example",
  LEMO_AGENT_ENABLED: "true",
  OSS_MODS_AK: "LTAI_FAKE_AK",
  OSS_MODS_SK: "fake-secret",
  OSS_MODS_BUCKET: "lemo-prod",
  OSS_MODS_ENDPOINT: "https://oss.prod.example",
  OSS_BACKUP_AK: "fake-backup",
  OSS_BACKUP_SK: "fake-backup-secret",
  SMTP_HOST: "smtp.prod.example",
  SMTP_PASSWORD: "fake-smtp",
  TURNSTILE_SECRET: "fake-turnstile",
  TURNSTILE_SITE_KEY: "fake-site-key",
  NEXT_PUBLIC_ASSETS_BASE: "https://assets.prod.example",
  NEXT_PUBLIC_ASSET_PREFIX: "https://static.prod.example",
  LEMO_VERIFY_URL: "https://lemo.example/api/turnstile/verify",
  LEMO_E2E_DIST_DIR: ".next",
  LEMO_INTERNAL_SECRET: "prod-shared-secret-should-never-leak",
};

describe("E2E 环境隔离", () => {
  it("假生产配置被全部清洗，只剩回环地址与本轮随机密钥", () => {
    const env = sanitizeE2EEnv(FAKE_PRODUCTION, { pbUrl: PB_URL, webUrl: WEB_URL, internalSecret: SECRET });
    assertE2EIsolation(env);

    expect(env.NEXT_PUBLIC_POCKETBASE_URL).toBe(PB_URL);
    expect(env.LEMO_PB_SERVER_URL).toBe(PB_URL);
    expect(env.LEMO_VERIFY_URL).toBe(`${WEB_URL}/api/turnstile/verify`);
    expect(env.LEMO_INTERNAL_SECRET).toBe(SECRET);
    expect(env.LEMO_AGENT_ENABLED).toBe("false");
    expect(env.LEMO_E2E_DIST_DIR).toBe(".e2e-next");

    // 假生产值一个都不许残留（凭据、域名、付费通道）
    const values = Object.values(env).map(String);
    for (const leaked of ["sk-prod-fake-key", "fake-secret", "api.lemo.example", "pocketbase.prod.example",
      "assets.prod.example", "smtp.prod.example", "prod-shared-secret-should-never-leak"]) {
      expect(values.some((value) => value.includes(leaked))).toBe(false);
    }
    for (const key of ["LEMO_AI_API_KEY", "OSS_MODS_AK", "OSS_BACKUP_SK", "SMTP_PASSWORD", "TURNSTILE_SECRET",
      "NEXT_PUBLIC_ASSETS_BASE", "NEXT_PUBLIC_ASSET_PREFIX"]) {
      expect(env[key]).toBe("");
    }
  });

  it("未清洗的假生产配置被拒绝（不会走到构建/启动）", () => {
    expect(() => assertE2EIsolation(FAKE_PRODUCTION)).toThrow(/E2E 环境隔离校验失败/);
    expect(() => assertE2EIsolation({ ...sanitizeE2EEnv(FAKE_PRODUCTION, {
      pbUrl: PB_URL, webUrl: WEB_URL, internalSecret: SECRET,
    }), LEMO_PB_SERVER_URL: "https://pocketbase.prod.example" })).toThrow(/LEMO_PB_SERVER_URL/);
  });

  it("只接受回环的 PB/Web 地址", () => {
    expect(isLoopbackUrl("http://127.0.0.1:18090")).toBe(true);
    expect(isLoopbackUrl("http://localhost:13100")).toBe(true);
    expect(isLoopbackUrl("https://api.lemo.example")).toBe(false);
    expect(isLoopbackUrl("file:///etc/passwd")).toBe(false);
    expect(() => sanitizeE2EEnv(FAKE_PRODUCTION, {
      pbUrl: "https://api.lemo.example", webUrl: WEB_URL, internalSecret: SECRET,
    })).toThrow(/回环 PocketBase/);
  });

  it("内部密钥每轮独立：不继承宿主值", () => {
    const env = sanitizeE2EEnv(FAKE_PRODUCTION, { pbUrl: PB_URL, webUrl: WEB_URL, internalSecret: SECRET });
    expect(env.LEMO_INTERNAL_SECRET).not.toBe(FAKE_PRODUCTION.LEMO_INTERNAL_SECRET);
    expect(() => sanitizeE2EEnv(FAKE_PRODUCTION, { pbUrl: PB_URL, webUrl: WEB_URL, internalSecret: "short" }))
      .toThrow(/至少 24/);
  });
});
