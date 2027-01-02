// @vitest-environment node
import { readFileSync, readdirSync } from "node:fs";
import ts from "typescript";
import { afterEach, expect, it, vi } from "vitest";
import { checkProductNode } from "../../scripts/lib/model-dependents.mjs";
import { webTargets, webBuildEdition } from "../../apps/web.mjs";
import { allowsSyncOrigin, publishedThumbnailEnabled } from "@/lib/edition/product";
import { capabilities } from "@/lib/edition/capabilities";

const flags = vi.hoisted(() => ({ tools: false, domestic: false }));
vi.mock("@/lib/api/core/site-routing", () => ({ get toolsOnly() { return flags.tools; } }));
vi.mock("@/lib/config", () => ({ get domesticEdition() { return flags.domestic; } }));
afterEach(() => { vi.unstubAllEnvs(); });

it("国内和完整站只提供构建常量，共用同一份 Next 页面", () => {
  const { scripts } = JSON.parse(readFileSync("package.json", "utf8"));
  for (const [target, edition, servesSharedApi] of [["web-cn", "cn", true], ["web-global", "legacy", false]] as const) {
    expect(scripts["build:" + target]).toBe("node apps/build.mjs " + target);
    const dir = "apps/" + target;
    expect(readdirSync(dir)).toEqual(["index.mjs"]);
    const source = ts.createSourceFile("index.mjs", readFileSync(dir + "/index.mjs", "utf8"), ts.ScriptTarget.Latest);
    for (const node of source.statements) {
      expect(ts.isVariableStatement(node)).toBe(true);
      if (!ts.isVariableStatement(node)) continue;
      for (const item of node.declarationList.declarations) {
        expect(item.initializer).toBeDefined();
        expect([ts.SyntaxKind.StringLiteral, ts.SyntaxKind.TrueKeyword, ts.SyntaxKind.FalseKeyword]).toContain(item.initializer!.kind);
      }
    }
    const env = { NEXT_PUBLIC_LEMO_SHARED_ACCOUNT: "1", NEXT_PUBLIC_LEMO_BACKEND: "pocketbase" };
    expect(webBuildEdition(target, env)).toBe(edition);
    expect(webTargets.get(target)).toMatchObject({ edition, servesSharedApi });
  }
});

it.each([["cn", true, true], ["legacy", false, false], ["未配对国内", false, true]] as const)(
  "%s 按功能裁剪，不将账号配对和发行地混为一谈", (_, tools, domestic) => {
    Object.assign(flags, { tools, domestic });
    expect(capabilities.discussion).toBe(!tools);
    expect(capabilities.communitySearch).toBe(!tools);
    expect(capabilities.memberPartPublishing).toBe(!tools);
    expect(capabilities.privateMessages).toBe(!domestic);
    expect(capabilities.guestbookWrite).toBe(!domestic);
    expect(capabilities.managePairing).toBe(domestic);
  },
);

it("缩略图只给启用媒体的配对完整站，跨站同步仅接收指定来源", () => {
  for (const edition of ["cn", "legacy", undefined]) for (const pair of ["0", "1"]) for (const media of ["0", "1"]) {
    vi.stubEnv("NEXT_PUBLIC_LEMO_EDITION", edition);
    vi.stubEnv("NEXT_PUBLIC_LEMO_SHARED_ACCOUNT", pair);
    vi.stubEnv("NEXT_PUBLIC_LEMO_MEDIA", media);
    vi.stubEnv("NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN", "https://lemo67.net");
    expect(publishedThumbnailEnabled()).toBe(edition === "legacy" && pair === "1" && media === "1");
    expect(allowsSyncOrigin("https://lemo67.net")).toBe(edition === "cn");
    expect(allowsSyncOrigin("https://lemo67.net.invalid")).toBe(false);
    expect(allowsSyncOrigin(null)).toBe(false);
    vi.stubEnv("NEXT_PUBLIC_LEMO_COMMUNITY_ORIGIN", "");
    expect(allowsSyncOrigin("https://lemo67.net")).toBe(false);
  }
});

it.each(["process.env.NEXT_PUBLIC_LEMO_EDITION", 'process.env["NEXT_PUBLIC_LEMO_SHARED_ACCOUNT"]',
  'import { toolsOnly as local } from "@/lib/api/core/site-routing"', "config.domesticEdition",
  'import { sharedAccount as paired } from "@/lib/api/core/site-routing"', 'routing["pairedSite"]',
  "product.pairingRequested()", "accountMode()", "configuredRoutes()"])(
  "拒绝页面自行选择发行版本 %s", code => {
    for (const path of ["src/features/kits/KitDetail.tsx", "src/app/api/search/kits/route.ts", "src/components/ui/MainShell.tsx"]) {
      function visit(node: ts.Node) {
        checkProductNode(ts, path, node);
        ts.forEachChild(node, visit);
      }
      expect(() => visit(ts.createSourceFile("page.tsx", code, ts.ScriptTarget.Latest))).toThrow(/发行配置|功能配置/);
    }
  },
);
