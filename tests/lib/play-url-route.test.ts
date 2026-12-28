/**
 * R-09 真实 play-url 路由授权矩阵（不访问 OSS；签名用 dummy 凭据在本地计算）。
 * 覆盖：online/display/original × 游客/作者/管理员 × prefer/processed/STL。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/* 路由动态 import next/server + 多次模块重置；全量并发时 5s 默认超时不够。 */
vi.setConfig({ testTimeout: 30_000 });

const AUTHOR = "author000000001";
const OTHER = "other0000000001";
const BASE_ROW = {
  authorId: AUTHOR,
  glbKey: `mod-parts/${AUTHOR}/ticket-abc.glb`,
  processedKey: `mod-parts/${AUTHOR}/ticket-abc.processed.v1.glb`,
  license: "original",
};

type Row = typeof BASE_ROW & { glbKey: string; processedKey: string; license: string };

function mockFetch(row: Row, opts: { uid?: string; admin?: boolean } = {}) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/auth-refresh")) {
      if (!opts.uid) return new Response("{}", { status: 401 });
      return Response.json({ token: "t", record: { id: opts.uid } });
    }
    if (url.includes("/api/lemo/self-flags")) {
      return Response.json({ ok: true, isAdmin: Boolean(opts.admin) });
    }
    if (url.includes("/api/collections/mod_parts/records/")) {
      return Response.json(row);
    }
    return new Response("not found", { status: 404 });
  });
}

async function callRoute(
  headers: Record<string, string> = {},
  prefer: "processed" | "original" = "processed",
  partId = "part00000000001",
) {
  const { GET } = await import("../../src/app/api/mod-parts/play-url/route");
  return GET(new Request(`http://web.test/api/mod-parts/play-url?partId=${partId}&prefer=${prefer}`, { headers }));
}

