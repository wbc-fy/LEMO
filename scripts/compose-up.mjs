import { spawnSync } from "node:child_process";

// 绑定挂载的业务配置变化不会使 Compose 自动重建容器。与发布脚本保持同一预检顺序。
function compose(args, capture = false) {
  const result = spawnSync("docker", ["compose", ...args], {
    stdio: capture ? ["inherit", "pipe", "inherit"] : "inherit",
    encoding: "utf8",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
  return result.stdout;
}

if (compose(["config", "--services"], true).split(/\r?\n/).includes("knowledge")) {
  compose(["build", "knowledge"]);
  compose(["run", "--rm", "--no-deps", "-T", "knowledge", "python", "-m", "knowledge.sync", "--prepare"]);
  compose(["up", "-d", "--no-deps", "--force-recreate", "--wait", "--wait-timeout", "180", "knowledge"]);
}
compose(["up", "--build", "-d", ...process.argv.slice(2)]);
