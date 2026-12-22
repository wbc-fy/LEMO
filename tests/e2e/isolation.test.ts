/**
 * E2E 环境隔离回归（P1 / 复审收尾）：用**假的生产地址与配置**验证清洗/拒绝行为，
 * 不发起任何网络请求、不连接真实系统。
 *
 * 覆盖：
 *   1) 宿主 env 里的生产凭据/外部服务被清洗，错误日志不回显凭据值；
 *   2) __NEXT_PROCESSED_ENV=true 时 Next 的 loadEnvConfig 不读取 .env* 假生产文件；
 *   3) 外部服务配置完整性：示例 .env 里出现的所有外部服务键在 E2E env 中必须为空/安全值。
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadEnvConfig } from "@next/env";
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
  NEXT_PUBLIC_TURNSTILE_SITEKEY: "fake-site-key",
  NEXT_PUBLIC_ASSETS_BASE: "https://assets.prod.example",
  NEXT_PUBLIC_ASSET_PREFIX: "https://static.prod.example",
  PHOTO_CDN_KEY: "prod-shared-secret-should-never-leak",
  NEXT_PUBLIC_PHOTO_CDN: "https://photos.prod.example/cabinet",
  LEMO_AI_API_KEY: "sk-prod-fake-key",
  LEMO_AI_BASE_URL: "https://ai.prod.example",
  LEMO_AI_PROVIDER: "zhipu",
  LEMO_AGENT_ENABLED: "true",
  OSS_MODS_AK: "LTAI_FAKE_AK",
  OSS_MODS_SK: "fake-secret",
  OSS_MODS_BUCKET: "lemo-prod",
  OSS_MODS_ENDPOINT: "https://oss.prod.example",
  OSS_MODS_INTERNAL_ENDPOINT: "https://oss-internal.prod.example",
  OSS_BACKUP_AK: "fake-backup",
  OSS_BACKUP_SK: "fake-backup-secret",
  OSS_BACKUP_ENDPOINT: "https://backup.prod.example",
  CDN_MODS_BASE: "https://mods.prod.example",
  CDN_MODS_AUTH_KEY: "fake-cdn-auth",
  SMTP_HOST: "smtp.prod.example",
  SMTP_PASSWORD: "fake-smtp",
  SMTP_AUTH_METHOD: "PLAIN",
  TURNSTILE_SECRET: "fake-turnstile",
  DOTENV_KEY: "dotenv://:fake@dotenv.example/vault/.env.vault",
  LEMO_VERIFY_URL: "https://lemo.example/api/turnstile/verify",
  LEMO_E2E_DIST_DIR: ".next",
  LEMO_INTERNAL_SECRET: "prod-shared-secret-should-never-leak",
};

function sanitized() {
  return sanitizeE2EEnv(FAKE_PRODUCTION, { pbUrl: PB_URL, webUrl: WEB_URL, internalSecret: SECRET });
}

describe("E2E 环境隔离", () => {
  it("假生产配置被全部清洗，只剩回环地址与本轮随机密钥", () => {
    const env = sanitized();
    assertE2EIsolation(env);

    expect(env.NEXT_PUBLIC_POCKETBASE_URL).toBe(PB_URL);
    expect(env.LEMO_PB_SERVER_URL).toBe(PB_URL);
    expect(env.LEMO_VERIFY_URL).toBe(`${WEB_URL}/api/turnstile/verify`);
    expect(env.LEMO_INTERNAL_SECRET).toBe(SECRET);
    expect(env.LEMO_AGENT_ENABLED).toBe("false");
    expect(env.LEMO_MOD_DELIVERY).toBe("presigned");
    expect(env.LEMO_E2E_DIST_DIR).toBe(".e2e-next");
    expect(env.__NEXT_PROCESSED_ENV).toBe("true");

    // 假生产值一个都不许残留（凭据、域名、付费通道）
    const values = Object.values(env).map(String);
    for (const leaked of ["sk-prod-fake-key", "fake-secret", "fake-smtp", "fake-cdn-auth",
      "api.lemo.example", "pocketbase.prod.example", "assets.prod.example", "smtp.prod.example",
      "prod-shared-secret-should-never-leak"]) {
      expect(values.some((value) => value.includes(leaked))).toBe(false);
    }
    for (const key of ["LEMO_AI_API_KEY", "OSS_MODS_AK", "CDN_MODS_AUTH_KEY", "SMTP_PASSWORD",
      "TURNSTILE_SECRET", "NEXT_PUBLIC_TURNSTILE_SITEKEY", "NEXT_PUBLIC_ASSETS_BASE",
      "NEXT_PUBLIC_ASSET_PREFIX", "DOTENV_KEY"]) {
      expect(env[key]).toBe("");
    }
  });

  it("未清洗的假生产配置被拒绝（不会走到构建/启动）", () => {
    expect(() => assertE2EIsolation(FAKE_PRODUCTION)).toThrow(/E2E 环境隔离校验失败/);
    expect(() => assertE2EIsolation({
      ...sanitized(), LEMO_PB_SERVER_URL: "https://pocketbase.prod.example",
    })).toThrow(/LEMO_PB_SERVER_URL/);
    expect(() => assertE2EIsolation({ ...sanitized(), __NEXT_PROCESSED_ENV: "false" }))
      .toThrow(/__NEXT_PROCESSED_ENV/);
  });

  it("错误日志不回显凭据/外部地址值", () => {
    const marker = "sk-live-do-not-log";
    let message = "";
    try {
      assertE2EIsolation({ ...FAKE_PRODUCTION, LEMO_AI_API_KEY: marker, SMTP_PASSWORD: marker });
    } catch (error) {
      message = String(error);
    }
    expect(message).toContain("E2E 环境隔离校验失败");
    expect(message).not.toContain(marker);
    expect(message).not.toContain("api.lemo.example");
    expect(message).not.toContain("smtp.prod.example");

    let sanitizeMessage = "";
    try {
      sanitizeE2EEnv(FAKE_PRODUCTION, {
        pbUrl: `https://api.lemo.example/${marker}`, webUrl: WEB_URL, internalSecret: SECRET,
      });
    } catch (error) {
      sanitizeMessage = String(error);
    }
    expect(sanitizeMessage).toContain("回环 PocketBase");
    expect(sanitizeMessage).not.toContain(marker);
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
    expect(sanitized().LEMO_INTERNAL_SECRET).not.toBe(FAKE_PRODUCTION.LEMO_INTERNAL_SECRET);
    expect(() => sanitizeE2EEnv(FAKE_PRODUCTION, { pbUrl: PB_URL, webUrl: WEB_URL, internalSecret: "short" }))
      .toThrow(/至少 24/);
  });

  it("假生产 .env 文件在 __NEXT_PROCESSED_ENV 下不会被 Next 读取", () => {
    const dir = mkdtempSync(join(tmpdir(), "lemo-e2e-fake-env-"));
    const fake = {
      NEXT_PUBLIC_POCKETBASE_URL: "https://api.lemo.example",
      NEXT_PUBLIC_TURNSTILE_SITEKEY: "fake-site-key",
      LEMO_AI_API_KEY: "sk-fake-from-file",
      SMTP_PASSWORD: "fake-smtp-from-file",
    };
    for (const name of [".env", ".env.local", ".env.production", ".env.production.local"]) {
      writeFileSync(join(dir, name), Object.entries(fake).map(([key, value]) => `${key}=${value}`).join("\n"));
    }
    const saved = { ...process.env };
    try {
      process.env.__NEXT_PROCESSED_ENV = "true";
      loadEnvConfig(dir, true, { info() {}, error() {} });
      for (const [key, value] of Object.entries(fake)) {
        expect(process.env[key] ?? "").not.toBe(value);
      }
    } finally {
      for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
      Object.assign(process.env, saved);
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("外部服务配置完整性：示例 .env 的每个外部键在 E2E env 中为空/安全值", () => {
    const root = fileURLToPath(new URL("../..", import.meta.url));
    const keys = new Set<string>();
    for (const file of [".env.example", ".env.production.example"]) {
      const text = readFileSync(join(root, file), "utf8");
      for (const match of text.matchAll(/^\s*([A-Z][A-Z0-9_]+)=/gm)) keys.add(match[1]);
    }
    const external = /^(?:NEXT_PUBLIC_(?:ASSETS_BASE|ASSET_PREFIX|TURNSTILE_SITEKEY|PHOTO_)|PHOTO_|LEMO_AI_|LEMO_AGENT_ENABLED|LEMO_MOD_DELIVERY|OSS_|CDN_|SMTP_|TURNSTILE_)/;
    const env = sanitized();
    const audited = [...keys].filter((key) => external.test(key));
    expect(audited.length).toBeGreaterThan(10);
    for (const key of audited) {
      if (key === "LEMO_AGENT_ENABLED") expect(env[key]).toBe("false");
      else if (key === "LEMO_MOD_DELIVERY") expect(env[key]).toBe("presigned");
      else expect(String(env[key] ?? "")).toBe("");
    }
  });
});
