// @vitest-environment node
import { readFileSync } from "node:fs";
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
const query = "lib/api/query-boundary.ts";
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

it("共享模型搜索不能经中间模块依赖社区业务或界面", () => {
  expect(violations(entries)).toEqual([]);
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
      'import "./edition/business"; import("./api/international"); require("@alicloud/green20220302");');
  expect(problems.sort()).toEqual([
    "app/page.tsx", "lib/pocketbase.ts", "lib/api/posts/publishing.ts",
    "lib/edition/business.ts", "lib/api/international.ts", "@alicloud/green20220302",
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
