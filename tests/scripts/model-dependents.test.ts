import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts from "typescript";
import { expect, it, vi } from "vitest";
import { plan, withDependents } from "../../scripts/ci-impact.mjs";
import { modelDependents } from "../../scripts/lib/model-dependents.mjs";

const price = "packages/model-library/kitPrices.ts";
it("新增的工作区转导出、别名和动态引用自动补测，保留已有过滤和跨端检查", () => {
  const root = mkdtempSync(join(tmpdir(), "lemo-model-"));
  const put = (path: string, source: string) => writeFileSync(join(root, path), source);
  const analyze = () => modelDependents(ts, root);
  try {
    for (const dir of ["src", "tests", "apps", "packages/model-library"]) mkdirSync(join(root, dir), { recursive: true });
    put("package.json", JSON.stringify({ workspaces: ["packages/model-library"] }));
    const manifest = "packages/model-library/package.json";
    put(manifest, readFileSync(manifest, "utf8"));
    put(price, "export const amount = 1;");
    put("packages/model-library/kitMarketBars.ts", 'export * from "./kitPrices";');
    put("src/bridge.ts", 'export { amount } from "@lemo/model-library/kitMarketBars";');
    put("tests/first.test.ts", 'import "@/bridge";');
    put("tests/other.test.ts", 'export {};');
    const titles = "packages/model-library/kitTitles.ts";
    put(titles, "export const title = 1;");
    put("src/labels.ts", 'export * from "@lemo/model-library/kitTitles";');
    put("tests/labels.test.ts", 'import "@/labels";');
    const scan = (modules: string[]) => modelDependents(ts, root, modules);
    const onlyTitles = withDependents([titles], scan);
    expect(onlyTitles.unit).toContain("tests/labels.test.ts");
    expect(onlyTitles.unit).not.toContain("tests/first.test.ts");
    const mixed = withDependents([price, titles], scan);
    expect(mixed.unit).toEqual(expect.arrayContaining(["tests/first.test.ts", "tests/labels.test.ts"]));
    mkdirSync(join(root, "packages/ui"));
    put("package.json", JSON.stringify({ workspaces: ["packages/model-library", "packages/ui"] }));
    put("packages/ui/package.json", JSON.stringify({ name: "@lemo/ui", exports: { "./drawerGesture": "./drawerGesture.ts" } }));
    const gesture = "packages/ui/drawerGesture.ts";
    put(gesture, "export const level = 1;");
    put("src/drawer.ts", 'export * from "@lemo/ui/drawerGesture";');
    put("tests/alternate.test.ts", 'import "@/drawer";');
    const onlyGesture = withDependents([gesture], scan);
    expect(onlyGesture.unit).toContain("tests/alternate.test.ts");
    expect(onlyGesture.unit).not.toContain("tests/labels.test.ts");
    expect(withDependents([gesture, titles], scan).unit)
      .toEqual(expect.arrayContaining(["tests/alternate.test.ts", "tests/labels.test.ts"]));
    const before = withDependents([price], analyze);
    expect(before.unit).not.toContain("tests/labels.test.ts");
    expect(before.unit).toContain("tests/first.test.ts");
    put("src/reuse.ts", 'export const load = () => import("./bridge");');
    put("tests/added.test.tsx", 'import "@/reuse";');
    const after = withDependents([price], analyze);
    expect(after).toEqual({ ...before, unit: [...before.unit, "tests/added.test.tsx"].sort() });
    expect(after.unit).not.toContain("tests/other.test.ts");
    expect(after.unit).toEqual(expect.arrayContaining(plan([price]).unit));
    for (const invalid of ['export * from "./missing"', "import(x)", "export const = 1"]) {
      put("src/reuse.ts", invalid);
      expect(withDependents([price], analyze).full).toBe(true);
    }
    put("src/reuse.ts", "");
    put("apps/names.ts", 'export * from "@/labels";');
    put("tests/via-app.test.ts", 'import "../apps/names";');
    put(titles, 'export * from "./kitPrices";');
    expect(withDependents([price], scan).unit).toContain("tests/via-app.test.ts");
    put("packages/model-library/unlisted.ts", "export {};");
    for (const edge of ['import "@/bridge";', 'import "../../src/bridge";', 'import "../ui/drawerGesture";',
      'import "@lemo/ui/drawerGesture";', 'import "external";', 'import "./unlisted";',
      'import "./unknown";', 'import("./kitPrices")', 'require("./kitPrices")']) {
      put(titles, edge);
      expect(withDependents([price], scan).full, edge).toBe(true);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it("纯文档和其他模块不加载编译器，混入高风险或未知改动不降级", () => {
  const analyze = vi.fn(() => { throw Error("无解析器"); });
  expect(withDependents(["README.md"], analyze).web).toBe("skip");
  expect(withDependents(["src/lib/kitArt.ts"], analyze).web).toBe("targeted");
  for (const extra of ["src/lib/auth.ts", "src/lib/nativeCabinet.ts", "src/lib/api/kits/prices.ts",
    "packages/model-library/unknown.ts", "Dockerfile"]) {
    expect(withDependents([price, extra], analyze).full).toBe(true);
  }
  expect(analyze).not.toHaveBeenCalled();
  expect(withDependents([price], analyze).full).toBe(true);
  expect(analyze).toHaveBeenCalledOnce();
});

it("核心包能追踪共享类型，不能借类型通道导入运行代码或网页", () => {
  const root = mkdtempSync(join(tmpdir(), "lemo-core-types-"));
  try {
    const put = (path: string, source: string) => writeFileSync(join(root, path), source);
    const workspaces = ["packages/community", "packages/api-client"];
    for (const dir of ["src", "apps", "tests", ...workspaces]) mkdirSync(join(root, dir), { recursive: true });
    put("package.json", JSON.stringify({ workspaces }));
    for (const dir of workspaces) put(dir + "/package.json", readFileSync(dir + "/package.json", "utf8"));
    const types = "packages/api-client/domain.ts";
    const module = "packages/community/messages.ts";
    put(types, "export type Post = { id: string };");
    put(module, 'import type { Post } from "@lemo/api-client/domain";');
    put("tests/mail.test.ts", 'import "@lemo/community/messages";');
    const scan = () => modelDependents(ts, root, [types]);
    expect(scan().tests).toEqual(["tests/mail.test.ts"]);
    for (const edge of ['import "@lemo/api-client/domain";', 'import "pocketbase";',
      'import type { Post } from "@/lib/types";', 'import("@lemo/api-client/domain");']) {
      put(module, edge);
      expect(scan, edge).toThrow("无法确认包内依赖");
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
