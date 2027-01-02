import { execFileSync } from "node:child_process";
import { expect, it } from "vitest";
import { productScope } from "../../scripts/lib/product-scope.mjs";

const pages = ["web-cn", "web-global", "android-cn", "pwa-cn", "android-global"];
const all = [...pages, "community", "worker"];

it("安卓桥接和离线同步要联验，检查脚本自身不改变交付目标", () => {
  expect(productScope(["mobile/android/app/src/main/java/com/lemo67/app/CabinetUpload.java"]).targets)
    .toEqual(["web-cn", "web-global", "android-cn", "android-global"]);
  expect(productScope(["src/lib/nativeCabinet.ts"]).targets).toEqual(["web-cn", "web-global", "android-cn", "android-global"]);
  expect(productScope(["src/lib/cabinetPhotos.ts"]).targets).toEqual(pages);
  expect(productScope(["scripts/product-impact.mjs", "scripts/lib/media-plan.mjs"]).targets).toEqual([]);
});

it("按真实消费者区分安卓、PWA 与两站共用的页面", () => {
  expect(productScope(["mobile\\android\\app\\build.gradle"])).toMatchObject({
    targets: ["android-cn", "android-global"], shared: true, unknown: [],
  });
  expect(productScope(["public/lemo-push.js", "src/app/manifest.ts"]).targets)
    .toEqual(["web-cn", "web-global", "pwa-cn"]);
  for (const file of ["src/features/pwa/WebApp.tsx", "src/app/page.tsx", "src/components/ui/MainShell.tsx"]) {
    expect(productScope([file])).toMatchObject({ targets: pages, shared: true });
  }
});

it("国际安卓原生入口读取网页账号、草稿和队列时联验原站", () => {
  const root = "mobile/android/app/src/debug/";
  const app = root + "java/com/lemo67/app/";
  for (const path of [root + "assets/legacy-cabinet.js", app + "LegacyProbe.kt", app + "CabinetArchive.kt",
    app + "LegacyHandoff.kt", app + "ShelfLegacyForms.kt","tests/pocketbase/android-handoff.mjs",
    "mobile/android/app/src/androidTest/java/com/lemo67/app/ShelfHandoffTest.kt"]) {
    expect(productScope([path]).targets).toEqual(["web-cn", "web-global", "android-global",
      ...(path.endsWith("ShelfLegacyForms.kt") ? ["android-pocket"] : [])]);
  }
  expect(productScope([app + "InternationalCommunity.kt"]).targets)
    .toEqual(["web-cn", "web-global", "android-global", "community"]);
});
it("已移除的独立服务若重新出现应触发全量核对", () => {
  expect(productScope(["scripts/edition-inventory.mjs"])).toMatchObject({ targets: [], unknown: [] });
  expect(productScope(["international/archive/publication-other.mjs"]).targets).toEqual([...all, "android-pocket"]);
});

it("授权和公共接口需同时核对网页与服务端", () => {
  for (const file of ["src/features/edition/CommunityGate.tsx", "src/app/community/page.tsx", "src/lib/edition/business.ts"]) {
    expect(productScope([file]).targets).toEqual([...pages, "community"]);
  }
});

it("多个产品取并集，顺序与重复项不改变判断，改件上传还要验证加工服务", () => {
  const files = ["worker/process.mjs", "mobile/capacitor.config.ts", "worker/process.mjs"];
  expect(productScope(files)).toMatchObject({ targets: ["android-cn", "android-global", "worker"], shared: true });
  expect(productScope(files)).toEqual(productScope(files.slice(0, 2).reverse()));
  expect(productScope(["src/lib/api/modparts/model-upload.ts"]).targets).toEqual([...pages, "worker"]);
  expect(productScope(["src/lib/api/modparts/authoring.ts"]).targets).toEqual([...pages, "worker"]);
});

it("纯说明或测试不发布，帮助中心是运行时知识输入", () => {
  expect(productScope(["docs/WEB-EDITIONS.md", "international/README.md", "tests/ui/example.test.tsx"]))
    .toMatchObject({ targets: [], shared: false, unknown: [] });
  expect(productScope(["docs/help/guide.md"]).targets).toEqual(pages);
});

