/** 本地和 PR 共用的影响分析。只允许已知边界缩减检查，路径不会直接拼进 CI 命令。 */
import { workspaceFiles } from "./lib/workspace-scope.mjs";
import { modelDependents, loadCompiler } from "./lib/model-dependents.mjs";
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const docs = /^(?:(?:README|CHANGELOG|CLAUDE|AGENTS)\.md|\.github\/(?:pull_request_template|ISSUE_TEMPLATE\/[^/]+)\.md|docs\/(?!help\/)(?:[^/]+\/)*[^/]+\.md)$/;
const scopes = {
  android: {
    // 网页不消费原生代码。保留涉及账号和相册的服务端契约，原生构建由 android-app.yml 负责。
    match: /^(?:mobile\/|apps\/android-cn\/|\.github\/workflows\/android-app\.yml$)/,
    unit: ["background.test.ts", "app-targets-mobile.test.ts", "native-contract.test.ts", "release-product.test.ts", "legacy-inventory.test.ts", "android-international.test.ts"],
    pb: ["phone-login", "privacy", "owned-albums", "media-quota"],
  },
  knowledge: {
    match: /^(?:docs\/help\/.+\.md$|services\/knowledge\/(?:tests\/|fixtures\/|[\w/-]+\.py$))/,
    unit: ["knowledge", "agent-citations", "p2g"],
    pb: ["agent-citations"],
    browser: ["agent-citations", "agent-personal"],
  },
  kitPrices: {
    unit: ["catalog-tools.test.ts", "hobby.test.ts"],
    browser: ["modparts-discovery"],
  },
  kits: {
    match: /^(?:src\/features\/kits\/(?:Library|KitPrices|KitCovers|MarketChart|ProductGallery|DealerPrices|KitCommunity|kitPosition|discovery\.module)\.(?:ts|tsx|css)|src\/app\/kits\/(?:\[id\]\/)?page\.tsx|src\/lib\/(?:kit(?:Art|Discovery|Lines|Market|MarketBars|Matching|Previews|Prices|Product|Query|References|Text)|appearance)\.ts)$/,
    unit: ["kit", "search", "appearance", "model", "price"],
    pb: ["kit-tags", "quotes"],
    browser: ["kit-library", "kit-selector", "kit-tags", "search", "modparts-filter"],
    prices: true,
  },
  search: {
    match: /^(?:src\/features\/search\/(?:KitSearchTools|PartCategoryFilter|SearchResults|SearchStart|SearchSuggest|SearchTabs|SearchView|searchUtils|useKitResults|useSearchExit)\.tsx?|src\/app\/search\/page\.tsx)$/,
    unit: ["search", "kit", "modpart", "designer", "appearance"],
    pb: ["kit-tags"],
    browser: ["search", "kit-library", "modparts-filter", "designers"],
  },
  designers: {
    match: /^(?:src\/features\/designers\/(?:DesignerEntryCard|DesignerIndex)|src\/app\/designers\/page)\.tsx$/,
    unit: ["designer", "modpart", "search"],
    browser: ["designers", "search", "modparts-discovery"],
  },
  modparts: {
    match: /^(?:src\/features\/modparts\/(?:ModPartDiscovery(?:FilterSheet|Filters|List|Skeleton|Sort)?|ModPartCard|DesignerBadges|ModPartDesignerList|CertifiedDesigners|useModPartDiscovery)\.tsx?|src\/app\/mod-parts\/page\.tsx)$/,
    unit: ["modpart", "designer", "kit", "search"],
    pb: ["kit-tags", "rights"],
    browser: ["modparts-discovery", "modparts-discovery-c", "modparts-sort", "modparts-filter",
      "modparts-integrity", "designers", "kit-selector", "search"],
  },
  cabinet: {
    // 只允许展示层。写入、草稿、上传、离线队列、账号切换和迁移一律走全量。
    match: /^src\/features\/cabinet\/(?:(?:album|browse|detail|entry|exhibit|gallery|guestbook|journal|showcase|tags)\.module\.css|(?:browse|featured|matte|photoGrade)\.ts)$/,
    unit: ["cabinet", "album", "collection", "offline", "photo", "privacy"],
    pb: ["owned-albums", "media-quota", "privacy", "guestbook"],
    browser: ["cabinet-albums", "cabinet-cloud", "cabinet-save", "cabinet-stage", "collection-tags"],
  },
  // 仅专项用例单改时缩小范围。额度、推送与后端启动代码继续全量。
  modelWorkerTests: {
    match: /^tests\/worker\/model-service\.test\.ts$/,
    unit: ["tests/worker/", "station-services.test.ts"],
    pb: ["community"],
  },
  greenTests: {
    match: /^tests\/scripts\/workspace-green-review\.test\.ts$/,
    unit: ["workspace-green-review", "station-services.test.ts"],
    pb: ["green"],
  },
  aiTests: {
    match: /^tests\/lib\/service-ai\.test\.ts$/,
    unit: ["service-ai", "agent", "p2g"],
    pb: ["agent-citations"],
    browser: ["agent-personal", "agent-citations"],
  },
  notificationTests: {
    match: /^tests\/lib\/service-notification\.test\.ts$/,
    unit: ["service-notification", "notification", "push"],
  },
  workbench: { unit: ["assembly", "build/", "viewer", "geometry", "overview"], browser: ["trust"] },
  gesture: { unit: ["drawer", "workspace-ui"], browser: ["drawer-motion"] },
  stickers: { unit: ["xiaole-stickers", "workspace-boundaries"], browser: ["xiaole-stickers", "post-discussion"] },
  mascot: { unit: ["mascot", "tapLines"], browser: ["mascot-collection", "mascot-dock"] },
  background: { match: /^tests\/background\.test\.ts$/, unit: ["background.test.ts"] },
};
const specPath = name => "tests/e2e/specs/" + name + ".spec.ts";
const pbPath = name => "tests/pocketbase/" + name + ".integration.mjs";
const smoke = ["auth", "isolation", "touch-feedback", "mobile-return"];
const groups = Object.values(scopes);
const knownSpecs = new Set([...smoke, ...groups.flatMap(g => g.browser ?? [])].map(specPath));
const suite = (all, filters) => all ? "full" : filters.length ? "targeted" : "skip";

