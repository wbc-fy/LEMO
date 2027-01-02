import { workspaceFiles } from "./workspace-scope.mjs";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { existsSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";

// impact 在 npm ci 前运行。仅工作区增量需要编译器，按根锁文件安装这一项，禁用生命周期脚本。
export function loadCompiler(ci = false) {
  const require = createRequire(import.meta.url);
  if (!ci || process.env.GITHUB_ACTIONS !== "true") return require("typescript");
  const dir = mkdtempSync(resolve(tmpdir(), "lemo-impact-"));
  try {
    const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
    const compiler = lock.packages["node_modules/typescript"];
    const manifest = { private: true, devDependencies: { typescript: compiler.version } };
    writeFileSync(resolve(dir, "package.json"), JSON.stringify(manifest));
    writeFileSync(resolve(dir, "package-lock.json"), JSON.stringify({
      lockfileVersion: lock.lockfileVersion, packages: { "": manifest, "node_modules/typescript": compiler },
    }));
    const npm = process.platform === "win32"
      ? [process.execPath, resolve(dirname(process.execPath), "node_modules/npm/bin/npm-cli.js")] : ["npm"];
    execFileSync(npm[0], [...npm.slice(1), "ci", "--ignore-scripts", "--include=dev", "--no-audit", "--no-fund"],
      { cwd: dir, windowsHide: true, timeout: 90000 });
    return createRequire(resolve(dir, "package.json"))("typescript");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// 这些读写模块仍走全量。跨包只允许指定的类型契约，运行时只认列出的同包导出和前端依赖。
const iconGroups = ["base", "actions", "art", "nav", "social", "states", "views"];
const contracts = new Map([
  ["packages/mod-parts/discovery.ts", ["@lemo/api-client/domain"]],
  ["packages/mod-parts/designers.ts", ["@lemo/api-client/records"]],
  ["packages/ui/icons/base.tsx", ["react"]],
  ["packages/model-library/discovery.ts", ["@lemo/api-client/domain", "./kitLooks"]],
  ["packages/model-library/kitLookRanking.ts", ["./kitLooks"]],
  ["packages/model-library/searchRank.ts", ["@lemo/api-client/domain"]],
  ["packages/model-library/search.ts", ["pocketbase", "@lemo/api-client/domain", "@lemo/api-client/records",
    "./kitCatalog", "./kitTitles", "./kitDiscovery", "./kitQuery"]],
  ["packages/viewer-3d/PartMesh.tsx", ["@lemo/api-client/domain", "./partGeometry", "./partVisibility"]],
  ["packages/mascot/conversation.ts", ["pocketbase", "./progress", "./entry"]],
  ["packages/mascot/progress.ts", ["pocketbase"]],
  ["packages/model-library/prices.ts", ["pocketbase", "./kitPrices", "./kitMarketBars"]],
  ["packages/model-library/requests.ts", ["pocketbase"]],
  ["packages/model-library/tags.ts", ["pocketbase"]],
  ["packages/mascot/memory.ts", ["pocketbase"]],
  ["packages/viewer-3d/realAssets.ts", ["@lemo/api-client/domain"]],
  ["packages/viewer-3d/labelBridge.ts", ["react"]],
  ["packages/model-library/kitProduct.ts", ["@lemo/api-client/domain"]],
  ["packages/model-library/kitText.ts", ["@lemo/api-client/domain"]],
  ["packages/model-library/kitCatalog.ts", ["@lemo/api-client/domain", "./kitTitles", "./kitDiscovery"]],
  ["packages/model-library/kitMatching.ts", ["@lemo/api-client/domain", "./kitQuery", "./kitText"]],
  ["packages/model-library/kitDiscovery.ts", ["@lemo/api-client/domain", "./kitQuery", "./kitText", "./kitMatching"]],
  ["packages/model-library/kitRecommendations.ts", ["@lemo/api-client/domain", "./kitDiscovery"]],
  ["packages/api-client/domain.ts", ["./note-art"]],
  ["packages/api-client/media.ts", ["./records", "./domain"]],
  ["packages/auth/site-client.ts", ["pocketbase", "@lemo/api-client/site-routing", "./site-session"]],
  ["packages/cabinet/filters.ts", ["@lemo/api-client/domain"]],
  ["packages/cabinet/identity.ts", ["pocketbase", "@lemo/api-client/records"]],
  ["packages/community/site-refresh.ts", ["pocketbase"]],
  ["packages/community/messages.ts", ["pocketbase", "@lemo/api-client/domain", "@lemo/api-client/records"]],
  ["packages/cabinet/owner-record.ts", ["pocketbase", "@lemo/api-client/records"]],
  ["packages/mod-parts/catalog.ts", ["pocketbase", "@lemo/api-client/domain", "@lemo/api-client/records"]],
  ["packages/cabinet/repository.ts", ["pocketbase", "@lemo/api-client/domain", "@lemo/api-client/records", "./identity", "./filters"]],
  ...["community/publishing", "mod-parts/authoring"].map(name => [
    "packages/" + name + ".ts", ["pocketbase", "@lemo/api-client/domain", "@lemo/api-client/media", "@lemo/api-client/records"],
  ]),
]);
const implementations = new Map([
  ["packages/mod-parts/discovery.ts", ["./sort"]],
  ["packages/ui/useDrawerMotion.ts", ["react", "./drawerGesture"]],
  ["packages/ui/useTouchPress.ts", ["react"]],
  ["packages/model-library/searchRank.ts", ["./kitProduct"]],
  ...iconGroups.slice(1).map(group => ["packages/ui/icons/" + group + ".tsx", ["./base"]]),
  ["packages/model-library/search.ts", ["./kitMatching"]],
  ["packages/mascot/conversation.ts", ["zustand", "./kaomoji", "./memory"]],
  ["packages/mascot/progress.ts", ["./level"]],
  ["packages/viewer-3d/PartMesh.tsx", ["react", "three", "@react-three/fiber", "@react-three/drei",
    "./workbenchStore", "./labelBridge", "./realAssets"]],
  ["packages/community/publishing.ts", ["./post-media"]],
  ["packages/mod-parts/authoring.ts", ["./model-upload"]],
  ["packages/mod-parts/catalog.ts", ["./links"]],
  ["packages/model-library/kitMatching.ts", ["./kitProduct"]],
  ["packages/model-library/kitDiscovery.ts", ["./kitProduct"]],
  ["packages/mascot/store.ts", ["zustand"]],
  ["packages/viewer-3d/workbenchStore.ts", ["zustand"]],
  ["packages/viewer-3d/partColors.ts", ["zustand"]],
  ["packages/viewer-3d/parts.ts", ["three"]],
  ["packages/viewer-3d/labelBridge.ts", ["three"]],
  ["packages/viewer-3d/realAssets.ts", ["react", "three", "@react-three/drei"]],
  ...["SceneFit", "ViewportModeRig"].map(name => [
    "packages/viewer-3d/" + name + ".tsx", ["react", "three", "@react-three/fiber", "./workbenchStore"],
  ]),
  ["packages/viewer-3d/glbScene.tsx", ["react", "three", "@react-three/fiber",
    ...["DRACO", "GLTF", "STL"].map(name => "three/examples/jsm/loaders/" + name + "Loader.js")]],
]);

// 跨领域只开放实际复用的组件和读取入口。大型弹层和行情列表必须按需加载。
const featureEntries = new Map([
  ["kits", new Set(["KitSelector.tsx", "KitCovers.tsx", "useSiteCatalog.ts", "useKitWatch.ts", "useBrandOptions.ts"])],
  ["cabinet", new Set(["useCabinetKits.ts"])],
  ["modparts", new Set()],
]);
const editionReaders = new Set([
  "src/lib/config.ts", "src/lib/edition/product.ts", "src/lib/api/core/site-routing.ts",
  "src/lib/server/shared-entry.ts", "apps/web.mjs", "apps/build.mjs",
]);

export function checkProductNode(ts, file, node) {
  if (!/^(?:src|packages|apps)\//.test(file)) return;
  if ((ts.isIdentifier(node) || ts.isStringLiteralLike(node)) &&
      ["NEXT_PUBLIC_LEMO_EDITION", "NEXT_PUBLIC_LEMO_SHARED_ACCOUNT"].includes(node.text) &&
      !editionReaders.has(file)) throw Error("发行配置必须集中读取 " + file);
  if (/^src\/(?:features|components|app)\//.test(file) &&
      (ts.isIdentifier(node) || ts.isStringLiteralLike(node)) &&
      ["toolsOnly", "domesticEdition", "sharedAccount", "pairedSite", "pairingRequested", "accountMode", "configuredRoutes"].includes(node.text))
    throw Error("业务应使用功能配置或数据访问层 " + file);
}

// 与反向依赖共用解析结果，覆盖转导出、类型引用和延迟加载。
export function checkModuleEdge(file, name, dep, paths, lazy = false) {
  if (file.startsWith("tests/")) return;
  const reject = reason => { throw Error(reason + " " + file + " → " + name); };
  const [, from] = /^src\/features\/([^/]+)\//.exec(file) ?? [];
  const [, to, entry] = /^src\/features\/([^/]+)\/(.+)$/.exec(dep) ?? [];
  if (from !== to && featureEntries.has(from) && featureEntries.has(to)) {
    const deferred = lazy && (
      (from === "kits" && to === "cabinet" && entry === "AddItemSheet.tsx") ||
      (from === "cabinet" && to === "modparts" && entry === "MarketParts.tsx")
    );
    if (!deferred && !featureEntries.get(to).has(entry)) reject("跨业务依赖未登记");
  }
  if (/^apps\/web-(?:cn|global)\//.test(dep) && file !== "apps/web.mjs")
    reject("业务不能依赖发行入口");
  if (name.startsWith("@lemo/") && !Object.hasOwn(paths, name)) reject("未公开的工作区入口");
  if (dep.startsWith("packages/") && !file.startsWith("packages/") && !name.startsWith("@lemo/"))
    reject("请经包名引用共享模块");
  if (file.startsWith("services/") && !dep.startsWith("services/") && !dep.startsWith("packages/") &&
      !(dep === "worker/codecs.mjs" && /^services\/model-worker\/(?:process|transport-private)\.mjs$/.test(file)))
    reject("服务不能反向依赖宿主");
  if (file.startsWith("apps/admin/") && !file.startsWith("apps/admin/host/") && dep.startsWith("src/"))
    reject("后台只能由 host 接入应用");
  if (dep.startsWith("services/notification/") && file.startsWith("src/") && !file.startsWith("src/app/api/"))
    reject("推送通道仅供服务端路由调用");
}

// 只跟踪仓库内可静态解析的业务代码和 Vitest。npm ci 前也能解析工作区的公开子路径。
export function modelDependents(ts, root = process.cwd(), modules = ["packages/model-library/kitPrices.ts", "packages/model-library/kitMarketBars.ts"]) {
  const local = path => relative(root, path).split(sep).join("/");
  const { workspaces } = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
  const paths = { "@/*": ["src/*"] };
  const owners = new Map();
  for (const pkg of workspaces) {
    const manifest = JSON.parse(readFileSync(resolve(root, pkg, "package.json"), "utf8"));
    for (const [name, dest] of Object.entries(manifest.exports)) {
      const file = local(resolve(root, pkg, dest));
      if (!file.startsWith(pkg + "/")) throw Error("工作区导出越界");
      owners.set(file, pkg);
      paths[manifest.name + name.slice(1)] = [file];
    }
  }
  // 图标分组只在包内可见，不能作为公开子路径导入。
  for (const group of iconGroups) owners.set("packages/ui/icons/" + group + ".tsx", "packages/ui");
  const options = { baseUrl: root, paths, moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowJs: true, jsx: ts.JsxEmit.Preserve };
  const cache = ts.createModuleResolutionCache(root, name => name, options);
  const reverse = new Map();
  const files = new Set();
  const adapters = existsSync(resolve(root, "services")) ? ["services"] : [];
  for (const dir of ["src", "tests", "apps", ...adapters, ...workspaces]) {
    for (const path of ts.sys.readDirectory(resolve(root, dir), [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".mts", ".cts"],
      ["**/node_modules/**", "**/.venv/**", "**/__pycache__/**"])) {
      if (/\.[cm]?[jt]sx?$/.test(path)) files.add(local(resolve(root, dir, path)));
    }
  }
  for (const file of files) {
    const full = resolve(root, file);
    const source = ts.createSourceFile(full, readFileSync(full, "utf8"), ts.ScriptTarget.Latest);
    if (source.parseDiagnostics.length) throw Error("语法无法分析 " + file);
    function visit(node) {
      checkProductNode(ts, file, node);
      let spec;
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) spec = node.moduleSpecifier;
      if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
        spec = node.moduleReference.expression;
      }
      if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) spec = node.argument.literal;
      if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          ts.isIdentifier(node.expression) && node.expression.text === "require")) {
        spec = node.arguments[0];
        if (!spec || !ts.isStringLiteralLike(spec)) throw Error("无法确定动态依赖 " + file);
      }
      if (spec && ts.isStringLiteralLike(spec)) {
        const name = spec.text;
        const internal = file.startsWith("packages/");
        const contract = (ts.isImportTypeNode(node) || ts.isImportDeclaration(node) && node.importClause?.isTypeOnly) &&
          contracts.get(file)?.includes(name);
        const implementation = (ts.isImportDeclaration(node) && implementations.get(file)?.includes(name)) ||
          (file === "packages/ui/Icons.tsx" && ts.isExportDeclaration(node) && iconGroups.some(group => name === "./icons/" + group));
        const pure = workspaceFiles.has(file) && (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
          /^\.\/(?:[\w-]+\/)*[\w-]+(?:\.[jt]sx?)?$/.test(name);
        if (internal && (!owners.has(file) || !(contract || implementation || pure))) {
          throw Error("无法确认包内依赖 " + file);
        }
        if (/^(?:\.|@\/|@lemo\/)/.test(name) && !/\.(?:css|json|svg)$/.test(name)) {
          const target = ts.resolveModuleName(name, full, options, ts.sys, cache).resolvedModule;
          if (!target) throw Error("无法解析 " + file + " → " + name);
          const dep = local(target.resolvedFileName);
          checkModuleEdge(file, name, dep, paths, ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword);
          const owner = contract && name.startsWith("@lemo/") ? "packages/api-client" : owners.get(file);
          if (internal && (owners.get(dep) !== owner || (!contract && !implementation && !workspaceFiles.has(dep)))) {
            throw Error("工作区依赖越界 " + file);
          }
          if (!reverse.has(dep)) reverse.set(dep, new Set());
          reverse.get(dep).add(file);
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  const seen = new Set(modules);
  for (const file of seen) {
    if (!files.has(file)) throw Error("缺少工作区文件 " + file);
    for (const caller of reverse.get(file) ?? []) seen.add(caller);
  }
  const tests = [...seen].filter(file => /^tests\/.*\.test\.tsx?$/.test(file)).sort();
  if (!tests.length || tests.some(file => !/^tests\/[\w./-]+$/.test(file))) throw Error("测试范围不确定");
  return { callers: [...seen].sort(), tests };
}
