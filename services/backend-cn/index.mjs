import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const backend = fileURLToPath(new URL("../../backend/", import.meta.url));

export function resolvePocketBaseBinary(override = process.env.PB_BINARY) {
  return override ? resolve(override) : join(backend, process.platform === "win32" ? "pocketbase.exe" : "pocketbase");
}

export function pocketBaseRuntime(binary = resolvePocketBaseBinary(), { cwd, env } = {}) {
  const version = readFileSync(join(backend, "Dockerfile"), "utf8").match(/^ARG PB_VERSION=(\S+)/m)?.[1];
  if (!version) throw Error("backend/Dockerfile 缺少 PB_VERSION");
  if (!existsSync(binary)) throw Error("缺少 PocketBase " + version + " 可执行文件");
  const result = spawnSync(binary, ["--version"], {
    cwd, env, windowsHide: true, shell: false, encoding: "utf8", timeout: 30_000,
  });
  if (result.error) throw result.error;
  if (result.status !== 0 || result.stdout.trim().split(" ").at(-1) !== version) {
    throw Error("PocketBase 版本与 backend/Dockerfile 不一致，应为 " + version);
  }
  return { binary, version };
}

// 接口与浏览器测试各自创建临时目录，不继承开发库。实例启动仍经过原有的测试身份检查。
export function isolatedPaths(root) {
  return [
    "--dir", join(root, "pb_data"),
    "--migrationsDir", join(backend, "pb_migrations"),
    "--hooksDir", join(backend, "pb_hooks"),
    "--hooksWatch=false",
  ];
}

// 开发命令仍只启动仓库自带的程序，避免测试用 PB_BINARY 改变开发数据目录。
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  if (!["serve", "migrate"].includes(args[0])) throw Error("请使用 npm run pb:serve 或 npm run pb:migrate");
  const { binary } = pocketBaseRuntime(resolvePocketBaseBinary(""));
  const child = spawn(binary, args, { windowsHide: true, shell: false, stdio: "inherit" });
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => child.kill(signal));
  child.once("exit", code => { process.exitCode = code ?? 1; });
}