export function plan(files, force = "") {
  const active = new Set();
  let reason = force || (files.length === 0 ? "没有可确认的差异" : "");
  const specs = new Set();
  for (const file of files) {
    if (reason) break;
    if (/[\x00-\x1f\\]|(?:^|\/)\.\.?(?:\/|$)/.test(file)) {
      reason = "路径异常";
      break;
    }
    if (docs.test(file)) continue;
    if (file === "src/features/cabinet/coverPresets.json") {
      reason = "网页与原生共用旧版展柜封面";
      break;
    }
    if (file === "src/lib/kitReleaseSeed.json") {
      reason = "网页与原生应用共用离线型号目录";
      break;
    }
    if (/^mobile\/android\/.*\/(?:legacy-cabinet\.js|(?:LegacyProbe|CabinetArchive|LegacyHandoff|ShelfLegacyForms|ShelfHandoffTest|ShelfDatabase)\.(?:java|kt))$/.test(file)) {
      reason = "旧版数据迁移与本地持久化";
      break;
    }
    if (knownSpecs.has(file)) {
      specs.add(file);
      continue;
    }
    const workspace = workspaceFiles.get(file);
    if (workspace) {
      for (const group of workspace.groups) active.add(group);
      continue;
    }
    // 只有选中的模块会自动包含其测试；独立的未知用例变动不能被忽略。
    if (/^tests\/(?:lib\/|ui\/|perf\/)?(?:kit|modpart|search|designer|appearance|cabinet)[\w-]*\.test\.tsx?$/i.test(file)) {
      const prefix = file.split("/").pop().toLowerCase();
      active.add(prefix.startsWith("kit") || prefix.startsWith("appearance") ? "kits" :
        prefix.startsWith("modpart") ? "modparts" : prefix.startsWith("designer") ? "designers" :
        prefix.startsWith("cabinet") ? "cabinet" : "search");
      continue;
    }
    const found = Object.keys(scopes).find(key => scopes[key].match?.test(file));
    if (!found) {
      reason = "共享、高风险或尚未映射的文件";
      break;
    }
    active.add(found);
  }
  const full = Boolean(reason);
  const modules = [...active].sort().map(key => scopes[key]);
  const union = key => [...new Set(modules.flatMap(group => group[key] ?? []))].sort();
  const browser = union("browser").map(specPath);
  if (browser.length || specs.size) {
    for (const file of [...smoke.map(specPath), ...browser]) specs.add(file);
  }
  const units = new Set(union("unit"));
  if (specs.size) {
    for (const filter of ["auth", "isolation", "touch-feedback", "mobile-experience", "background.test.ts"]) units.add(filter);
  }
  // 增量页面改动也可能绕开包入口，不能只在修改共享包时检查调用方。
  if (!full && units.size && [...active].some(key => key !== "background")) {
    units.add("workspace-boundaries.test.ts");
    units.add("module-graph.test.ts");
    units.add("product-trunk.test.ts");
    units.add("product-parity.test.ts");
    units.add("catalog-visual.test.ts");
  }
  const unit = full ? [] : [...units].sort();
  const pb = full ? [] : union("pb").map(pbPath);
  const e2e = full ? [] : [...specs].sort();
  return {
    full, reason: reason || [...active, ...(specs.size ? ["浏览器冒烟"] : [])].join("、") || "纯文档",
    web: suite(full, unit), pocketbase: suite(full, pb), browser: suite(full, e2e),
    knowledge: full || active.has("knowledge"), prices: full || modules.some(g => g.prices),
    unit, pb, e2e,
  };
}

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
}
const paths = output => output.split("\0").filter(Boolean);
const diff = (...refs) => paths(git("diff", "--no-renames", "--name-only", "-z", ...refs, "--"));

