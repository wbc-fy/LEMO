// @vitest-environment node
import { readFileSync, readdirSync } from "node:fs";
import { isBuiltin } from "node:module";
import { relative, resolve, sep } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";
import { SRC, staticImports } from "../perf/import-graph";

const entries = [
  ...["search", "discover", "budget", "localCatalog", "releases"].map(name => `lib/api/kits/${name}.ts`),
  "app/api/search/kits/route.ts",
  "app/api/search/discover/route.ts",
];
const forbidden = /^(?:components\/|features\/|lib\/api\/(?:posts|messages|interactions|international|notifications)[./]|lib\/edition\/(?:discussion|mail|archive|publications|publication-query|publication-client|publication-content|publication-discussion|publication-interactions)[./])/;
const query = "lib/edition/publication-query.ts";
const queryForbidden = /^(?:\.\.\/|app\/|components\/|features\/|lib\/(?:api\/|edition\/|pocketbase[./]))/;
const root = resolve(SRC, "..");
const config = ts.readConfigFile(resolve(root, "tsconfig.json"), ts.sys.readFile).config;
const { options } = ts.convertCompilerOptionsFromJson(config.compilerOptions, root);

// 沿用首屏测试对纯类型和重导出的判定。产品边界也涵盖延迟加载的模块。
function dependencies(file: string, source: string, strict = false) {
  const specs = staticImports(file, source);
  if (strict || /\b(?:import|require)\s*(?:\(|\/)/.test(source)) {
    function visit(node: ts.Node) {
      if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) && node.expression.text === "require"))) {
        const arg = node.arguments[0];
        if (arg && ts.isStringLiteralLike(arg)) specs.push(arg.text);
        else if (strict) throw Error(`${file} 的动态依赖无法静态核对`);
      }
      ts.forEachChild(node, visit);
    }
    visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest));
  }
  return specs;
}

// 多入口广度优先，每个模块只查一次，循环引用也能给出最短违规链路。
function violations(starts: string[], read = (name: string) => readFileSync(resolve(SRC, name), "utf8")) {
  const paths = new Map<string, string[]>(starts.map(name => [name, [name]]));
  const problems: string[] = [];
  for (const [name, chain] of paths) {
    const publicQuery = chain[0] === query;
    if (publicQuery ? name !== query && name !== "../packages/model-library/kitQuery.ts" && queryForbidden.test(name) : forbidden.test(name)) {
      problems.push(chain.join(" → "));
      continue;
    }
    const file = resolve(SRC, name);
    for (const spec of dependencies(file, read(name), publicQuery)) {
      if (!spec.startsWith(".") && !spec.startsWith("@/") && !spec.startsWith("@lemo/")) {
        // 公开查询只用本地纯函数和 zod，传输与凭证交给调用方。
        if (publicQuery && spec !== "zod") problems.push([...chain, spec].join(" → "));
        continue;
      }
      const target = ts.resolveModuleName(spec, file, options, ts.sys).resolvedModule;
      if (!target) throw Error(`无法解析 ${name} → ${spec}`);
      if (/\.d\.[cm]?ts$|\.json$/.test(target.resolvedFileName)) continue;
      const next = relative(SRC, target.resolvedFileName).split(sep).join("/");
      if (!paths.has(next)) paths.set(next, [...chain, next]);
    }
  }
  return problems;
}

// Dockerfile 只复制 international/archive/*.mjs 和 schema.sql，外部运行依赖仅 sharp。
// 检查全部随镜像交付的模块，包括尚未挂到 HTTP 路由的审核任务。
function communityViolations(files: Map<string, string>) {
  const problems: string[] = [];
  for (const [name, source] of files) {
    for (const spec of dependencies(name, source, true)) {
      if (isBuiltin(spec) || spec === "sharp") continue;
      if (spec.startsWith("./") && files.has(spec.slice(2))) continue;
      problems.push(`${name} → ${spec}`);
    }
  }
  return problems;
}

it("国际社区镜像内的模块不依赖原站脚本、前端或未打包的供应商 SDK", () => {
  const dir = resolve(root, "international/archive");
  const files = new Map(readdirSync(dir).filter(name => name.endsWith(".mjs"))
    .map(name => [name, readFileSync(resolve(dir, name), "utf8")]));
  expect(files.has("start.mjs")).toBe(true);
  expect(communityViolations(files)).toEqual([]);
});

