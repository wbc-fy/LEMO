import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { collect, plan } from "../scripts/ci-impact.mjs";

test("原站加工和审核专项覆盖实际调用端，独立依赖在选测前安装", () => {
  const model = "tests/worker/model-service.test.ts";
  const green = "tests/scripts/workspace-green-review.test.ts";
  const workflow = readFileSync(".github/workflows/pr-checks.yml", "utf8");
  for (const [file, unit, pb] of [[model, "tests/worker/", "community"], [green, "workspace-green-review", "green"]]) {
    const p = plan([file]);
    assert.equal(p.web, "targeted");
    assert.equal(p.pocketbase, "targeted");
    assert.ok(p.unit.includes(unit) && p.unit.includes("station-services.test.ts"));
    assert.deepEqual(p.pb, ["tests/pocketbase/" + pb + ".integration.mjs"]);
  }
  const both = plan([model, green]);
  assert.ok(both.unit.includes("workspace-green-review") && both.unit.includes("tests/worker/"));
  assert.equal(both.pb.length, 2);
  for (const [job, output, needle] of [["web", "unit", "tests/worker/"], ["pocketbase", "pb", both.pb[0]]]) {
    assert.ok(workflow.replaceAll("\r", "").includes("npm ci --prefix worker\n        if: needs.impact.outputs." +
      job + " == 'full' || contains(needs.impact.outputs." + output + ", '" + needle + "')"));
  }
  for (const file of ["services/model-worker/index.mjs", "services/moderation/green-review.mjs",
    "services/moderation/green-protocol.mjs", "scripts/green-review.mjs", "worker/Dockerfile",
    "worker/package-lock.json", "docker-compose.yml", "src/lib/auth.ts", "services/unknown.mjs"]) {
    assert.equal(plan([green, model, file]).full, true, file);
  }
});

test("旧版迁移、持久化和跨端演练必须全量", () => {
  assert.equal(plan(["src/features/cabinet/coverPresets.json"]).full,true);
  const workflow = readFileSync(".github/workflows/vertical.yml","utf8");
  assert.match(workflow,/pull_request:/);
  assert.match(workflow,/push:/);
  assert.match(workflow,/LEMO_HANDOFF_AVD: handoff01a2/);
  assert.match(workflow,/--test tests\/pocketbase\/shared-account\.integration\.mjs/);
  assert.match(workflow,/grep -F 'HANDOFF_DEVICE_PASS'/);
  assert.doesNotMatch(workflow,/continue-on-error|secrets\.|workflow_dispatch/);
  for (const name of ["legacy-cabinet.js","ShelfLegacyForms.kt","LegacyHandoff.kt","ShelfDatabase.java","ShelfHandoffTest.kt"])
    assert.equal(plan(["mobile/android/app/src/debug/" + name]).full,true,name);
});

for (const entry of ["apps/android-cn/index.ts", "mobile/capacitor.config.ts"]) {
  test(entry + " 单改保留移动入口的域名、桥接与调试断言", () => {
    const selected = plan([entry]);
    assert.equal(selected.web, "targeted");
    assert.ok(selected.unit.includes("app-targets-mobile.test.ts"));
    assert.ok(selected.unit.includes("native-contract.test.ts"));
    assert.ok(selected.unit.includes("release-product.test.ts"));
    assert.ok(selected.unit.includes("legacy-inventory.test.ts"));
    assert.ok(selected.unit.includes("android-international.test.ts"));
    assert.ok(selected.unit.includes("background.test.ts"));
    assert.equal(selected.pocketbase, "targeted");
    assert.equal(selected.browser, "skip");
  });
}

