import { setTimeout as sleep } from "node:timers/promises";
import { monitored, trial } from "./lib/pdd-targets.mjs";
import { pdd } from "./lib/pdd-prices.mjs";
import { runHour } from "./lib/market-feed.mjs";

const args = process.argv.slice(2);
const watch = args.includes("--watch");
const live = args.includes("--publish");
const dir = ".model-sync/prices";

async function main() {
  const benchmark = args.includes("--benchmark");
  const targets = benchmark ? trial : monitored;
  if ((benchmark && args.length!==1) || args.some(a=>!["--watch","--publish","--authorize","--benchmark"].includes(a)) ||
      (args.includes("--authorize") && args.length!==1)) throw Error("参数错误");
  const providers = {pinduoduo:pdd(process.env)};
  if (args.includes("--authorize")) {
    const client = providers.pinduoduo;
    console.log(await client.ready() ? "已备案" : await client.authorize());
    return;
  }
  do {
    try {
      const rows = await runHour(benchmark ? dir+"/benchmark" : dir,providers,targets,{watch,live});
      if (rows) {
        const count = rows.filter(r=>live ? r.confirmed : r.cents).length;
        console.log(live?"已核实报价":"试采候选",count);
        for (const reason of new Set(rows.map(r=>r.reason).filter(Boolean))) console.log(reason);
        if (rows.some(row=>row.restricted)) {
          process.exitCode=2;
          return;
        }
        if (!watch && !count) process.exitCode=2;
      }
    } catch (e) {
      if (!watch) throw e;
      console.error("采集失败，下个整点重试，请检查清单和快照目录");
    }
    if (watch) await sleep(3600000-Date.now()%3600000);
  } while (watch);
}

main().catch(e=>{
  console.error(/^(请配置|缺少核实|参数错误|待授权备案|备案状态未知|拼多多|未获得有效)/.test(e.message)
    ? e.message : "采集失败，请检查清单和快照目录");
  process.exitCode=1;
});
