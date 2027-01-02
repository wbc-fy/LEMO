// @vitest-environment node
import { readFileSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";
import config from "../../next.config.mjs";
import { plan } from "../../scripts/ci-impact.mjs";
import { productScope } from "../../scripts/lib/product-scope.mjs";
import { workspaceFiles } from "../../scripts/lib/workspace-scope.mjs";
import { modelDependents } from "../../scripts/lib/model-dependents.mjs";
import { SRC, walk } from "../perf/import-graph";

const read = (file: string) => readFileSync(resolve(SRC, "..", file), "utf8");
const root = JSON.parse(read("package.json"));
const lock = JSON.parse(read("package-lock.json")).packages;
const packages: string[] = root.workspaces;

it("两站共用的原站镜像在安装前复制全部工作区清单", () => {
  expect(lock[""].workspaces).toEqual(packages);
  const targets = ["Dockerfile"].map(file => {
    const [before, install] = read(file).split("RUN npm ci");
    expect(install).toBeTruthy();
    return before.split(/\r?\n/);
  });
  for (const pkg of packages) {
    const { name, version, private: internal, exports, peerDependencies } = JSON.parse(read(pkg + "/package.json"));
    expect(name).toBe(pkg.replace("packages/", "@lemo/"));
    expect(internal).toBe(true);
    expect(version).toBe("0.1.0");
    expect(root.dependencies[name]).toBe(version);
    expect(lock["node_modules/" + name]).toEqual({ link: true, resolved: pkg });
    expect(realpathSync("node_modules/" + name)).toBe(realpathSync(pkg));
    expect(config.transpilePackages).toContain(name);
    for (const stage of targets) expect(stage).toContain("COPY " + pkg + "/package.json ./" + pkg + "/");
    expect(Object.keys(exports).length).toBeGreaterThan(0);
    for (const dest of Object.values<string>(exports)) {
      const path = pkg + "/" + dest.slice(2);
      for (const match of read(path).matchAll(/from\s+["'](@lemo\/[^/"']+|pocketbase)(?:\/[^"']*)?["']/g)) {
        const key = match[1];
        if (key === name) continue;
        expect(peerDependencies?.[key], path).toBe(root.dependencies[key]);
        expect(lock[pkg].peerDependencies[key], path).toBe(root.dependencies[key]);
      }
      if (/^packages\/(?:ui\/(?:Icons|mobileGesture|useTouchPress|useDrawerMotion)|model-library\/(?:kitLooks|kitLookRanking|searchRank|discovery)|viewer-3d\/(?:realAssets|workbenchStore|labelBridge|partColors|parts|SceneFit|ViewportModeRig|glbScene|PartMesh)|model-library\/(?:prices|tags|requests|search)|model-library\/kit(?:Catalog|Discovery|Matching|Product|Query|Recommendations|Text)|mascot\/(?:kaomoji|level|memory|store|entry|progress|conversation))\.tsx?$/.test(path)) {
        expect(workspaceFiles.has(path), path).toBe(false);
        expect(plan([path]).full, path).toBe(true);
        const scope = productScope([path]);
        expect(scope.unknown, path).toEqual([]);
        expect(scope.targets, path).toEqual(expect.arrayContaining(["web-cn", "web-global", "android-global", "android-cn", "pwa-cn"]));
        if (pkg.endsWith("viewer-3d")) expect(scope.targets).toContain("worker");
        if (pkg.endsWith("mascot")) expect(scope.targets).toContain("community");
        continue;
      }
      if (["packages/auth", "packages/api-client", "packages/community"].includes(pkg)) {
        expect(workspaceFiles.has(path), path).toBe(false);
        expect(productScope([path]).targets).toContain("community");
        continue;
      }
      if (path === "packages/assembly/sessions.ts") {
        expect(workspaceFiles.has(path)).toBe(false);
        expect(plan([path]).full).toBe(true);
        const scope = productScope([path]);
        expect(scope.unknown).toEqual([]);
        expect(scope.targets).toEqual(expect.arrayContaining(["web-cn","web-global","android-cn","android-global","pwa-cn"]));
        continue;
      }
      if (["packages/mod-parts/discovery.ts", "packages/mod-parts/designers.ts", "packages/cabinet/owner-record.ts", "packages/mod-parts/catalog.ts",
        "packages/cabinet/repository.ts", "packages/cabinet/identity.ts", "packages/mod-parts/authoring.ts",
        "packages/cabinet/filters.ts", "packages/cabinet/journal.ts", "packages/cabinet/offline.ts",
        "packages/cabinet/links.ts", "packages/mod-parts/links.ts", "packages/cabinet/photo-upload.ts", "packages/mod-parts/job-client.ts", "packages/mod-parts/model-upload.ts", "packages/mod-parts/jobs.ts",
        "packages/mod-parts/sort.ts", "packages/mod-parts/availability.ts"].includes(path)) {
        // 服务端查询、预览与加工状态影响多个业务模块，不能套用摆位或本地浏览的增量范围。
        expect(plan([path]).full, path).toBe(true);
        const scope = productScope([path]);
        expect(scope.unknown).toEqual([]);
        expect(scope.targets).toContain("worker");
        expect(scope.targets).toContain("web-cn");
        expect(scope.targets).toContain("web-global");
        continue;
      }
      expect(workspaceFiles.has(path), path).toBe(true);
      expect(productScope([path]).targets).toEqual(["web-cn", "web-global", "android-cn", "pwa-cn", "android-global"]);
    }
  }
});

it("真实调用方保留原入口，兼容层按包名使用共享实现", () => {
  expect(walk(["components/ui/Sheet.tsx"]).packages.has("@lemo/ui")).toBe(true);
  expect(read("packages/ui/useDrawerMotion.ts")).toContain('from "./drawerGesture"');
  for (const [entry, adapter, pkg] of [
    ["features/build/PartMesh", "features/build/partGeometry", "viewer-3d"],
    ["features/build/PartMesh", "features/build/partVisibility", "viewer-3d"],
    ["features/build/Viewport3D", "features/build/overviewLayout", "viewer-3d"],
    ["features/build/useBuildSession", "features/build/assemblyPlan", "assembly"],
    ["features/cabinet/BrowseTools", "features/cabinet/browse", "cabinet"],
    ["features/modparts/PlacementEditor", "features/modparts/placement", "mod-parts"],
    ["features/mascot/MascotPet", "features/mascot/tapLines", "mascot"],
  ]) {
    const source = entry + (/\/use/.test(entry) ? ".ts" : ".tsx");
    expect(walk([source]).files.has(resolve(SRC, adapter + ".ts")), entry).toBe(true);
    expect(walk([adapter + ".ts"]).packages.has("@lemo/" + pkg), adapter).toBe(true);
  }
});

it("安卓、安装清单和后台的产品范围仍覆盖原有消费者", () => {
  for (const [app, previous] of [
    ["apps/android-cn/index.ts", "mobile/capacitor.config.ts"],
    ["apps/pwa-cn/manifest.ts", "src/app/manifest.ts"],
    ["apps/pwa-cn/install.ts", "src/features/pwa/platform.ts"],
    ["apps/admin/AdminLoader.tsx", "src/app/admin/page.tsx"],
    ["packages/auth/authFlow.ts", "src/features/auth/authFlow.ts"],
    ["packages/api-client/records.ts", "src/lib/api/core/records.ts"],
    ["packages/community/messages.ts", "src/app/community/page.tsx"],
  ]) {
    expect(productScope([app]).unknown).toEqual([]);
    expect(productScope([app]).targets, app).toEqual(productScope([previous]).targets);
  }
});

it("核心包的构建清单与原站接收端仍需全端核对", () => {
  const paths = ["src/lib/server/shared-entry.ts", ...["auth", "cabinet", "community", "mod-parts"]
    .map(pkg => "packages/" + pkg + "/package.json")];
  for (const path of paths) {
    expect(plan([path]).full, path).toBe(true);
    expect(productScope([path]).unknown, path).toEqual([]);
    expect(productScope([path]).targets, path).toEqual(productScope(["package.json"]).targets);
  }
  expect(productScope(["src/lib/modPartAvailability.ts"]).targets)
    .toEqual(productScope(["packages/mod-parts/availability.ts"]).targets);
});

it("应用经原入口调用工作区实现，含原站评论与私信", () => {
  const sources = packages.flatMap(pkg => Object.values<string>(JSON.parse(read(pkg + "/package.json")).exports)
    .map(dest => pkg + "/" + dest.slice(2)));
  const { tests, callers } = modelDependents(ts, process.cwd(), sources);
  for (const path of ["src/components/ui/Sheet.tsx", "src/components/ui/MainShell.tsx",
    "src/features/build/WorkbenchDrawer.tsx", "src/features/modparts/useModPartDiscovery.ts", "src/lib/api/modparts/catalog.ts",
    "src/lib/searchRank.ts", "src/lib/kitLookRanking.ts", "src/lib/discovery.ts",
    "src/features/kits/Library.tsx", "src/components/ui/MobileExperience.tsx", "src/components/ui/Icons.tsx",
    "src/lib/api/core/site-refresh.ts", "src/lib/api/core/owner-record.ts",
    "src/lib/api/cabinet/identity.ts", "src/lib/api/modparts/catalog.ts", "src/lib/api/core/site-client.ts", "src/lib/server/shared-entry.ts",
    "src/lib/api/account.ts", "src/lib/api/cabinet/modTags.ts", "src/lib/api/modparts/authoring.ts",
    "src/lib/api/international.ts", "src/lib/api/cabinet/journal.ts", "src/features/cabinet/offline/sync.ts",
    "src/lib/cabinetPhotos.ts", "src/lib/api/modparts/model-upload.ts", "src/lib/api/modparts/jobs.ts",
    "src/lib/api/posts/publishing.ts", "src/lib/api/posts/local.ts", "src/lib/api/core/interaction-sync.ts",
    "src/lib/api/cabinet/repository.ts", "src/lib/api/posts/queries.ts", "src/features/feed/ThreadSection.tsx",
    "src/features/messages/ChatPane.tsx", "src/features/modparts/ModPartCard.tsx",
    "src/features/auth/useAuth.ts", "src/app/login/page.tsx", "src/lib/api/core/records.ts",
    "src/lib/timeoutSignal.ts", "src/lib/api/messages.ts", "src/lib/api/posts/comments.ts", "apps/admin/AdminLoader.tsx"]) {
    expect(callers).toContain(path);
  }
  for (const pkg of ["auth", "api-client", "community"]) {
    expect(tests).toContain("tests/lib/workspace-" + pkg + ".test.ts");
  }
  for (const path of workspaceFiles.keys()) {
    if (path.startsWith("tests/lib/workspace-")) expect(tests).toContain(path);
  }
  expect(tests).toContain("tests/liveKitNotes.test.ts");
}, 30000);
