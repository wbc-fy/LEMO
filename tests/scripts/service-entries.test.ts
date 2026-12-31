// @vitest-environment node
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { expect, it } from "vitest";
import { isolatedPaths, pocketBaseRuntime, resolvePocketBaseBinary } from "../../services/backend-cn/index.mjs";
import { createCommunityServer } from "../../services/backend-global/index.mjs";
import { createCommunityServer as original } from "../../international/archive/server.mjs";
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
  expect(productScope([file]).targets).toEqual(productScope(["international/archive/start.mjs"]).targets);
}, 20000);

it("未指定归档模式时拒绝旧入口，显式选择后保留原持久化检查", () => {
  for (const mode of ["","legacy","cn","international"]) {
    const result = spawnSync(process.execPath, [resolve("services/backend-global/index.mjs")], {
      cwd:tmpdir(), env:{NODE_ENV:"test",LEMO_EDITION:mode,SystemRoot:process.env.SystemRoot},
      windowsHide:true, encoding:"utf8", timeout:15000,
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(mode === "international" ? "请指定社区数据库" : "旧社区仅供归档联验");
  }
},20000);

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

it("显式配对时旧社区启动器必须在打开数据库和监听之前拒绝", () => {
  for (const name of ["LEMO_SHARED_ACCOUNT", "NEXT_PUBLIC_LEMO_SHARED_ACCOUNT"]) {
    const result = spawnSync(process.execPath, [resolve("services/backend-global/index.mjs")], {
      cwd: tmpdir(), env: { NODE_ENV: "test", [name]: "1", PORT: "0", SystemRoot: process.env.SystemRoot },
      windowsHide: true, encoding: "utf8", timeout: 15000,
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("禁止启动旧社区");
  }
  const path = "services/backend-global/compose.yml";
  const compose = readFileSync(path, "utf8");
  expect(compose).toContain("context: ../../backend");
  expect(compose).toContain("service: worker");
  expect(compose).toContain("GLOBAL_TURNSTILE_SITEKEY:-${NEXT_PUBLIC_TURNSTILE_SITEKEY:?");
  expect(compose).toContain("GLOBAL_TURNSTILE_SECRET:-${TURNSTILE_SECRET:?");
  expect(compose).not.toMatch(/SMTP_|GLOBAL_OSS_MODS_|CDN_MODS_AUTH_KEY/);
  for (const name of ["R2_ENDPOINT", "R2_MODS_BUCKET", "R2_MODS_AK", "R2_MODS_SK"])
    expect(compose).toContain(name + ": ${" + name + ":?");
  expect(compose).toContain("<<: [*core, *models]");
  expect(compose).toContain("<<: *models");
  expect(compose).toContain('NEXT_PUBLIC_LEMO_SHARED_ACCOUNT: "1"');
  expect(compose).not.toMatch(/international\/Dockerfile|\/run\/lemo-automation|OSS_BACKUP|pb_data:\/pb\/pb_data/);
  expect(productScope([path]).targets).toEqual(productScope(["docker-compose.yml"]).targets);
  expect(productScope([path]).unknown).toEqual([]);
  expect(readFileSync("international/compose.yml","utf8")).toContain("LEMO_SHARED_ACCOUNT: ${LEMO_SHARED_ACCOUNT:-0}");
}, 20000);
