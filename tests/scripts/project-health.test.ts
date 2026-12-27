import { spawnSync } from "node:child_process";
import { expect, it } from "vitest";

it("项目巡检只读、脱敏，缺少备份或样本时不报正常", () => {
  const result = spawnSync("python", ["-B", "-m", "unittest", "scripts.ops.test_project_health", "scripts.ops.test_health_status"], {
    encoding: "utf8", windowsHide: true, timeout: 30_000,
  });
  expect(result.status, result.error?.message ?? result.stderr).toBe(0);
}, 35_000);
