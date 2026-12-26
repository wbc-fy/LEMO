import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { logSettings, retentionDays, verifyLogs } from "../../backend/log-retention.mjs";

describe("网络日志留存", () => {
  it("严格模式兼容旧配置并覆盖六个自然月，开发环境可跳过", () => {
    for (const value of [undefined, "", "0", "1", "180", "184", "200"]) {
      expect(retentionDays(value, true)).toBe(200);
    }
    expect(retentionDays("365", true)).toBe(365);
    expect(retentionDays("", false)).toBe(0);
    for (const bad of ["-1", "1.2", "NaN", "2e2", "99999999999999999999"]) {
      expect(() => retentionDays(bad, true)).toThrow();
    }
  });

  it("保留更长设置和其他字段，修复不记录普通请求的日志级别", () => {
    const prior = { maxDays: 365, minLevel: 4, maxDataSize: 123, logIP: false };
    const saved = logSettings(prior, 200);
    expect(saved).toEqual({ ...prior, minLevel: 0, logIP: true, logAuthId: true });
    expect(logSettings({ ...prior, minLevel: -4 }, 200).minLevel).toBe(-4);
    expect(() => logSettings(null, 200)).toThrow();
    expect(() => verifyLogs(saved, 365)).not.toThrow();
    for (const change of [{ maxDays: 180 }, { maxDays: 200 }, { logIP: false }, { logAuthId: false }, { minLevel: 4 }]) {
      expect(() => verifyLogs({ ...saved, ...change }, 365)).toThrow();
    }
    expect(() => verifyLogs(undefined, 200)).toThrow();
  });

  it("双站不再使用短期计数上限，挂载目录避免替换文件后读旧版本", () => {
    const file = readFileSync("proxy/Caddyfile", "utf8");
    expect(file.match(/log_append destination_ip \{http\.request\.local\.host\}/g)).toHaveLength(2);
    expect(file.match(/log_append destination_port \{http\.request\.local\.port\}/g)).toHaveLength(2);
    for (const site of ["main", "api"]) {
      const block = file.split("output file /var/log/caddy/access-" + site + ".log {")[1].split("}")[0];
      expect(block).toMatch(/roll_keep\s+2147483647\s/);
      expect(block).toMatch(/roll_keep_for\s+4800h\s/);
    }
    const compose = readFileSync("docker-compose.yml", "utf8");
    expect(compose).toContain("./proxy:/etc/caddy:ro");
    expect(compose).toContain("caddy_logs:/var/log/caddy");
    expect(compose).toContain("/etc/caddy/check.sh");
  });
});
