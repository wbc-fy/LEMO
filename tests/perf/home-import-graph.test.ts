/**
 * 首屏依赖图回归（2026-12-07 首屏性能批）。
 *
 * 背景：LESSONS §1.13 记录过「重组件被静态 import 拖进轻路由」。首页这次也踩到
 * 同类问题：`@/lib/api` 总入口把 12 个域（含 admin/modparts/build/cabinet）和
 * `@/lib/mock` 全量种子一起拖进首屏 chunk。这个测试把「首屏客户端依赖图」钉住：
 *
 *  1. 首屏客户端图里不得出现 three / R3F / drei / 灯箱等重型包；
 *  2. 不得静态到达 `src/lib/api/index.ts`（总入口）和 `src/lib/mock/index.ts`
 *     （全量 mock）——首屏要用哪个域就直连那个域文件；
 *  3. 论坛/官方/关注三个非首屏频道必须走 `next/dynamic` 动态 import，
 *     不能被 HomeTabs 静态拖进首屏。
 *
 * 这是结构性断言，不依赖构建产物：CI 的 `npm test` 在 `npm run build` 之前就能拦住
 * 回归。真正的字节数由 scripts/perf/home-bundle.mjs 与 home-first-paint.mjs 量。
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, extname, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = resolve(__dirname, "../../src");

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

/** 静态 import / 静态再导出（`import type` 是类型擦除，不算运行时依赖） */
function staticImports(source: string): string[] {
  const specs: string[] = [];
  const importRe = /(^|[\n;])\s*import\s+([\s\S]*?)\s+from\s+["']([^"']+)["']/g;
  let match: RegExpExecArray | null;
  while ((match = importRe.exec(source))) {
    if (/^\s*type\s/.test(match[2])) continue;
    specs.push(match[3]);
  }
  // 副作用 import（import "x"）
  const sideEffectRe = /(^|[\n;])\s*import\s+["']([^"']+)["']/g;
  while ((match = sideEffectRe.exec(source))) specs.push(match[2]);
  // 静态再导出（export ... from "x"），`export type ... from` 同样擦除
  const reExportRe = /(^|[\n;])\s*export\s+([\s\S]*?)\s+from\s+["']([^"']+)["']/g;
  while ((match = reExportRe.exec(source))) {
    if (/^\s*type\s/.test(match[2])) continue;
    specs.push(match[3]);
  }
  return specs;
}

type Graph = {
  files: Set<string>;
  packages: Set<string>;
};

/** 从若干入口做 BFS；动态 import() 是刻意允许的边界，不跟进 */
function walk(entries: string[]): Graph {
  const files = new Set<string>();
  const packages = new Set<string>();
  const queue = entries.map((entry) => resolve(SRC, entry));
  while (queue.length) {
    const file = queue.pop()!;
    if (files.has(file)) continue;
    if (!existsSync(file)) continue;
    files.add(file);
    const source = readFileSync(file, "utf8");
    for (const spec of staticImports(source)) {
      if (spec.endsWith(".css")) continue;
      const resolved = resolveSpecifier(file, spec);
      if (resolved) queue.push(resolved);
      else if (!spec.startsWith(".") && !spec.startsWith("@/") && !spec.startsWith("node:")) {
        // 包名（含子路径）只保留顶层包名
        const name = spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0];
        packages.add(name);
      }
    }
  }
  return { files, packages };
}

const HOME_ENTRIES = [
  "app/layout.tsx",
  "features/feed/HomeTabs.tsx",
  "features/messages/MessagesBadge.tsx",
  "features/auth/useAuth.ts",
  "components/ui/BottomNav.tsx",
  "components/post/NoteCard.tsx",
  "lib/interactions.ts",
];

const HEAVY_PACKAGES = ["three", "@react-three/fiber", "@react-three/drei", "three-stdlib", "yet-another-react-lightbox"];

const rel = (file: string) => file.replace(SRC + "\\", "").replace(SRC + "/", "").replace(/\\/g, "/");

describe("首页首屏客户端依赖图", () => {
  const graph = walk(HOME_ENTRIES);

  it("不包含 three / R3F / drei / 灯箱等重型包", () => {
    const hit = HEAVY_PACKAGES.filter((pkg) => graph.packages.has(pkg));
    expect(hit, `首屏依赖命中重型包：${hit.join(", ")}`).toEqual([]);
  });

  it("不静态到达 @/lib/api 总入口（会拖入全部 12 个域）", () => {
    const barrel = resolve(SRC, "lib/api/index.ts");
    expect(graph.files.has(barrel), "首屏图里出现了 src/lib/api/index.ts，请改为直连具体域文件").toBe(false);
  });

  it("不静态到达 @/lib/mock 总入口（会拖入全量 mock 种子）", () => {
    const barrel = resolve(SRC, "lib/mock/index.ts");
    expect(graph.files.has(barrel), "首屏图里出现了 src/lib/mock/index.ts，请改为直连具体 mock 子模块").toBe(false);
  });

  it("非首屏频道使用动态 import（首次点开才加载）", () => {
    const homeTabs = readFileSync(resolve(SRC, "features/feed/HomeTabs.tsx"), "utf8");
    for (const channel of ["FollowingFeed", "ModelNews", "ForumFeedLoader", "OfficialOrgsPanel"]) {
      expect(homeTabs).toMatch(new RegExp(`import\\("@/features/feed/${channel}"\\)`));
    }
    expect(graph.files.has(resolve(SRC, "features/feed/ForumFeedLoader.tsx"))).toBe(false);
    expect(graph.files.has(resolve(SRC, "features/feed/FollowingFeed.tsx"))).toBe(false);
    expect(graph.files.has(resolve(SRC, "features/feed/OfficialOrgsPanel.tsx"))).toBe(false);
  });

  it("首屏依赖图规模有上限（防新增重型模块悄悄进首屏）", () => {
    // 当前实测约 60 个源码文件；上限留出正常增长余量，异常拉入整套域会立刻超限。
    expect(graph.files.size, [...graph.files].map(rel).sort().join("\n")).toBeLessThanOrEqual(90);
  });
});
