import { spawnSync } from "node:child_process";
import { expect, test } from "@playwright/test";

// 用同一轮浏览器将要打开的生产构建，不能读开发服务器的 .next。
test("主要入口的首载脚本在体积预算内", async () => {
  const result = spawnSync(process.execPath, [
    "scripts/perf/page-budget.mjs", process.env.LEMO_E2E_DIST_DIR || ".e2e-next",
  ], { encoding: "utf8", windowsHide: true, timeout: 20_000 });
  console.log(result.stdout);
  expect(result.status, result.error?.message ?? (result.stderr || result.stdout)).toBe(0);
});
