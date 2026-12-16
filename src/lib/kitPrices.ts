export const markets = { pinduoduo: "拼多多", taobao: "淘宝", jd: "京东" };
export const platforms = Object.keys(markets) as (keyof typeof markets)[];
export type Quote = Record<keyof typeof markets, number> & { kit: string; hour: number };
export const currentHour = () => Math.floor(Date.now() / 3600000);
export const dayStart = (hour: number) => Math.floor((hour + 8) / 24) * 24 - 8;
export const dateLabel = (hour: number) => new Date((hour + 8) * 3600000).toISOString().slice(0, 10);

// 兼容已有的小时记录，按北京时间逐日、逐版本、逐平台取最低有效分值。
export function dailyPrices(rows: Quote[], now: number) {
  const days = new Map<string, Quote>();
  for (const row of rows) {
    if (row.hour > now) continue;
    const hour = dayStart(row.hour);
    const key = row.kit + "/" + hour;
    const day = days.get(key) ?? { kit: row.kit, hour, jd: 0, taobao: 0, pinduoduo: 0 };
    for (const market of platforms) {
      const value = row[market];
      if (!Number.isSafeInteger(value) || value <= 0) continue;
      day[market] = Math.min(day[market] || value, value);
      days.set(key, day);
    }
  }
  return [...days.values()].sort((a, b) => b.hour - a.hour);
}
