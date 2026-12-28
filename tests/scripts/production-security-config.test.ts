/**
 * V3.0 生产安全头 / Worker 隔离配置的自动化验收。
 *
 * 这些断言不替代 `verify:security-docker` 的真容器探测，但能在代码评审阶段
 * 抓住“Caddyfile 安全头被删”“worker 又恢复 root/可写根文件系统”这类回归。
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const caddy = readFileSync(join(root, "proxy", "Caddyfile"), "utf8");
const compose = readFileSync(join(root, "docker-compose.yml"), "utf8");
const workerDockerfile = readFileSync(join(root, "worker", "Dockerfile"), "utf8");

it("模型索引和模型分页仅走 gzip，不叠加通用 zstd 或影响对话流", () => {
  expect(caddy).toContain("@kitIndex path /api/search/kits /api/search/kits/");
  expect(caddy).toMatch(/encode @kitIndex gzip\s*\n/);
  expect(caddy).toContain("@notAgentSSE not path /api/agent/* /api/search/kits /api/search/kits/");
  expect(caddy).toMatch(/encode @kitRecords gzip\s*\n/);
  expect(caddy.replace(/\r/g, "")).toContain("@records {\n\t\t\tnot path /api/collections/kits/records /api/collections/kits/records/*");
});

describe("生产站点安全头（Caddyfile）", () => {
  it("主站包含 HSTS / nosniff / XFO / frame-ancestors / Referrer / Permissions", () => {
    for (const header of [
      "Strict-Transport-Security",
      "X-Content-Type-Options \"nosniff\"",
      "X-Frame-Options \"DENY\"",
      "Content-Security-Policy \"frame-ancestors 'none'",
      "Referrer-Policy \"strict-origin-when-cross-origin\"",
      "Permissions-Policy \"camera=(), microphone=(), geolocation=()\"",
    ]) {
      expect(caddy, `missing ${header}`).toContain(header);
    }
  });

  it("API 子域至少包含 HSTS / nosniff / frame-ancestors", () => {
    expect(caddy.match(/request>headers>X-Lemo-Bridge delete/g)).toHaveLength(2);
    const apiStart = caddy.indexOf("{$LEMO_API_DOMAIN}");
    expect(apiStart).toBeGreaterThan(-1);
    const apiBlock = caddy.slice(apiStart, apiStart + 2500);
    expect(apiBlock).toContain("Strict-Transport-Security");
    expect(apiBlock).toContain("X-Content-Type-Options");
    expect(apiBlock).toContain("frame-ancestors 'none'");
  });
});

describe("Worker 容器隔离（compose + Dockerfile）", () => {
  const worker = compose.slice(compose.indexOf("  worker:"), compose.indexOf("volumes:", compose.indexOf("  worker:")));

  it("只读根文件系统 + 临时目录 tmpfs", () => {
    expect(worker).toContain("read_only: true");
    expect(worker).toContain("tmpfs:");
    expect(worker).toContain("/tmp:rw");
  });

  it("丢弃全部 capability、禁止提权、限制 PID", () => {
    expect(worker).toContain("cap_drop:");
    expect(worker).toContain("- ALL");
    expect(worker).toContain("no-new-privileges:true");
    expect(worker).toContain("pids_limit: 128");
  });

  it("保留内存/CPU 上限且以非 root 运行", () => {
    expect(worker).toContain("mem_limit: 512m");
    expect(worker).toContain('cpus: "1.0"');
    expect(workerDockerfile).toContain("USER node");
    expect(workerDockerfile).toContain("TMPDIR=/tmp");
  });
});
