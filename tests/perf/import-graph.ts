import { existsSync, readFileSync } from "node:fs";
import { dirname, extname, resolve } from "node:path";
import ts from "typescript";

export const SRC = resolve(__dirname, "../../src");

/** 模块说明符 → 源文件绝对路径（只解析 @/ 别名与相对路径；包名返回 null） */
function resolveSpecifier(fromFile: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = resolve(SRC, spec.slice(2));
  else if (spec.startsWith("./") || spec.startsWith("../")) base = resolve(dirname(fromFile), spec);
  else return null;
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.js`,
    `${base}.mjs`,
    resolve(base, "index.ts"),
    resolve(base, "index.tsx"),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate) && !candidate.endsWith(".d.ts")) {
      // 目录命中的是 index 文件，base 本身可能是目录
      if (extname(candidate)) return candidate;
    }
  }
  return null;
}

// 只跟进有运行时值的静态导入和再导出。类型、动态 import 和 CSS 均不算首屏脚本。
function staticImports(file: string, source: string): string[] {
  const specs: string[] = [];
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest);
  for (const node of ast.statements) {
    if (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) continue;
    if (!node.moduleSpecifier || !ts.isStringLiteral(node.moduleSpecifier)) continue;
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause;
      if (clause?.isTypeOnly) continue;
      const names = clause?.namedBindings;
      if (!clause?.name && names && ts.isNamedImports(names) && names.elements.length &&
          names.elements.every((part) => part.isTypeOnly)) continue;
    } else {
      if (node.isTypeOnly) continue;
      const names = node.exportClause;
      if (names && ts.isNamedExports(names) && names.elements.length &&
          names.elements.every((part) => part.isTypeOnly)) continue;
    }
    specs.push(node.moduleSpecifier.text);
  }
  return specs;
}

type Graph = {
  files: Set<string>;
  packages: Set<string>;
  edges: Map<string, string[]>;
};

/** 从若干入口遍历静态依赖；动态 import() 是刻意允许的边界，不跟进 */
export function walk(entries: string[]): Graph {
  const files = new Set<string>();
  const packages = new Set<string>();
  const edges = new Map<string, string[]>();
  const queue = entries.map((entry) => resolve(SRC, entry));
  while (queue.length) {
    const file = queue.pop()!;
    if (files.has(file)) continue;
    files.add(file);
    const source = readFileSync(file, "utf8");
    const imports: string[] = [];
    edges.set(file, imports);
    for (const spec of staticImports(file, source)) {
      if (spec.endsWith(".css")) continue;
      const resolved = resolveSpecifier(file, spec);
      if (resolved) {
        imports.push(resolved);
        queue.push(resolved);
      } else if (!spec.startsWith(".") && !spec.startsWith("@/") && !spec.startsWith("node:")) {
        // 包名（含子路径）只保留顶层包名
        const name = spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0];
        packages.add(name);
      }
    }
  }
  return { files, packages, edges };
}
