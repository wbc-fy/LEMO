// 保留旧 CLI、npm start 和具名导入。导入模块不会启动轮询。
import { pathToFileURL } from "node:url";
import { startWorker } from "../services/model-worker/index.mjs";
export {
  runOnce, mainLoop, sweepOnce, sweepOrphansOnce, backfillPieces, envConfig,
  SWEEP_RETENTION_DAYS, SWEEP_EVERY_MS, RECLAIM_EVERY_MS, ORPHANS_EVERY_MS,
} from "../services/model-worker/index.mjs";

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) startWorker();