test("安卓配置触发原生工作流，身份、请求、管理和社区契约保持全量", () => {
  const android = "apps/android-cn/index.ts";
  assert.deepEqual(plan([android]), plan(["mobile/capacitor.config.ts"]));
  const workflow = readFileSync(".github/workflows/android-app.yml", "utf8");
  const triggers = workflow.split("  workflow_dispatch:")[0].split("  push:");
  assert.equal(triggers.length, 2);
  for (const block of triggers) assert.ok(block.includes('- "src/lib/kitReleaseSeed.json"'));
  assert.match(workflow, /assets\/kitReleaseSeed\.json \| cmp -/);
  assert.equal(plan(["src/lib/kitReleaseSeed.json"]).full, true);
  for (const block of triggers) assert.ok(block.includes('- "apps/android-cn/**"'));
  for (const file of ["packages/auth/authFlow.ts", "packages/auth/authTransition.ts",
    "packages/api-client/records.ts", "packages/api-client/timeoutSignal.ts",
    "packages/community/commentGroups.ts", "packages/community/messages.ts", "apps/admin/AdminLoader.tsx",
    "src/lib/api/core/records.ts", "src/lib/timeoutSignal.ts", "src/lib/edition/business.ts", "src/features/auth/authFlow.ts"]) {
    assert.equal(plan([android, file]).full, true, file);
  }
});

test("六个工作区仅按已登记的业务文件、旧入口和专项测试选测", () => {
  for (const [pkg, source, name, spec, unit] of [
    ["viewer-3d", "features/build", "overviewLayout", "trust", "viewer"],
    ["assembly", "features/build", "assemblyPlan", "trust", "assembly"],
    ["cabinet", "features/cabinet", "browse", "cabinet-stage", "cabinet"],
    ["mod-parts", "features/modparts", "placement", "modparts-discovery", "modparts"],
    ["ui", "components/ui", "drawerGesture", "drawer-motion", "ui"],
    ["mascot", "features/mascot", "tapLines", "mascot-dock", "mascot"],
  ]) {
    const file = "packages/" + pkg + "/" + name + ".ts";
    const selected = plan([file]);
    assert.equal(selected.web, "targeted", pkg);
    assert.ok(selected.e2e.includes("tests/e2e/specs/" + spec + ".spec.ts"));
    assert.deepEqual(plan(["src/" + source + "/" + name + ".ts"]), selected);
    assert.deepEqual(plan(["tests/lib/workspace-" + unit + ".test.ts"]), selected);
    for (const extra of ["package.json", "new.ts", name + ".tsx"]) {
      assert.ok(plan([file, "packages/" + pkg + "/" + extra]).full);
    }
    for (const extra of ["src/lib/auth.ts", "src/features/cabinet/editDraft.ts", "src/lib/nativeCabinet.ts",
      "src/lib/api/modparts/upload.ts", "scripts/lib/workspace-scope.mjs"]) {
      assert.ok(plan([file, extra]).full);
    }
  }
});

test("服务专项保留上下游，涉及额度、真实投递和实例启动的代码走全量", () => {
  const ai = "tests/lib/service-ai.test.ts";
  const notify = "tests/lib/service-notification.test.ts";
  const selected = plan([ai, notify]);
  assert.equal(selected.web, "targeted");
  for (const unit of ["service-ai", "agent", "service-notification", "push"]) assert.ok(selected.unit.includes(unit));
  assert.ok(selected.pb.includes("tests/pocketbase/agent-citations.integration.mjs"));
  assert.ok(selected.e2e.includes("tests/e2e/specs/agent-personal.spec.ts"));
  for (const entry of ["services/backend-cn/index.mjs", "services/backend-global/index.mjs",
    "services/ai/index.ts", "services/notification/index.ts", "src/lib/agent/chat/usage.ts",
    "src/app/api/push/deliver/route.ts", "tests/pocketbase/instance.mjs", "tests/e2e/support/pocketbase.mjs"]) {
    assert.equal(plan([ai, notify, entry]).full, true, entry);
  }
});

test("标题纯计算和兼容入口继承模型库检查，新增文件和接口混改不缩减", () => {
  const files = ["packages/model-library/kitTitles.ts", "src/lib/kitTitles.ts", "tests/lib/model-titles.test.ts"];
  const expected = plan(["src/lib/kitArt.ts"]);
  assert.equal(expected.web, "targeted");
  for (const file of files) assert.deepEqual(plan([file]), expected);
  for (const other of ["packages/model-library/kitTitles.tsx", "packages/model-library/package.json",
    "src/lib/api/kits/search.ts", "src/lib/nativeCabinet.ts", "src/lib/auth.ts", "tests/liveKitNotes.test.ts"]) {
    assert.ok(plan([...files, other]).full, other);
  }
});

