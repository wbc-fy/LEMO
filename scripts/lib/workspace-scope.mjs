// 只登记已核对的纯逻辑及兼容入口。未知文件、包清单和跨端契约仍由全量规则兜底。
export const workspaceFiles = new Map();

function register(pkg, source, names, groups, tests) {
  const roots = names.map(name => "packages/" + pkg + "/" + name + ".ts");
  const entry = { roots, groups };
  for (const path of [...roots, ...names.map(name => source + "/" + name + ".ts"), ...tests]) {
    if (workspaceFiles.has(path)) throw Error("工作区路径重复 " + path);
    workspaceFiles.set(path, entry);
  }
}

register("model-library", "src/lib", ["kitPrices", "kitMarketBars"], ["kits", "kitPrices"],
  ["tests/lib/model-library.test.ts", "tests/kitPrices.test.ts", "tests/kitMarketBars.test.ts"]);
register("model-library", "src/lib", ["kitTitles"], ["kits"], ["tests/lib/model-titles.test.ts"]);
register("viewer-3d", "src/features/build", ["partGeometry", "overviewLayout", "partVisibility"],
  ["workbench"], ["tests/lib/workspace-viewer.test.ts"]);
register("assembly", "src/features/build", ["assemblyPlan"], ["workbench"], ["tests/lib/workspace-assembly.test.ts"]);
register("cabinet", "src/features/cabinet", ["browse"], ["cabinet"], ["tests/lib/workspace-cabinet.test.ts"]);
register("mod-parts", "src/features/modparts", ["placement"], ["modparts"], ["tests/lib/workspace-modparts.test.ts"]);
register("ui", "src/components/ui", ["drawerGesture"], ["gesture"], ["tests/lib/workspace-ui.test.ts"]);
register("mascot", "src/components/ui", ["stickers"], ["stickers"], []);
register("mascot", "src/features/mascot", ["tapLines"], ["mascot"], ["tests/lib/workspace-mascot.test.ts"]);
