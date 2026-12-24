import { writeFile, rename } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

// 单进程、滚动一天，按分钟去重。只保留模型意图，不记录用户、请求或单次搜索。
export function demandCounter() {
  const counts = new Map<string, { minutes: number[] }>();
  let swept = -1;
  return (word: string, miss: boolean, now = Date.now()) => {
    const minute = Math.floor(now / 60000);
    const key = word.normalize("NFKC").toUpperCase().replace(/ +/g, "");
    if (minute !== swept) {
      swept = minute;
      for (const [term, row] of counts) {
        row.minutes = row.minutes.filter(m => m > minute - 1440);
        if (!row.minutes.length) counts.delete(term);
      }
    }
    if (!miss) {
      if (!counts.delete(key)) return;
    } else {
      if (!/^[A-Z0-9\p{Script=Han}νΝ.-]{3,36}$/u.test(key) ||
          /\d{8}|电话|微信|联系|地址|密码|账号|邮箱|QQ|VX|HTTP/.test(key) ||
          !/^(万代|BANDAI|MG|HG|PG|RG|FM|寿屋|兽无侠|摩动核)|高达|扎古|机娘|元祖|沙扎比|海牛|^[A-Z]{1,5}-\d/.test(key)) return;
      const row = counts.get(key) ?? { minutes: [] };
      if (row.minutes.at(-1) === minute || (!counts.has(key) && counts.size >= 2000)) return;
      row.minutes.push(minute);
      counts.set(key, row);
      if (row.minutes.length < 3) return;
    }
    return [...counts].filter(([,r]) => r.minutes.length >= 3)
      .map(([term,r]) => ({ term, hits: r.minutes.length, last: r.minutes.at(-1)! * 60000 }))
      .sort((a,b) => b.hits - a.hits).slice(0, 100);
  };
}

const count = demandCounter();
let pending = Promise.resolve();
export function recordKitDemand(keyword: string, miss: boolean) {
  if (process.env.NODE_ENV !== "production") return;
  const rows = count(keyword, miss);
  if (!rows) return;
  const file = join(tmpdir(), "lemo-kit-demand.json");
  pending = pending.then(async () => {
    await writeFile(file + ".new", JSON.stringify(rows), { mode: 0o600 });
    await rename(file + ".new", file);
  }).catch(() => {});
}
