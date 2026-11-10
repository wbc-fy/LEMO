/**
 * M1-f 播放链路解析（src/lib/modDelivery.ts）契约测试。
 * 冻结三件事：Type A 签名字面量（换算法/换拼接顺序当场红）、开关回落矩阵
 * （cdn_auth 缺凭据必须落回 presigned，不许 503 也不许带病上路）、有效期不另拍数字
 * （两条腿都 = modGlbConfig.readExpiresSec）。
 * 真边缘验签走 2026-11-10 探针（CHANGELOG 同日期小节），这里只锁本地算法面。
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { modDeliveryMode, resolveModGlbUrl, signTypeA } from "../../src/lib/modDelivery";

const KEY = "mod-parts/u/x.glb";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("signTypeA：阿里云 URL 鉴权 Type A 字面量", () => {
  it("格式 = 时间戳-rand-uid-md5，rand/uid 恒 0（边缘按段解析，段数不对直接拒）", () => {
    expect(signTypeA("/" + KEY, "testkey", 1700000000)).toMatch(/^\d+-0-0-[0-9a-f]{32}$/);
  });

  it("冻结向量：md5(路径-时间戳-rand-uid-KEY) 的拼接顺序不许 drift", () => {
    // 2026-11-10 用 node:crypto 独立算出后钉死在这里
    expect(signTypeA("/" + KEY, "testkey", 1700000000)).toBe("1700000000-0-0-9bda76f91f9b1989ec32c58d349b96e6");
  });

  it("KEY 或时间戳任一变 → 签名变（防常量串假实现）", () => {
    expect(signTypeA("/" + KEY, "otherkey", 1700000000)).not.toBe(signTypeA("/" + KEY, "testkey", 1700000000));
    expect(signTypeA("/" + KEY, "testkey", 1700000001)).not.toBe(signTypeA("/" + KEY, "testkey", 1700000000));
  });
});

describe("开关回落矩阵：LEMO_MOD_DELIVERY × 凭据齐缺", () => {
  const ossEnv = {
    OSS_MODS_AK: "ak",
    OSS_MODS_SK: "sk",
    OSS_MODS_BUCKET: "lemo-mods-hb2",
    OSS_MODS_ENDPOINT: "oss-cn-beijing.aliyuncs.com",
  };

  it("未设开关 = presigned（默认腿，今天就能跑）", () => {
    vi.stubEnv("LEMO_MOD_DELIVERY", "");
    expect(modDeliveryMode()).toBe("presigned");
  });

  it("cdn_auth 且凭据齐 → CDN 域 + auth_key，路径逐段编码、/ 保留", () => {
    vi.stubEnv("LEMO_MOD_DELIVERY", "cdn_auth");
    vi.stubEnv("CDN_MODS_BASE", "https://mods.lemo67.com/"); // 带尾斜杠也要被吃掉
    vi.stubEnv("CDN_MODS_AUTH_KEY", "testkey");
    const link = resolveModGlbUrl(KEY);
    expect(link?.via).toBe("cdn_auth");
    expect(link?.url.startsWith(`https://mods.lemo67.com/${KEY}?auth_key=`)).toBe(true);
    const now = Math.floor(Date.now() / 1000);
    expect(link!.expiresAt).toBeGreaterThanOrEqual(now + 3599);
    expect(link!.expiresAt).toBeLessThanOrEqual(now + 3601);
  });

  it("cdn_auth 但鉴权 KEY 没配 → 回落 presigned（缺凭据环境不该 503，本地栈/回滚镜像靠这条活）", () => {
    vi.stubEnv("LEMO_MOD_DELIVERY", "cdn_auth");
    vi.stubEnv("CDN_MODS_BASE", "https://mods.lemo67.com");
    vi.stubEnv("CDN_MODS_AUTH_KEY", "");
    for (const [k, v] of Object.entries(ossEnv)) vi.stubEnv(k, v);
    const link = resolveModGlbUrl(KEY);
    expect(link?.via).toBe("presigned");
    expect(link?.url).toContain("lemo-mods-hb2.oss-cn-beijing.aliyuncs.com");
  });

  it("cdn_auth 但 BASE 是占位符 → 同样回落（<…> 等同未配置，oss.ts 同款判据）", () => {
    vi.stubEnv("LEMO_MOD_DELIVERY", "cdn_auth");
    vi.stubEnv("CDN_MODS_BASE", "<你的CDN域名>");
    vi.stubEnv("CDN_MODS_AUTH_KEY", "testkey");
    for (const [k, v] of Object.entries(ossEnv)) vi.stubEnv(k, v);
    expect(resolveModGlbUrl(KEY)?.via).toBe("presigned");
  });

  it("两条腿都缺凭据 → null（调用方降级诚实 503，不签假 URL）", () => {
    vi.stubEnv("LEMO_MOD_DELIVERY", "cdn_auth");
    vi.stubEnv("CDN_MODS_BASE", "");
    vi.stubEnv("CDN_MODS_AUTH_KEY", "");
    vi.stubEnv("OSS_MODS_AK", "");
    expect(resolveModGlbUrl(KEY)).toBeNull();
  });
});
