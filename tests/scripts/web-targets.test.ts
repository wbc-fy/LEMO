// @vitest-environment node
import { expect, it, vi } from "vitest";
import { webBuildEdition, webTargets } from "../../apps/web.mjs";
import nextConfig from "../../next.config.mjs";
import { productScope } from "../../scripts/lib/product-scope.mjs";

it("两个构建入口沿用原版参数，只有国内目标对指定国际来源提供共享接口响应头", async () => {
  const cn = webTargets.get("web-cn")!.edition;
  const global = webTargets.get("web-global")!.edition;
  expect([cn, global]).toEqual(["cn", "legacy"]);
  try {
    for (const edition of [cn, global, "international", "unknown", undefined]) {
      vi.stubEnv("NEXT_PUBLIC_LEMO_EDITION", edition);
      for (const origin of ["https://lemo67.net", "https://example.invalid"]) {
        vi.stubEnv("NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN", origin);
        const rules = await nextConfig.headers!();
        const cors = rules.filter(rule => rule.source === "/api/search/kits");
        expect(cors).toHaveLength(edition === cn && origin === "https://lemo67.net" ? 1 : 0);
      }
    }
  } finally {
    vi.unstubAllEnvs();
  }
});

it("两个价格实现和兼容入口都要核对两站、国内安卓壳和 PWA", () => {
  for (const root of ["packages/model-library", "src/lib"]) {
    for (const name of ["kitPrices", "kitMarketBars"]) {
      expect(productScope([root + "/" + name + ".ts"]).targets)
        .toEqual(["web-cn", "web-global", "android-cn", "pwa-cn", "android-global"]);
    }
  }
});

it("共享完整站选择原站页面，旧目标和错误参数不能串用", () => {
  const shared = { NEXT_PUBLIC_LEMO_SHARED_ACCOUNT: "1", NEXT_PUBLIC_LEMO_BACKEND: "pocketbase" };
  expect(webBuildEdition("web-global", shared)).toBe("legacy");
  for (const env of [{}, { NEXT_PUBLIC_LEMO_SHARED_ACCOUNT: "0" }, { NEXT_PUBLIC_LEMO_EDITION: "legacy" }])
    expect(() => webBuildEdition("web-global", env)).toThrow("NEXT_PUBLIC_LEMO_SHARED_ACCOUNT=1");
  expect(() => webBuildEdition("web-global", { NEXT_PUBLIC_LEMO_EDITION: "international" })).toThrow();
  expect(webBuildEdition("web-cn", {})).toBe("cn");
  expect(webBuildEdition("web-cn", shared)).toBe("cn");
  expect(() => webBuildEdition("web-cn", { ...shared, NEXT_PUBLIC_LEMO_EDITION: "legacy" })).toThrow();
  for (const value of [{ NEXT_PUBLIC_LEMO_EDITION: "international" }, { NEXT_PUBLIC_LEMO_BACKEND: "mock" },
    { NEXT_PUBLIC_LEMO_SHARED_ACCOUNT: "true" }]) {
    expect(() => webBuildEdition("web-global", { ...shared, ...value })).toThrow();
  }
});

it("正式双库构建拒绝丢失开关、工具库串站和原站误作国际部署", () => {
  const cn = {NEXT_PUBLIC_POCKETBASE_URL:"https://api.lemo67.com",NEXT_PUBLIC_LEMO_BACKEND:"pocketbase"};
  expect(()=>webBuildEdition("web-cn",cn)).toThrow("国内工具站");
  const pair = {...cn,NEXT_PUBLIC_LEMO_SHARED_ACCOUNT:"1"};
  for (const origin of [undefined, "https://lemo67.com", "https://example.org"])
    expect(()=>webBuildEdition("web-cn",{...pair,NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN:origin})).toThrow("国内工具站");
  expect(webBuildEdition("web-cn",{...pair,NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN:"https://lemo67.net"})).toBe("cn");
  const full = {...cn,NEXT_PUBLIC_POCKETBASE_URL:"https://api.lemo67.net",NEXT_PUBLIC_LEMO_SHARED_ACCOUNT:"1",
    NEXT_PUBLIC_LEMO_DOMESTIC_ORIGIN:"https://lemo67.com",NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN:"https://lemo67.net",
    NEXT_PUBLIC_LEMO_TOOL_PB_URL:cn.NEXT_PUBLIC_POCKETBASE_URL};
  expect(webBuildEdition("web-global",full)).toBe("legacy");
  expect(()=>webBuildEdition("web-global",{...full,NEXT_PUBLIC_LEMO_TOOL_PB_URL:full.NEXT_PUBLIC_POCKETBASE_URL})).toThrow("国际站");
  expect(()=>webBuildEdition("web-global",{...cn,NEXT_PUBLIC_LEMO_SHARED_ACCOUNT:"1"})).toThrow("国内工具站");
});
