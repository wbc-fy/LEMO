/**
 * 静态守卫（R-10 后续）：公开路径禁止恢复**无界** getFullList。
 *
 * 为什么需要静态守卫而不是行为测试：无界全量查询不会抛错、页面也照常渲染，
 * 只是把整表拉进内存——分页改造一旦被"顺手加一行 getFullList"回退，
 * 行为测试（mock 了 pb）全绿，线上却在展柜/评论变多时越来越慢。
 * 所以直接读源码断言：
 *   1. 门禁文件里每个 `getFullList` 调用的 200 字符内必须出现 `filter`；
 *      「按 id 批量取」（getOwnedModelsByIds）是既有合规用法，显式白名单放行；
 *   2. 三个 Page 函数（实体/虚拟/收藏集）内部必须用 `getList`，不得出现 getFullList。
 *
 * 门禁范围：cabinet API、评论 API、展柜 hook、公开用户路由（/u/[handle]/**）。
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

/** 白名单函数：只按 id 批量取，调用点自带 filter（R-10 已确认合规） */
const GET_FULL_LIST_WHITELIST = ["getOwnedModelsByIds"];

const GUARDED_FILES = [
  "src/lib/api/cabinet.ts",
  "src/lib/api/posts/comments.ts",
  "src/features/cabinet/useCabinetData.ts",
];

/** /u/[handle]/** 下所有 ts/tsx（含嵌套路由 collectibles/[id]、collections/[id]） */
function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...walk(path));
    else if (/\.(ts|tsx)$/.test(name)) out.push(path);
  }
  return out;
}

function guardedSources(): { file: string; src: string }[] {
  const files = [
    ...GUARDED_FILES,
    ...walk(join(ROOT, "src/app/u/[handle]")).map((p) => relative(ROOT, p).replace(/\\/g, "/")),
  ];
  return files.map((file) => ({ file, src: readFileSync(join(ROOT, file), "utf8") }));
}

/**
 * 摘掉白名单函数的函数体再扫描：白名单是"该函数自己带 filter"的显式例外，
 * 不是全局豁免。切点取函数声明到下一个顶层 `export`（本文件该函数后紧跟
 * fetchServerOwnedModel 的注释与导出，切掉不会误伤别的调用点）。
 */
function stripWhitelisted(src: string): string {
  let out = src;
  for (const name of GET_FULL_LIST_WHITELIST) {
    const start = out.indexOf(`export async function ${name}`);
    if (start < 0) continue;
    const next = out.indexOf("\nexport ", start + 1);
    out = out.slice(0, start) + out.slice(next < 0 ? out.length : next);
  }
  return out;
}

/** 违规点：`getFullList(...)` 调用后 200 字符内没有 `filter` */
function violations(src: string): number[] {
  const found: number[] = [];
  const re = /getFullList\s*(?:<[^>]*>)?\s*\(/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(src))) {
    const window = src.slice(match.index, match.index + 200);
    if (!window.includes("filter")) found.push(match.index);
  }
  return found;
}

/** 取函数体：先配对参数括号（签名里可能有默认值对象 `query = {}`，不能直接找第一个
 *  花括号），再按花括号配平取出函数体（本仓代码模板串里的 ${} 也是配平的）。 */
function functionBody(src: string, name: string): string {
  const sig = src.indexOf(`function ${name}(`);
  if (sig < 0) throw new Error(`未找到函数 ${name}`);
  let depth = 0;
  let close = -1;
  for (let i = src.indexOf("(", sig); i < src.length; i += 1) {
    if (src[i] === "(") depth += 1;
    else if (src[i] === ")") {
      depth -= 1;
      if (depth === 0) {
        close = i;
        break;
      }
    }
  }
  if (close < 0) throw new Error(`函数 ${name} 的参数括号不闭合`);
  const open = src.indexOf("{", close);
  depth = 0;
  for (let i = open; i < src.length; i += 1) {
    if (src[i] === "{") depth += 1;
    else if (src[i] === "}") {
      depth -= 1;
      if (depth === 0) return src.slice(open, i + 1);
    }
  }
  throw new Error(`函数 ${name} 的花括号不闭合`);
}

describe("静态守卫：公开路径禁止无界 getFullList", () => {
  it("守卫逻辑自身可判红（无 filter 的调用必须被抓到、带 filter 的放行）", () => {
    const bad = `await pb().collection("owned_models").getFullList({ sort: "-created" });`;
    const good = `await pb().collection("owned_models").getFullList({ filter: "ownerId=1" });`;
    expect(violations(bad)).toHaveLength(1);
    expect(violations(good)).toHaveLength(0);
  });

  it("门禁文件里不存在「不带 filter 的 getFullList 调用」", () => {
    const offenders: string[] = [];
    for (const { file, src } of guardedSources()) {
      for (const index of violations(stripWhitelisted(src))) {
        const line = src.slice(0, index).split("\n").length;
        offenders.push(`${file}:${line}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("白名单函数 getOwnedModelsByIds 真实存在且自带 filter（放行不是空转）", () => {
    const cabinet = readFileSync(join(ROOT, "src/lib/api/cabinet.ts"), "utf8");
    const body = functionBody(cabinet, "getOwnedModelsByIds");
    expect(body).toContain("getFullList");
    expect(body).toContain("filter");
    // 白名单摘除后，该函数的调用点不再参与扫描（避免"摘了个不存在的函数"式假绿）
    expect(stripWhitelisted(cabinet)).not.toContain("export async function getOwnedModelsByIds");
  });

  it("三个展柜 Page 函数内部用的是 getList，而不是 getFullList", () => {
    const cabinet = readFileSync(join(ROOT, "src/lib/api/cabinet.ts"), "utf8");
    for (const name of ["getOwnedModelsPage", "getVirtualCollectiblesPage", "getCollectionSetsPage"]) {
      const body = functionBody(cabinet, name);
      expect(body, `${name} 必须走 getList`).toContain("getList<Row>");
      expect(body, `${name} 不得出现 getFullList`).not.toContain("getFullList");
    }
  });

  it("评论分页 getCommentsPage 内部用 getList（评论路径同样禁止全量）", () => {
    const comments = readFileSync(join(ROOT, "src/lib/api/posts/comments.ts"), "utf8");
    const body = functionBody(comments, "getCommentsPage");
    expect(body).toContain("getList<Row>");
    expect(body).not.toContain("getFullList");
  });
});