describe("R-09 play-url 授权矩阵", () => {
  beforeEach(() => {
    vi.resetModules();
    process.env.OSS_MODS_AK = "test-ak";
    process.env.OSS_MODS_SK = "test-sk";
    process.env.OSS_MODS_BUCKET = "test-bucket";
    process.env.OSS_MODS_ENDPOINT = "oss-cn-test.aliyuncs.com";
    process.env.LEMO_MOD_DELIVERY = "presigned";
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.OSS_MODS_AK;
    delete process.env.OSS_MODS_SK;
    delete process.env.OSS_MODS_BUCKET;
    delete process.env.OSS_MODS_ENDPOINT;
  });

  it("版权停发同时拦截展示档和原始档，正常签名最长五分钟", async () => {
    const paused = { ...BASE_ROW, rightsPaused: true };
    vi.stubGlobal("fetch", mockFetch(paused));
    for (const prefer of ["processed", "original"] as const) {
      expect((await callRoute({}, prefer)).status).toBe(403);
    }
    vi.stubGlobal("fetch", mockFetch(BASE_ROW));
    const res = await callRoute({}, "original");
    expect(res.headers.get("cache-control")).toContain("no-store");
    const oss = await res.json();
    expect(oss.expiresAt - Date.now() / 1000).toBeLessThanOrEqual(300);
    expect(Number(new URL(oss.url).searchParams.get("Expires"))).toBeCloseTo(oss.expiresAt, -1);
    vi.stubEnv("LEMO_MOD_DELIVERY", "cdn_auth");
    vi.stubEnv("CDN_MODS_BASE", "https://cdn.example.invalid");
    vi.stubEnv("CDN_MODS_AUTH_KEY", "test-key");
    try {
      const cdn = await (await callRoute({}, "processed")).json();
      const issued = Number(new URL(cdn.url).searchParams.get("auth_key")?.split("-")[0]);
      const { modGlbConfig } = await import("../../src/lib/config");
      expect(issued + modGlbConfig.readExpiresSec).toBe(cdn.expiresAt);
      expect(cdn.expiresAt - Date.now() / 1000).toBeLessThanOrEqual(300);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("游客 online + prefer=original → 403", async () => {
    vi.stubGlobal("fetch", mockFetch({ ...BASE_ROW, license: "online" }));
    const res = await callRoute({ "x-forwarded-for": "198.51.100.1" }, "original");
    expect(res.status).toBe(403);
  });

  it("游客 display + prefer=original → 403", async () => {
    vi.stubGlobal("fetch", mockFetch({ ...BASE_ROW, license: "display" }));
    const res = await callRoute({ "x-forwarded-for": "198.51.100.2" }, "original");
    expect(res.status).toBe(403);
  });

  it("游客 online + 有 processed → 200 且签名 URL 是 processed", async () => {
    vi.stubGlobal("fetch", mockFetch({ ...BASE_ROW, license: "online" }));
    const res = await callRoute({ "x-forwarded-for": "198.51.100.3" });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.kind).toBe("processed");
    expect(body.url).toContain("OSSAccessKeyId=test-ak");
    expect(body.url).toContain("Signature=");
    expect(body.url).toContain(".processed.v1.glb");
  });

  it("游客 display + 无 processed → 404（不得回落原始件）", async () => {
    vi.stubGlobal("fetch", mockFetch({ ...BASE_ROW, license: "display", processedKey: "" }));
    const res = await callRoute({ "x-forwarded-for": "198.51.100.4" });
    expect(res.status).toBe(404);
  });

  it("游客 display + STL 无 processed → 404", async () => {
    vi.stubGlobal("fetch", mockFetch({
      ...BASE_ROW, license: "display", processedKey: "",
      glbKey: `mod-parts/${AUTHOR}/ticket-abc.stl`,
    }));
    const res = await callRoute({ "x-forwarded-for": "198.51.100.5" });
    expect(res.status).toBe(404);
  });

  it("作者 online 无 processed → 200 original（自检）", async () => {
    vi.stubGlobal("fetch", mockFetch({ ...BASE_ROW, license: "online", processedKey: "" }, { uid: AUTHOR }));
    const res = await callRoute({
      authorization: "Bearer author-token", "x-forwarded-for": "198.51.100.6",
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.kind).toBe("original");
  });

  it("管理员 display 无 processed → 200 original（运营）", async () => {
    vi.stubGlobal("fetch", mockFetch({ ...BASE_ROW, license: "display", processedKey: "" }, { uid: OTHER, admin: true }));
    const res = await callRoute({
      authorization: "Bearer admin-token", "x-forwarded-for": "198.51.100.7",
    });
    expect(res.status).toBe(200);
    expect((await res.json()).kind).toBe("original");
  });

  it("非作者普通用户 online prefer=original → 403", async () => {
    vi.stubGlobal("fetch", mockFetch({ ...BASE_ROW, license: "online" }, { uid: OTHER }));
    const res = await callRoute({
      authorization: "Bearer other-token", "x-forwarded-for": "198.51.100.8",
    }, "original");
    expect(res.status).toBe(403);
  });

  it("original 游客 prefer=original → 200 original", async () => {
    vi.stubGlobal("fetch", mockFetch(BASE_ROW));
    const res = await callRoute({ "x-forwarded-for": "198.51.100.9" }, "original");
    expect(res.status).toBe(200);
    expect((await res.json()).kind).toBe("original");
  });

  it("无效 token → 401", async () => {
    vi.stubGlobal("fetch", mockFetch(BASE_ROW));
    const res = await callRoute({
      authorization: "Bearer bad-token", "x-forwarded-for": "198.51.100.10",
    });
    expect(res.status).toBe(401);
  });

  it("CDN 鉴权腿：cdr_auth 模式返回 auth_key 签名（不访问 CDN）", async () => {
    process.env.LEMO_MOD_DELIVERY = "cdn_auth";
    process.env.CDN_MODS_BASE = "https://mods.example.test";
    process.env.CDN_MODS_AUTH_KEY = "cdn-master-key";
    vi.stubGlobal("fetch", mockFetch(BASE_ROW));
    const res = await callRoute({ "x-forwarded-for": "198.51.100.11" }, "original");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.via).toBe("cdn_auth");
    expect(body.url).toContain("https://mods.example.test/");
    expect(body.url).toMatch(/auth_key=\d+-0-0-[a-f0-9]{32}/);
    delete process.env.CDN_MODS_BASE;
    delete process.env.CDN_MODS_AUTH_KEY;
  });

  it("认证后按 uid 限流：同账号换 IP 仍 429，不同账号不受影响", async () => {
    const uid = "limituser0000001";
    vi.stubGlobal("fetch", mockFetch(BASE_ROW, { uid }));
    let last = 0;
    for (let i = 0; i < 65; i += 1) {
      last = (await callRoute({
        authorization: "Bearer token-" + uid,
        "x-forwarded-for": `198.51.101.${i % 200}`,
      })).status;
    }
    expect(last).toBe(429);

    vi.stubGlobal("fetch", mockFetch(BASE_ROW, { uid: "otheruser0000001" }));
    const other = await callRoute({
      authorization: "Bearer token-other", "x-forwarded-for": "198.51.102.1",
    });
    expect(other.status).toBe(200);
  });

  it("同 IP 高频 → 429（签名接口限流）", async () => {
    vi.stubGlobal("fetch", mockFetch(BASE_ROW));
    const ip = "198.51.100.200";
    let last = 0;
    for (let i = 0; i < 125; i += 1) {
      const res = await callRoute({ "x-forwarded-for": ip });
      last = res.status;
    }
    expect(last).toBe(429);
  });
});