test("模型库价格纯计算沿用 kits，未知包内文件及高风险混改仍全量", () => {
  const expected = plan(["src/lib/kitMarketBars.ts"]);
  assert.equal(expected.web, "targeted");
  assert.ok(expected.unit.some(filter => "model-library.test.ts".includes(filter)));
  assert.ok(expected.unit.includes("catalog-tools.test.ts"));
  assert.ok(expected.unit.includes("hobby.test.ts"));
  assert.ok(expected.e2e.includes("tests/e2e/specs/modparts-discovery.spec.ts"));
  assert.ok(!plan(["src/lib/kitArt.ts"]).unit.includes("catalog-tools.test.ts"));
  const files = ["packages/model-library/kitPrices.ts", "packages/model-library/kitMarketBars.ts",
    "tests/lib/model-library.test.ts", "tests/kitPrices.test.ts", "tests/kitMarketBars.test.ts"];
  for (const file of files) assert.deepEqual(plan([file]), expected, file);
  assert.deepEqual(plan(files), expected);
  for (const extra of ["packages/model-library/kitPrices.tsx", "packages/model-library/new.ts",
    "src/lib/auth.ts", "src/features/cabinet/editDraft.ts", "src/lib/nativeCabinet.ts",
    "apps/web-global/index.mjs", "next.config.mjs", "scripts/ci-impact.mjs"]) {
    assert.ok(plan([...files, extra]).full, extra);
  }
});

test("增量业务和包内改动均检查真实模块依赖和拒绝路径", () => {
  for (const path of ["packages/model-library/kitPrices.ts", "src/lib/kitMarketBars.ts", "tests/lib/search-discovery.test.ts"]) {
    const selected = plan([path]);
    assert.equal(selected.web, "targeted", path);
    for (const test of ["workspace-boundaries.test.ts", "module-graph.test.ts", "product-trunk.test.ts", "product-parity.test.ts", "catalog-visual.test.ts"])
      assert.ok(selected.unit.includes(test), path);
  }
});

test("文档只做完整性和规则检查，后台测试不能被当成文档", () => {
  const docs = plan(["docs/planning/PLAN.md", "README.md", "CHANGELOG.md", "CLAUDE.md", "AGENTS.md",
    ".github/ISSUE_TEMPLATE/task.md", ".github/pull_request_template.md"]);
  assert.equal(docs.full, false);
  assert.deepEqual([docs.web, docs.pocketbase, docs.browser], ["skip", "skip", "skip"]);
  assert.deepEqual(plan(["tests/background.test.ts"]).unit, ["background.test.ts"]);
  assert.equal(plan(["docs/help/cabinet.md"]).knowledge, true, "帮助文档是知识服务的实际输入");
});

test("客户端保留账号、隐私和相册契约，知识服务保留相关调用链", () => {
  const mobile = plan(["mobile/android/app/src/debug/java/com/lemo67/app/ShelfSync.kt", "tests/background.test.ts",
    ".github/workflows/android-app.yml"]);
  assert.equal(mobile.browser, "skip");
  assert.equal(mobile.pocketbase, "targeted");
  for (const name of ["phone-login", "owned-albums", "privacy", "media-quota"]) {
    assert.ok(mobile.pb.includes("tests/pocketbase/" + name + ".integration.mjs"));
  }
  const knowledge = plan(["services/knowledge/tests/test_query.py"]);
  assert.equal(knowledge.knowledge, true);
  assert.ok(knowledge.e2e.includes("tests/e2e/specs/agent-citations.spec.ts"));
  assert.ok(knowledge.unit.includes("knowledge"));
});

test("模型库、搜索、改件和展柜展示合并去重，覆盖冒烟、跨模块、报价及数据隔离", () => {
  const p = plan(["src/features/kits/Library.tsx", "src/features/search/SearchView.tsx",
    "src/features/modparts/ModPartDiscovery.tsx", "src/features/cabinet/album.module.css",
    "tests/e2e/specs/kit-library.spec.ts", "tests/ui/cabinet-search.test.tsx", "docs/LESSONS.md"]);
  assert.equal(p.full, false);
  assert.equal(p.prices, true);
  assert.equal(p.knowledge, false);
  for (const group of [p.unit, p.pb, p.e2e]) assert.equal(group.length, new Set(group).size);
  for (const name of ["auth", "isolation", "touch-feedback", "mobile-return", "kit-library", "search",
    "modparts-sort", "cabinet-albums", "cabinet-save"]) {
    assert.ok(p.e2e.includes("tests/e2e/specs/" + name + ".spec.ts"), name);
  }
  assert.ok(p.pb.includes("tests/pocketbase/owned-albums.integration.mjs"));
  assert.ok(p.unit.includes("cabinet"));
  assert.ok(p.unit.includes("kit"));
});

