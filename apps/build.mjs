import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { webBuildEdition } from "./web.mjs";

const edition = webBuildEdition(process.argv[2], process.env);

// 两端都用根目录已锁定的 Next 和同一套页面，不读取或生成部署配置。
const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
const result = spawnSync(process.execPath, [next, "build"], {
  env: { ...process.env, NEXT_PUBLIC_LEMO_EDITION: edition },
  stdio: "inherit",
  windowsHide: true,
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