it("权限、共享契约、缺失或异常输入保守扩大，不因说明目录掩盖路径越界", () => {
  for (const files of [ ["backend/pb_hooks/guard.pb.js"], ["src/lib/pocketbase.ts"], ["src/app/me/privacy/page.tsx"]]) {
    expect(productScope(files).targets).toEqual(all);
  }
  const unknown = ["scripts/new-tool.mjs", "docs/../backend/x.md", "/mobile/file", "mobile//x", "tests/a\nb", "D:\\app"];
  const scope = productScope([...unknown, "mobile/android/build.gradle", unknown[0]]);
  expect(scope.targets).toEqual([...all, "android-pocket"]);
  expect(productScope([]).targets).toEqual(scope.targets);
  expect(scope.unknown).toEqual(unknown.map(path => path.replaceAll("\\", "/")).sort());
  expect(scope.reasons.length).toBeGreaterThan(0);
});

it("随身独立交付，共用代码和根工作流覆盖实际原生消费者", () => {
  expect(productScope(["mobile/android/pocket/build.gradle"]).targets).toEqual(["android-pocket"]);
  expect(productScope(["mobile/android/shared/java/com/lemo67/app/KitBrowser.kt"]).targets)
    .toEqual(["android-global", "android-pocket"]);
  expect(productScope([".github/workflows/android-app.yml"]).targets)
    .toEqual(["android-cn", "android-global", "android-pocket"]);
  expect(productScope(["mobile/android/app/src/international/AndroidManifest.xml"]).targets).toEqual(["android-global"]);
  expect(productScope(["mobile/android/app/src/debug/java/com/lemo67/app/ShelfMutations.kt"]).targets)
    .toEqual(["web-cn", "android-global", "android-pocket"]);
});

it("共享检索与验证脚本都有明确影响范围", () => {
  const modules = ["kitLooks", "photoRank", "searchDiscovery", "siteDiscovery"];
  for (const name of modules)
    expect(productScope(["src/lib/" + name + ".server.ts"])).toMatchObject({targets:pages, unknown:[]});
  expect(productScope(["src/lib/agent/session.ts"])).toMatchObject({targets:all, unknown:[]});
  expect(productScope(["scripts/ci-impact.mjs", "scripts/lib/route-parity.mjs", "scripts/lib/model-dependents.mjs"]))
    .toMatchObject({targets:[], unknown:[]});
});

it("离线目录触达网页和两个原生包，在线解析不影响随身版", () => {
  expect(productScope(["src/lib/kitReleaseSeed.json"])).toMatchObject({ targets:[...pages,"android-pocket"], unknown:[] });
  expect(productScope(["src/app/api/kit-releases/resolve/route.ts"]).targets).toEqual(pages);
});

it("产品源码目录的已跟踪输入都有明确映射，新目录仍按未知处理", () => {
  const files = execFileSync("git", ["ls-files","-z","apps","packages","mobile","src","backend","services","worker"],
    { encoding:"utf8", windowsHide:true }).split("\0").filter(Boolean);
  expect(files).toContain("src/lib/collectionTags.ts");
  expect(productScope(files).unknown).toEqual([]);
  for (const file of ["collectionTags","kitLines","kitReleases","kitIndex.server"]) {
    expect(productScope(["src/lib/"+file+".ts"]).targets).toEqual(pages);
  }
  expect(productScope(["src/lib/new-unclassified.ts"]).unknown).toHaveLength(1);
});

it("随身原生按 Gradle 源集联验，保留各自的身份入口", () => {
  const root = "mobile/android/app/src/debug/java/com/lemo67/app/";
  for (const file of ["ShelfEditor.kt","ShelfSetDraft.kt","ShelfDatabase.java","SignIn.kt","NativeAccount.kt","BackgroundGuide.kt"])
    expect(productScope([root + file]).targets).toContain("android-pocket");
  for (const file of ["ShelfIntegrations.kt","NativeActivity.kt","LegacyHandoff.kt","LegacyProbe.kt"])
    expect(productScope([root + file]).targets).not.toContain("android-pocket");
  expect(productScope(["src/features/cabinet/coverPresets.json"]).targets).toEqual([...pages,"android-pocket"]);
  expect(productScope([".github/workflows/vertical.yml"]).targets).toEqual(["web-cn","web-global","android-global"]);
});