test("敏感、未知、缺失、强制全量和非 main PR 不得缩减", () => {
  const files = ["backend/pb_hooks/guard.pb.js", "backend/pb_migrations/1.js", "src/lib/api/cabinet.ts",
    "src/features/cabinet/offline.ts", "src/features/cabinet/usePhotoEditState.ts",
    "src/features/cabinet/editDraft.ts", "src/features/kits/KitAdmin.tsx", "src/lib/auth.ts",
    "src/lib/schemas.ts", "src/app/api/login/route.ts", "src/app/layout.tsx", "package-lock.json",
    ".github/workflows/pr-checks.yml", "scripts/ci-impact.mjs", "docs/../file.md", "docs/x\n.md",
    "docs/x.mjs", "tests/e2e/specs/new.spec.ts", "new/root", "worker/index.mjs"];
  for (const p of [...files.map(f => plan(["docs/CI.md", "src/features/kits/Library.tsx", f])),
    plan([]), plan(["README.md"], "手动"), collect({ ci: true, event: "push" }),
    collect({ ci: true, event: "pull_request", target: "codex/v31-rc" }),
    collect({ ci: true, event: "pull_request", target: "main" })]) {
    assert.ok(p.full && p.knowledge && p.prices, p.reason);
    assert.deepEqual([p.web, p.pocketbase, p.browser], ["full", "full", "full"]);
    assert.deepEqual([p.unit, p.pb, p.e2e], [[], [], []]);
  }
});

test("必需检查保留名称，分析失败不能变为跳过，所有静态选择均存在", () => {
  const yaml = readFileSync(".github/workflows/pr-checks.yml", "utf8").replaceAll("\r\n", "\n");
  for (const name of ["Typecheck, tests and build", "PocketBase integration", "Browser E2E"]) {
    assert.ok(yaml.includes("name: " + name + "\n    needs: impact\n    if: " + "$" + "{{ !cancelled() }}"));
  }
  assert.equal(yaml.match(/test "\$RESULT" = success/g)?.length, 3);
  assert.doesNotMatch(yaml, /paths(?:-ignore)?:|pull_request_target:|continue-on-error:/);
  assert.match(yaml, /fetch-depth: 2/);
  assert.match(yaml, /npm run test:e2e -- "\$\{args\[@\]\}"/);
  const p = plan(["mobile/README.md", "services/knowledge/cli.py", "src/features/kits/Library.tsx",
    "src/features/search/SearchView.tsx", "src/features/modparts/ModPartCard.tsx",
    "src/features/designers/DesignerIndex.tsx", "src/features/cabinet/browse.ts"]);
  assert.equal(p.full, false);
  for (const file of [...p.pb, ...p.e2e]) assert.ok(existsSync(file), file);
});