it("国际审核可以复用协议，但不能直接加载原站执行入口", () => {
  const files = new Map([
    ["store.mjs", 'import "./review.mjs"; import "node:sqlite";'],
    ["review.mjs", `
      import sharp from "sharp";
      export * from "../scripts/green-review.mjs";
      const run = () => import("@alicloud/green20220302");
      require("./missing.mjs");
    `],
  ]);
  expect(communityViolations(files)).toEqual([
    "review.mjs → ../scripts/green-review.mjs",
    "review.mjs → @alicloud/green20220302",
    "review.mjs → ./missing.mjs",
  ]);
  files.set("review.mjs", "export const load = path => import(path)");
  expect(() => communityViolations(files)).toThrow("动态依赖");
});

it("共享模型搜索不能经中间模块依赖社区业务或界面", () => {
  expect(violations(entries)).toEqual([]);
});

it("国际图文查询复用检索词，不依赖页面、写入、私有预览、会话或审核 SDK", () => {
  expect(violations([query])).toEqual([]);
  const search = "lib/api/kits/search.ts";
  expect(violations([search], () => 'export * from "@/lib/edition/publication-query"'))
    .toEqual([search + " → " + query]);
  expect(violations([search], () => 'import "@/lib/edition/publication-client"'))
    .toEqual([search + " → lib/edition/publication-client.ts"]);
  const interactions = "lib/edition/publication-interactions.ts";
  expect(dependencies(interactions, readFileSync(resolve(SRC, interactions), "utf8"), true).sort())
    .toEqual(["./publication-query", "zod"]);
  const discussion = "lib/edition/publication-discussion.ts";
  expect(dependencies(discussion, readFileSync(resolve(SRC, discussion), "utf8"), true).sort())
    .toEqual(["./publication-query", "zod"]);
  const content = "lib/edition/publication-content.ts";
  expect(dependencies(content, readFileSync(resolve(SRC, content), "utf8"), true).sort())
    .toEqual(["./publication-client", "./session", "react"]);
  const client = "lib/edition/publication-client.ts";
  expect(dependencies(client, readFileSync(resolve(SRC, client), "utf8"), true).sort())
    .toEqual(["./publication-query", "./session", "zod"]);
});

it("跨工作区继续检查查询词包，禁止引入其他读写模块", () => {
  const module = "../packages/model-library/kitQuery.ts";
  const problems = violations([query], name => name === query
    ? 'import "@lemo/model-library/kitQuery";'
    : 'import "@/lib/pocketbase"; import("@lemo/model-library/prices");');
  expect(problems.sort()).toEqual(["../packages/model-library/prices.ts", "lib/pocketbase.ts"]
    .map(file => [query, module, file].join(" → ")).sort());
});

it("查询经共享词表间接加载私有依赖也会被拦截", () => {
  const bridge = "lib/searchTerms.ts";
  const problems = violations([query], name => name === query
    ? 'import "zod"; import "../searchTerms";'
    : 'import "@/app/page"; import "./pocketbase"; export * from "./api/posts/publishing";' +
      'import "./edition/publications"; import("./edition/session"); require("@alicloud/green20220302");');
  expect(problems.sort()).toEqual([
    "app/page.tsx", "lib/pocketbase.ts", "lib/api/posts/publishing.ts",
    "lib/edition/publications.ts", "lib/edition/session.ts", "@alicloud/green20220302",
  ].map(target => [query, bridge, target].join(" → ")).sort());
});

it("循环中重导出的延迟加载仍会被检出，纯类型引用不参与", () => {
  const sources: Record<string, string> = {
    "lib/api/kits/search.ts": `
      import type { Post } from "@/lib/api/posts";
      export { type Row } from "@/lib/api/interactions";
      export * from "./discover";
    `,
    "lib/api/kits/discover.ts": `
      import "./search";
      export const load = () => import("@/lib/api/messages");
    `,
  };
  expect(violations(["lib/api/kits/search.ts"], name => sources[name])).toEqual([
    "lib/api/kits/search.ts → lib/api/kits/discover.ts → lib/api/messages.ts",
  ]);
});
