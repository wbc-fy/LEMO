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

it("国际安卓预览读取网页账号、草稿和队列时联验原站", () => {
  const root = "mobile/android/app/src/debug/";
  const app = root + "java/com/lemo67/app/";
  for (const path of [root + "assets/legacy-cabinet.js", app + "LegacyProbe.kt", app + "CabinetArchive.kt"]) {
    expect(productScope([path]).targets).toEqual(["web-cn", "android-global"]);
  }
  expect(productScope([app + "InternationalCommunity.kt"]).targets)
    .toEqual(["web-cn", "web-global", "android-global", "community"]);
});

it("区分国际收稿服务、共用预览页面和离线核验脚本", () => {
  for (const name of ["publications", "publication-files", "publication-preview", "publication-review", "publication-visibility", "publication-authority", "publication-review-evidence"]) {
    expect(productScope([`international/archive/${name}.mjs`]).targets).toEqual(["web-global", "community"]);
  }
  expect(productScope(["src/features/publish/PublicationPreview.tsx"]).targets)
    .toEqual([...pages, "community"]);
  for (const file of ["src/lib/edition/publication-query.ts", "src/lib/edition/publication-client.ts",
    "src/lib/edition/publication-content.ts", "international/archive/publication-read.mjs", "international/archive/publication-discussion.mjs", "src/lib/edition/publication-discussion.ts",
    "src/lib/edition/publication-interactions.ts"]) {
    expect(productScope([file])).toMatchObject({ targets: [...pages, "community"], unknown: [] });
  }
  expect(productScope(["scripts/edition-inventory.mjs", "scripts/verify-publication-recovery.mjs",
    "scripts/lib/publication-recovery.mjs"])).toMatchObject({ targets: [], unknown: [] });
  expect(productScope(["international/archive/publication-other.mjs"]).targets).toEqual(all);
});

it("国际论坛界面与国内授权入口、社区服务分开核对", () => {
  expect(productScope(["src/features/edition/Forum.tsx"]).targets).toEqual(["web-global"]);
  expect(productScope(["international/archive/mail.mjs"]).targets).toEqual(["web-global", "community"]);
  for (const file of ["src/features/edition/CommunityGate.tsx", "src/app/community/page.tsx", "international/archive/protocol.mjs"]) {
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
  for (const files of [[], ["backend/pb_hooks/guard.pb.js"], ["src/lib/pocketbase.ts"], ["src/app/me/privacy/page.tsx"]]) {
    expect(productScope(files).targets).toEqual(all);
  }
  const unknown = ["scripts/new-tool.mjs", "docs/../backend/x.md", "/mobile/file", "mobile//x", "tests/a\nb", "D:\\app"];
  const scope = productScope([...unknown, "mobile/android/build.gradle", unknown[0]]);
  expect(scope.targets).toEqual(all);
  expect(scope.unknown).toEqual(unknown.map(path => path.replaceAll("\\", "/")).sort());
  expect(scope.reasons.length).toBeGreaterThan(0);
});
