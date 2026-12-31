// @vitest-environment node
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { expect, it } from "vitest";
import { isolatedPaths, pocketBaseRuntime, resolvePocketBaseBinary } from "../../services/backend-cn/index.mjs";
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

it("国际站只允许原站双库编排，不再提供第二套启动命令", () => {
  expect(scripts["community:serve"]).toBeUndefined();
  const path = "services/backend-global/compose.yml";
  const compose = readFileSync(path, "utf8");
  expect(compose).toContain("context: ../../backend");
  expect(compose).toContain("service: worker");
  expect(compose).toContain("LEMO_COPYRIGHT_MAIL_ENABLED: ${GLOBAL_COPYRIGHT_MAIL_ENABLED:-0}");
  expect(compose).toContain("TRUSTED_PROXY_HEADERS: ${GLOBAL_TRUSTED_PROXY_HEADERS:-}");
  expect(compose).toContain("LEMO_IP_REGION_DIR: ${GLOBAL_IP_REGION_PATH:+/run/lemo-ip-regions}");
  expect(compose).toContain("${GLOBAL_IP_REGION_PATH:-./ip-regions}:/run/lemo-ip-regions:ro");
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
}, 20000);
