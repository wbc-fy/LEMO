// @vitest-environment node
import { readFileSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import { expect, it } from "vitest";
import ts from "typescript";
import { SRC } from "../perf/import-graph";

const features = resolve(SRC, "features") + sep;

// 只检查结构，不把注释、字符串或聊天状态的 send 当作网络请求。
function violations(file: string, source: string, inApi: boolean) {
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const problems: string[] = [];
  const factories = new Set(["pb"]);
  const clients = new Set<string>();
  function client(node: ts.Expression): boolean {
    return (ts.isIdentifier(node) && clients.has(node.text)) ||
      (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && factories.has(node.expression.text));
  }
  function report(node: ts.Node) {
    const { line } = ast.getLineAndCharacterOfPosition(node.getStart());
    problems.push(relative(SRC, file) + ":" + (line + 1) + " " + node.getText());
  }
  function visit(node: ts.Node) {
    if (inApi) {
      const spec = ts.isImportDeclaration(node) || ts.isExportDeclaration(node) ? node.moduleSpecifier
        : ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword ? node.arguments[0] : null;
      if (spec && ts.isStringLiteral(spec)) {
        const target = spec.text.startsWith("@/") ? resolve(SRC, spec.text.slice(2)) : resolve(dirname(file), spec.text);
        if ((target + sep).startsWith(features)) report(spec);
      }
    } else {
      if (ts.isImportSpecifier(node) && node.propertyName?.text === "pb") factories.add(node.name.text);
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && client(node.initializer)) {
        clients.add(node.name.text);
      }
      if (ts.isPropertyAccessExpression(node)) {
        if (node.name.text === "send" && client(node.expression)) report(node);
        if (node.name.text === "collection" && ts.isCallExpression(node.parent)) {
          const next = node.parent.parent;
          // 独立实时客户端的订阅和取消仍由组件管理。
          if (!ts.isPropertyAccessExpression(next) || !["subscribe", "unsubscribe"].includes(next.name.text)) report(node);
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  return problems;
}

it("跨行请求、别名、动态反向导入均能检出，允许会话监听和实时订阅", () => {
  const file = resolve(features, "test.ts");
  expect(violations(file, `
    import { pb as connect } from "@/lib/pocketbase";
    const db = connect();
    db.send("/example");
    pb()
      .collection("posts").getList();
    db.authStore.onChange(() => {});
    client.collection("alerts").subscribe("*", handler);
    store.send("ok");
  `, false)).toHaveLength(2);
  expect(violations(resolve(SRC, "lib/api/test.ts"),
    'import type { Row } from "../../features/test"; import("@/features/test");', true)).toHaveLength(2);
});

it.each(["features", "lib/api"])("%s 遵守页面与业务接口之间的依赖方向", (folder) => {
  const files = ts.sys.readDirectory(resolve(SRC, folder), [".ts", ".tsx"]);
  expect(files.length).toBeGreaterThan(0);
  expect(files.flatMap(file => violations(file, readFileSync(file, "utf8"), folder === "lib/api"))).toEqual([]);
});
