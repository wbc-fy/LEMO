// @vitest-environment node
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { expect, it } from "vitest";
import { isolatedPaths, pocketBaseRuntime, resolvePocketBaseBinary } from "../../services/backend-cn/index.mjs";
import { createCommunityServer } from "../../services/backend-global/index.mjs";
import { createCommunityServer as original } from "../../international/server.mjs";
import { productScope } from "../../scripts/lib/product-scope.mjs";

const scripts = JSON.parse(readFileSync("package.json", "utf8")).scripts;
it("国内入口以仓库为基准定位程序，临时库独立使用原迁移与钩子", () => {
  expect(scripts["pb:serve"]).toBe("node services/backend-cn/index.mjs serve --http=127.0.0.1:8090");
  expect(scripts["pb:migrate"]).toBe("node services/backend-cn/index.mjs migrate up");
  expect(resolvePocketBaseBinary("")).toBe(resolve("backend", process.platform === "win32" ? "pocketbase.exe" : "pocketbase"));
  expect(resolvePocketBaseBinary("alternate/pb")).toBe(resolve("alternate/pb"));
  const dir = join(tmpdir(), "lemo-fixture");
  expect(isolatedPaths(dir)).toEqual(["--dir", join(dir, "pb_data"), "--migrationsDir", resolve("backend/pb_migrations"),
    "--hooksDir", resolve("backend/pb_hooks"), "--hooksWatch=false"]);
  expect(() => pocketBaseRuntime(process.execPath)).toThrow(/版本与 backend\/Dockerfile 不一致/);
  expect(readFileSync("backend/Dockerfile", "utf8")).toContain('ENTRYPOINT ["/pb/entrypoint.sh"]');
});

it("国际入口复用原创建函数与命令行校验，无效端口在监听前被拒绝", () => {
  expect(createCommunityServer).toBe(original);
  expect(scripts["community:serve"]).toBe("node services/backend-global/index.mjs");
  const [command, file] = scripts["community:serve"].split(" ");
  expect(command).toBe("node");
  const result = spawnSync(process.execPath, [resolve(file)], {
    cwd: tmpdir(),
    env: { NODE_ENV: "test", PORT: "0", SystemRoot: process.env.SystemRoot },
    windowsHide: true, encoding: "utf8", timeout: 15000,
  });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("请配置有效端口");
  expect(readFileSync("international/Dockerfile", "utf8")).toContain('CMD ["node","start.mjs"]');
  expect(productScope([file]).targets).toEqual(productScope(["international/start.mjs"]).targets);
}, 20000);

it("服务端入口与原接口保持一致的联验范围", () => {
  for (const [path, previous] of [
    ["services/backend-cn/index.mjs", "backend/entrypoint.sh"],
    ["services/ai/index.ts", "src/app/api/agent/chat/route.ts"],
    ["services/notification/index.ts", "src/app/api/push/deliver/route.ts"],
  ]) {
    expect(productScope([path]).unknown).toEqual([]);
    expect(productScope([path]).targets).toEqual(productScope([previous]).targets);
  }
});
