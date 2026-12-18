import { afterEach, expect, it, vi } from "vitest";
import { GET } from "../../src/app/api/kit-previews/route";

vi.mock("../../src/app/kits/previews", () => ({
  kitCovers: async () => ({
    abc123456789xyz: { image: "/api/kit-covers/abc123456789xyz-0123456789abcdef0123.jpg", site: "测试" },
    local: { image: "/local.webp", site: "本机" },
  }),
}));

afterEach(() => vi.unstubAllEnvs());

it("仅正式清单的缩略图直达 CDN，原地址可回退，签名密钥不下发", async () => {
  vi.stubEnv("LEMO_MOD_DELIVERY", "cdn_auth");
  vi.stubEnv("CDN_MODS_BASE", "https://cdn.example.org");
  vi.stubEnv("CDN_MODS_AUTH_KEY", "test-only-secret");
  const request = new Request("http://localhost/api/kit-previews?ids=abc123456789xyz,local");
  const rows = await (await GET(request)).json();
  expect(rows.local.thumbnail).toBeUndefined();
  expect(rows.abc123456789xyz.image).toMatch(/^\/api\/kit-covers\//);
  const url = new URL(rows.abc123456789xyz.thumbnail);
  expect(url.pathname).toBe("/mod-parts/kit-covers/abc123456789xyz-0123456789abcdef0123-thumb.webp");
  expect(url.searchParams.has("auth_key")).toBe(true);
  expect(JSON.stringify(rows)).not.toContain("test-only-secret");
  vi.stubEnv("CDN_MODS_AUTH_KEY", "");
  expect((await (await GET(request)).json()).abc123456789xyz.thumbnail).toBeUndefined();
});
