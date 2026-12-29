import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { webTargets } from "./web.mjs";

const target = webTargets.get(process.argv[2]);
if (!target) throw new Error("未知网页构建目标");
const current = process.env.NEXT_PUBLIC_LEMO_EDITION;
if (current && current !== target.edition) throw new Error("网页构建目标与已有的版本参数冲突");

// 两端都用根目录已锁定的 Next 和同一套页面，不读取或生成部署配置。
const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
const result = spawnSync(process.execPath, [next, "build"], {
  env: { ...process.env, NEXT_PUBLIC_LEMO_EDITION: target.edition },
  stdio: "inherit",
  windowsHide: true,
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
