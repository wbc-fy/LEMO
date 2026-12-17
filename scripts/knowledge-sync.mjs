// 在有开发依赖的采集工作树运行。调用和真实检索相同的公开快照，任务独立失败，不触碰生产记录。
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { resolve, delimiter } from "node:path";
import {
  mkdir,
  stat,
  readFile,
  rename,
  writeFile,
  rmdir,
} from "node:fs/promises";
import { fileURLToPath } from "node:url";
const home = fileURLToPath(new URL("../", import.meta.url));
const dir = resolve(process.env.LEMO_SYNC_DIR || ".model-sync");
const lock = resolve(dir, "knowledge-sync.lock");
const dirs = (process.env.LEMO_KIT_OBJECTS || "")
  .split(delimiter)
  .filter(Boolean)
  .map((d) => resolve(d));
const run = promisify(execFile);
const log = { started: new Date().toISOString(), tasks: {} };
const plan = resolve(dir, "knowledge-plan.json");
if (!process.env.LEMO_PB_SERVER_URL) throw Error("缺少公开数据服务");
await mkdir(dir, { recursive: true });
if (
  await stat(lock).then(
    (s) => Date.now() - s.mtimeMs > 7200000,
    () => false,
  )
)
  await rmdir(lock);
await mkdir(lock);
const env = {
  ...process.env,
  ...(process.env.LEMO_CLIP_WEIGHTS
    ? { LEMO_CLIP_PORT: "0", LEMO_CLIP_BATCH_LIMIT: "2048" }
    : {}),
  LEMO_SYNC_DIR: dir,
  LEMO_KNOWLEDGE_AUDIT: "yes",
};
async function task(name, args, timeout = 600000) {
  try {
    const result = await run(process.execPath, args, {
      cwd: home,
      env,
      timeout,
      maxBuffer: 2000000,
    });
    log.tasks[name] = "成功";
    console.log(name, result.stdout.trim().slice(-900));
  } catch (e) {
    log.tasks[name] = "待重试";
    console.error(name, "待重试", e.stderr?.slice(-280));
    process.exitCode = 1;
  }
}
async function audit(name) {
  await task(
    name,
    [
      "node_modules/vitest/vitest.mjs",
      "run",
      "tests/lib/knowledge-coverage-live.test.ts",
    ],
    150000,
  );
  if (log.tasks[name] !== "成功") throw Error("公开快照核对失败");
  return JSON.parse(await readFile(plan, "utf8"));
}
try {
  const { rows } = await audit("采集前检查");
  console.log("新增或变更", rows.filter((x) => x.changed).length);
  if (!process.argv.includes("--audit-only")) {
    const jobs = [
      task("品牌原页", [
        "--experimental-strip-types",
        "scripts/brand-pages.mjs",
      ]),
      task("玩家体验与俗称", [
        "--experimental-strip-types",
        "scripts/player-reviews.mjs",
      ]),
    ];
    if (rows.some((r) => r.brand === "寿屋"))
      jobs.push(
        task("厂商规格", [
          "--experimental-strip-types",
          "scripts/kit-detail.mjs",
        ]),
      );
    if (dirs.length) {
      jobs.push(
        (async () => {
          await task("多图配色", [
            "--experimental-strip-types",
            "scripts/kit-palette.mjs",
            ...dirs,
          ]);
          if (log.tasks.多图配色 !== "成功") {
            log.tasks.图文向量 = "待重试";
            return;
          }
          if (process.env.LEMO_CLIP_WEIGHTS) {
            try {
              await run(
                process.env.LEMO_CLIP_PYTHON || "python",
                [
                  "scripts/kit-clip.py",
                  process.env.LEMO_CLIP_WEIGHTS,
                  "--batch",
                  ...dirs,
                ],
                { cwd: home, env, timeout: 1200000 },
              );
              log.tasks.图文向量 = "成功";
            } catch {
              log.tasks.图文向量 = "待重试";
              process.exitCode = 1;
            }
          } else log.tasks.图文向量 = "待配置本地权重";
        })(),
      );
      if (
        process.env.LEMO_FLASH_FULL === "approved" &&
        process.env.LEMO_FLASH_LIMIT_MICRO_USD
      ) {
        jobs.push(
          task(
            "视觉语义",
            ["--experimental-strip-types", "scripts/kit-flash.mjs"],
            1200000,
          ),
        );
      } else if (
        rows.some(
          (r) =>
            r.tasks.includes("补充视觉语义") ||
            r.tasks.includes("补充图文向量"),
        )
      ) {
        const port = Number(process.env.LEMO_VISION_PORT || 11434);
        const available =
          Number.isInteger(port) &&
          port > 0 &&
          port <= 65535 &&
          (await fetch("http://127.0.0.1:" + port + "/api/tags", {
            signal: AbortSignal.timeout(2500),
            redirect: "error",
          })
            .then((r) => r.json())
            .then((r) =>
              r.models.some((m) => m.name === "qwen3-vl:2b-instruct"),
            )
            .catch(() => false));
        if (available)
          jobs.push(
            task(
              "视觉语义",
              ["scripts/kit-visual-index.mjs", ...dirs],
              1200000,
            ),
          );
        else log.tasks.视觉语义 = "待加载本机视觉模型";
      }
    } else {
      log.tasks.图库 = "待配置已审核图片目录";
      if (process.env.LEMO_CLIP_WEIGHTS) {
        await mkdir(resolve(dir, "public-covers"), { recursive: true });
        try {
          await run(
            process.env.LEMO_CLIP_PYTHON || "python",
            [
              "scripts/kit-clip.py",
              process.env.LEMO_CLIP_WEIGHTS,
              "--vocabulary",
            ],
            { cwd: home, env, timeout: 300000 },
          );
          log.tasks.概念向量 = "成功";
        } catch {
          log.tasks.概念向量 = "待重试";
          process.exitCode = 1;
        }
      }
    }
    await Promise.all(jobs);
    await audit("采集后检查");
  }
} finally {
  try {
    const report = resolve(dir, "knowledge-run.json");
    await writeFile(
      report + ".tmp",
      JSON.stringify({ ...log, finished: new Date().toISOString() }),
      { mode: 0o600 },
    );
    await rename(report + ".tmp", report);
    console.log(log.tasks);
  } finally {
    await rmdir(lock);
  }
}
