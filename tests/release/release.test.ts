import { afterEach, beforeEach, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

let cwd: string;
beforeEach(() => { cwd = mkdtempSync(join(tmpdir(), "lemo-release-test-")); });
afterEach(() => { rmSync(cwd, { recursive: true, force: true }); });
function run(args: string[], scenario = "") {
  return spawnSync(process.execPath, ["--require", resolve("tests/release/mock-runtime.cjs"),
    resolve("scripts/release.mjs"), "--yes", "--host", "mock", ...args], {
    cwd, encoding: "utf8", env: { ...process.env, RELEASE_TEST_CASE: scenario },
  });
}

it("范围外的步骤直接失败", () => { expect(run(["--only", "9"]).status).toBe(1); });
it("非 main 分支在推送前退出", () => {
  const r = run(["--only", "2"], "branch");
  expect(r.status).toBe(1);
  expect(r.stdout).not.toContain("MOCK_PUSH");
});
it("部署前最后一次 SSH 探测失败即停止", () => {
  const r = run(["--only", "3"], "offline");
  expect(r.status).toBe(1);
  expect(r.stdout).not.toContain("MOCK_DEPLOY");
});
it.each(["adminOpen", "adminDown", "upstream401", "upstream403"])("后台或照片网关异常时发布检查失败 %s", scenario => {
  expect(run(["--only", "4"], scenario).status).toBe(1);
});
it("后端日志不足 200 天时拒绝通过", () => {
  expect(run(["--only", "4"], "short").status).toBe(1);
});

it("缺少 Caddy 证据导致验收失败", () => {
  expect(run(["--only", "4"], "missing").status).toBe(1);
});
it("写探针读取记录并通过标准输入发送第二次请求", () => {
  const r = run(["--only", "4", "--with-write-gates"]);
  expect(r.status, r.stdout + r.stderr).toBe(0);
  expect(r.stdout).toContain("3→4");
});
it("续跑保留验证结果，全程结束清理断点，fresh 忽略旧步骤", () => {
  expect(run(["--from", "3"], "missing").status).toBe(1);
  const fresh = run(["--fresh"]);
  expect(fresh.status).toBe(1); // 重新走到 commit，缺少显式文件
  expect(fresh.stderr).toContain("--files");
  expect(run(["--from", "3"], "missing").status).toBe(1);
  const resumed = run([]);
  expect(resumed.status, resumed.stdout + resumed.stderr).toBe(0);
  expect(resumed.stdout).not.toContain("MOCK_DEPLOY");
  expect(resumed.stdout).toContain("3 deploy、4 gates");
  expect(readdirSync(cwd)).toEqual([]);
});
