/**
 * 公开路径不允许无筛选的全量查询。逐层检查入口、展柜仓库和共用分页实现，
 * 避免拆分文件后仅扫描到转发入口，或由注释、相邻函数中的 filter 造成误判。
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return walk(path);
    return /\.tsx?$/.test(name) ? [relative(ROOT, path).replace(/\\/g, "/")] : [];
  });
}

const files = [
  "src/lib/api/cabinet.ts",
  "src/lib/api/posts/comments.ts",
  "src/features/cabinet/useCabinetData.ts",
  ...walk(join(ROOT, "src/lib/api/cabinet")),
  ...walk(join(ROOT, "packages/cabinet")),
  ...walk(join(ROOT, "src/app/u/[handle]")),
];

function source(file: string, code = readFileSync(join(ROOT, file), "utf8")) {
  return ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
}

function calls(node: ts.Node, name: string): ts.CallExpression[] {
  const found: ts.CallExpression[] = [];
  function visit(child: ts.Node) {
    if (ts.isCallExpression(child)) {
      const callee = child.expression;
      const id = ts.isPropertyAccessExpression(callee) ? callee.name : callee;
      if (ts.isIdentifier(id) && id.text === name) found.push(child);
    }
    ts.forEachChild(child, visit);
  }
  visit(node);
  return found;
}

function body(file: ts.SourceFile, name: string): ts.Block {
  const nodes = file.fileName.endsWith("cabinet/repository.ts") && name !== "createCabinetRepository"
    ? body(file, "createCabinetRepository").statements : file.statements;
  for (const node of nodes) {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name && node.body) return node.body;
  }
  throw Error(file.fileName + " 找不到 " + name);
}

function violations(file: ts.SourceFile) {
  return calls(file, "getFullList").filter(call => !call.arguments.some(arg =>
    ts.isObjectLiteralExpression(arg) && arg.properties.some(prop =>
      (ts.isShorthandPropertyAssignment(prop) || ts.isPropertyAssignment(prop)) && prop.name.getText() === "filter"
    )
  )).map(call => file.fileName + ":" + (file.getLineAndCharacterOfPosition(call.getStart()).line + 1));
}

function expectPaged(node: ts.Node, next: string) {
  expect(calls(node, next).length, next + " 必须参与分页").toBeGreaterThan(0);
  for (const name of ["getFullList", "listAllRows", "ownerRows"]) {
    expect(calls(node, name), "分页不能调用 " + name).toHaveLength(0);
  }
}

describe("静态守卫：公开路径禁止无界 getFullList", () => {
  it("仅当前调用的筛选参数可放行，忽略注释和相邻调用", () => {
    const test = source("test.ts", `
      api.getFullList({ sort: "-created" }); // filter
      api.getFullList<Row>({ filter: "ownerId=1" });
      api.getFullList(100, { filter });
    `);
    expect(violations(test)).toEqual(["test.ts:2"]);
  });

  it("扫描所有展柜子模块和公开路由，不豁免批量读取", () => {
    expect(files.flatMap(file => violations(source(file)))).toEqual([]);
  });

  it("收藏集详情只查关联的行并校验归属", () => {
    const detail = body(source("src/lib/api/cabinet/showcase.ts"), "getOwnedModelsByIds");
    expect(calls(detail, "publicModelRows")).toHaveLength(1);
    const rows = body(source("packages/cabinet/repository.ts"), "publicModelRows");
    expect(calls(rows, "getFullList")).toHaveLength(1);
    expect(rows.getText()).toContain("ownerId=");
    expect(rows.getText()).toContain("ids.map");
  });

  it("三个展柜分页入口都经仓库使用共用分页", () => {
    const pages = source("src/lib/api/cabinet/pages.ts");
    const repository = source("packages/cabinet/repository.ts");
    for (const [page, read] of [
      ["getOwnedModelsPage", "modelPage"],
      ["getVirtualCollectiblesPage", "virtualPage"],
      ["getCollectionSetsPage", "setPage"],
    ]) {
      expectPaged(body(pages, page), read);
      expectPaged(body(repository, read), "listPage");
    }
  });

  it("评论分页和共用分页最终调用 getList", () => {
    expectPaged(body(source("src/lib/api/posts/comments.ts"), "getCommentsPage"), "listPage");
    expectPaged(body(source("src/lib/api/core/records.ts"), "listPage"), "getList");
  });
});