test("真实 Git 差异覆盖多次提交、暂存、未暂存、未跟踪、跨目录重命名和浅克隆父提交校验", () => {
  const dir = mkdtempSync(join(tmpdir(), "lemo-impact-"));
  // 即使从 Git 钩子中执行，也不能继承调用方的 GIT_DIR、GIT_INDEX_FILE 或工作树。
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)));
  const opts = { cwd: dir, windowsHide: true, encoding: "utf8", env: { ...env,
    GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: join(dir, "unused"), GIT_TERMINAL_PROMPT: "0" } };
  const git = (...args) => execFileSync("git", ["-c", "user.name=fixture", "-c", "user.email=test@example.invalid",
    "-c", "commit.gpgsign=false", ...args], opts).trim();
  const script = resolve("scripts/ci-impact.mjs");
  const check = (ci = null) => execFileSync(process.execPath, [script, ...(ci ? ["--ci"] : [])],
    { ...opts, env: { ...opts.env, IMPACT_BASE: "main", FORCE_FULL: "false", ...ci } });
  const put = (file, data) => writeFileSync(join(dir, file), data);
  try {
    git("init", "-q", "-b", "main");
    mkdirSync(join(dir, "docs"));
    put("README.md", "a\n");
    put("shared.ts", "a\n");
    git("add", ".");
    git("commit", "-qm", "base");
    const base = git("rev-parse", "HEAD");
    git("switch", "-qc", "topic");
    put("docs/a b.md", "a\n");
    git("add", ".");
    git("commit", "-qm", "docs");
    assert.match(check(), /纯文档/);
    put("untracked.ts", "b\n");
    assert.match(check(), /全量/);
    rmSync(join(dir, "untracked.ts"));
    put("shared.ts", "c\n");
    assert.match(check(), /全量/);
    git("add", "shared.ts");
    put("shared.ts", "a\n");
    assert.match(check(), /全量/);
    git("add", "shared.ts");
    git("mv", "shared.ts", "docs/renamed.md");
    git("commit", "-qm", "rename");
    put("README.md", "b\n");
    git("commit", "-qam", "last");
    assert.match(check(), /全量/);
    const head = git("rev-parse", "HEAD");
    git("switch", "-q", "main");
    git("merge", "--no-ff", "-qm", "merge", "topic");
    const ci = { GITHUB_EVENT_NAME: "pull_request", GITHUB_BASE_REF: "main", PR_BASE_SHA: base,
      PR_HEAD_SHA: head, GITHUB_OUTPUT: join(dir, "out"), GITHUB_STEP_SUMMARY: join(dir, "summary") };
    assert.match(check(ci), /验证范围 全量（共享/);
    assert.match(check({ ...ci, PR_HEAD_SHA: base }), /无法确认 PR 基线/);
    assert.match(check({ ...ci, FORCE_FULL: "true" }), /明确要求全量/);
    git("switch", "-qc", "docs");
    put("README.md", "c\n");
    git("commit", "-qam", "docs");
    const next = git("rev-parse", "HEAD");
    git("switch", "-q", "main");
    const before = git("rev-parse", "HEAD");
    git("merge", "--no-ff", "-qm", "merge docs", "docs");
    assert.match(check({ ...ci, PR_BASE_SHA: before, PR_HEAD_SHA: next }), /纯文档/);
    assert.match(readFileSync(ci.GITHUB_OUTPUT, "utf8"), /web=skip\n/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("共享账号双库和双站由全量检查执行，复用同一组原站构建", () => {
  const yaml = readFileSync(".github/workflows/pr-checks.yml", "utf8").replaceAll("\r\n", "\n");
  const steps = yaml.split("\n      - ");
  // 双库测试已经由国际版权限入口加载，增量与全量共用同一入口。
  const pb = steps.filter(step => step.includes("tests/pocketbase/international.integration.mjs"));
  assert.equal(pb.length, 1);
  assert.ok(pb[0].includes("if: env.PB_BINARY != ''"));
  const imports = readFileSync("tests/pocketbase/international.integration.mjs", "utf8");
  assert.match(imports, /^import ["']\.\/shared-account\.integration\.mjs["'];/m);
  const suite = JSON.parse(readFileSync("package.json", "utf8")).scripts["test:pb"];
  assert.doesNotMatch(yaml, /shared-account\.integration\.mjs/);
  assert.doesNotMatch(suite, /(shared-account|international)\.integration\.mjs/);
  const browser = steps.filter(step => step.includes("shared-account.spec.ts"));
  assert.equal(browser.length, 1);
  assert.ok(browser[0].includes("if: needs.impact.outputs.browser == 'full'"));
  assert.ok(browser[0].includes('test -x "$PB_BINARY"'));
  assert.ok(browser[0].includes('E2E_EDITIONS: "1"'));
  assert.ok(browser[0].includes('E2E_SHARED_ACCOUNT: "1"'));
  assert.ok(browser[0].includes("shared-account.spec.ts editions.spec.ts"));
  assert.ok(!yaml.includes("tests/international/server.test.mjs"));
  for (const path of ["packages/api-client/site-routing.ts", "src/lib/api/core/site-routing.ts",
    "tests/pocketbase/shared-account.integration.mjs", "tests/e2e/specs/shared-account.spec.ts"]) {
    assert.equal(plan([path]).full, true, path);
  }
});
