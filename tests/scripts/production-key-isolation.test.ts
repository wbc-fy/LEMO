import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * 生产密钥隔离（2026-12-14 生产整改，**只读代码/配置，不读真实密钥**）。
 *
 * 这些断言把"凭据只能以运行时环境变量进入服务端"钉死在评审阶段：
 * - 构建期参数（镜像层可见）不得出现任何服务端密钥；
 * - `NEXT_PUBLIC_*` 不得承载密钥（会被内联进浏览器 bundle）；
 * - 生产样例只允许空值或 `<…>` 占位；
 * - 引用 `LEMO_AI_API_KEY` 的源码必须是 server-only 或 Next 服务端路由。
 *
 * 不替代真机 `docker history` / 构建产物 grep，但能拦住把密钥写进 compose build args
 * 或前端变量这类最常见回归。
 */

const root = process.cwd();
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

const SECRET_KEYS = [
  "LEMO_AI_API_KEY",
  "LEMO_INTERNAL_SECRET",
  "TURNSTILE_SECRET",
  "SUPERUSER_PASSWORD",
  "SMTP_PASSWORD",
  "OSS_BACKUP_SK",
  "OSS_MODS_SK",
  "R2_BACKUP_SK",
  "CDN_MODS_AUTH_KEY",
];

const compose = read("docker-compose.yml");
const dockerfile = read("Dockerfile");
const envExample = read(".env.production.example");
const nextConfig = read("next.config.mjs");

function webServiceBlock(): string {
  const start = compose.indexOf("\n  web:");
  const end = compose.indexOf("\n  # ---- M1-d", start);
  expect(start, "docker-compose.yml 缺少 web 服务").toBeGreaterThan(-1);
  expect(end, "docker-compose.yml 缺少 web 之后的切分注释").toBeGreaterThan(start);
  return compose.slice(start, end);
}

describe("生产密钥隔离（compose / Dockerfile / 前端变量）", () => {
  it("web 构建参数不含任何服务端密钥（密钥只走运行时 environment）", () => {
    const web = webServiceBlock();
    const buildStart = web.indexOf("build:");
    const restart = web.indexOf("restart:", buildStart);
    expect(buildStart).toBeGreaterThan(-1);
    expect(restart).toBeGreaterThan(buildStart);
    const buildArgs = web.slice(buildStart, restart);
    for (const key of SECRET_KEYS) {
      expect(buildArgs, `${key} 不得出现在 build.args`).not.toContain(key);
    }
  });

  it("Dockerfile 不声明密钥类 ARG/ENV", () => {
    for (const key of SECRET_KEYS) {
      expect(dockerfile, `${key} 不得进入镜像层`).not.toContain(key);
    }
  });

  it("NEXT_PUBLIC_* 不承载密钥/口令（demo 口令例外：生产必须为空）", () => {
    for (const text of [compose, envExample]) {
      for (const match of text.matchAll(/^\s*(NEXT_PUBLIC_[A-Z0-9_]+)\s*=/gm)) {
        if (match[1] === "NEXT_PUBLIC_LEMO_DEMO_PASSWORD") continue;
        expect(match[1], `${match[1]} 看起来是密钥`).not.toMatch(/(API_KEY|SECRET|PASSWORD|AUTH_KEY|_SK$|_AK$)/);
      }
    }
    /* demo 口令是"公开的本地演示密码"，生产样例必须为空；构建外运时 deploy.mjs 还会强制清空。 */
    expect(envExample).toMatch(/^NEXT_PUBLIC_LEMO_DEMO_PASSWORD=$/m);
    expect(envExample).toMatch(/^LEMO_DEMO_PASSWORD=$/m);
  });

  it("生产样例中的密钥项只能为空或 <…> 占位", () => {
    for (const key of SECRET_KEYS) {
      const match = envExample.match(new RegExp(`^${key}=(.*)$`, "m"));
      if (!match) continue;
      const value = match[1].trim();
      expect(value === "" || /^<[^>]*>$/.test(value), `${key} 不应出现真实凭据`).toBe(true);
    }
    expect(envExample).not.toMatch(/sk-[A-Za-z0-9]{16,}/);
    expect(envExample).not.toMatch(/AKIA[0-9A-Z]{16}/);
  });

  it("next.config.mjs 不把服务端密钥映射进前端 env", () => {
    for (const key of SECRET_KEYS) {
      expect(nextConfig).not.toContain(key);
    }
  });

  it("引用 LEMO_AI_API_KEY 的源码必须是 server-only 或 app/api 服务端路由", () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(ts|tsx)$/.test(entry.name)) files.push(full);
      }
    };
    walk(path.join(root, "src"));

    const referring = files.filter((file) => fs.readFileSync(file, "utf8").includes("LEMO_AI_API_KEY"));
    expect(referring.length).toBeGreaterThan(0);
    for (const file of referring) {
      const rel = path.relative(root, file).replace(/\\/g, "/");
      const content = fs.readFileSync(file, "utf8");
      /* 三类安全边界：显式 server-only 模块、Next 服务端路由、未标 use client 的
         App Router 服务端组件（tools/page.tsx 只在服务端读 env 决定入口显隐）。 */
      const serverComponent = rel.startsWith("src/app/") && !/^\s*["']use client["']/m.test(content);
      const safe =
        rel.startsWith("src/app/api/") || content.includes('import "server-only"') || serverComponent;
      expect(safe, `${rel} 读取模型密钥但不在服务端边界内`).toBe(true);
    }
  });
});