// 纯规则不依赖 TypeScript。只在工作区命中且未全量时追加实际反向依赖。
export function withDependents(files, analyze = modules => modelDependents(loadCompiler(), process.cwd(), modules)) {
  const selected = plan(files);
  if (selected.full) return selected;
  const modules = [...new Set(files.flatMap(file => workspaceFiles.get(file)?.roots ?? []))];
  if (!modules.length) return selected;
  try {
    const { tests } = analyze(modules);
    const extra = tests.filter(file => !selected.unit.some(filter => file.includes(filter)));
    return { ...selected, unit: [...new Set([...selected.unit, ...extra])].sort() };
  } catch {
    return plan([], "工作区依赖无法确认");
  }
}

export function collect({ ci = false, base, head, event, target } = {}) {
  try {
    if (ci) {
      if (event !== "pull_request" || target !== "main") return plan([], "主干、发布分支或手动检查");
      // checkout 的浅克隆深度为 2。父提交身份不匹配时不猜测比较范围。
      if (!base || !head || git("rev-parse", "HEAD^1").trim() !== base ||
          git("rev-parse", "HEAD^2").trim() !== head) return plan([], "无法确认 PR 基线");
      return withDependents(diff("HEAD^1", "HEAD"), modules => modelDependents(loadCompiler(true), process.cwd(), modules));
    }
    const fork = git("merge-base", "HEAD", base || "origin/main").trim();
    return withDependents([...new Set([...diff(fork, "HEAD"), ...diff("HEAD", "--cached"), ...diff(),
      ...paths(git("ls-files", "--others", "--exclude-standard", "-z"))])]);
  } catch {
    return plan([], "Git 差异不完整");
  }
}

function describe(p) {
  return [
    "验证范围 " + (p.full ? "全量" : "增量") + "（" + p.reason + "）",
    "Web " + p.web + " " + p.unit.join(" "),
    "PocketBase " + p.pocketbase + " " + p.pb.join(" "),
    "浏览器 " + p.browser + " " + p.e2e.join(" "),
    "知识服务 " + p.knowledge + "，报价扩展 " + p.prices + "，安全、迁移、恢复 " + p.full,
  ].join("\n");
}

function localCheck(p) {
  const run = (...args) => {
    const result = spawnSync(process.execPath, args, { windowsHide: true, stdio: "inherit" });
    if (result.status !== 0) throw result.error ?? new Error("验证失败 " + args[0]);
  };
  run("--test", "tests/ci-impact.test.mjs");
  if (p.web !== "skip") {
    run("node_modules/typescript/bin/tsc", "--noEmit");
    run("node_modules/vitest/vitest.mjs", "run", ...p.unit);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  if (args.some(a => !["--ci", "--check", "--full"].includes(a))) throw Error("参数只支持 --ci、--check、--full");
  const ci = args.includes("--ci");
  const env = process.env;
  const p = args.includes("--full") || (ci && env.FORCE_FULL === "true") ? plan([], "明确要求全量") : collect({
    ci, base: ci ? env.PR_BASE_SHA : env.IMPACT_BASE, head: env.PR_HEAD_SHA,
    event: env.GITHUB_EVENT_NAME, target: env.GITHUB_BASE_REF,
  });
  for (const file of [...p.pb, ...p.e2e]) if (!existsSync(file)) throw Error("缺少已选用例 " + file);
  const summary = describe(p);
  console.log(summary);
  if (ci) {
    for (const [key, value] of Object.entries(p)) {
      if (key !== "reason") appendFileSync(env.GITHUB_OUTPUT, key + "=" + (Array.isArray(value) ? value.join(" ") : value) + "\n");
    }
    appendFileSync(env.GITHUB_STEP_SUMMARY, "### 影响分析\n\n" + summary.replaceAll("\n", "\n\n") + "\n");
  }
  if (args.includes("--check")) localCheck(p);
}
