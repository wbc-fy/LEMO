export const markets = { pinduoduo: "拼多多", taobao: "淘宝", jd: "京东" };
export const platforms = Object.keys(markets) as (keyof typeof markets)[];
export type Quote = Record<keyof typeof markets, number> & { kit: string; hour: number };
export const currentHour = () => Math.floor(Date.now() / 3600000);
export const dayStart = (hour: number) => Math.floor((hour + 8) / 24) * 24 - 8;
export const dateLabel = (hour: number) => new Date((hour + 8) * 3600000).toISOString().slice(0, 10);

// 详情卡片按平台独立找最后一次有效记录，保留真实采集日，不生成补线数据。
export function latestPlatformPrices(rows: Quote[], now: number) {
  return platforms.map(market => {
    let latest: Quote | undefined;
    for (const row of rows) {
      if (!Number.isSafeInteger(row.hour) || row.hour > now || row.hour < 0 ||
          !Number.isSafeInteger(row[market]) || row[market] <= 0) continue;
      if (!latest || row.hour > latest.hour ||
          (row.hour === latest.hour && row[market] < latest[market])) latest = row;
    }
    if (!latest) return { market };
    const age = (dayStart(now) - dayStart(latest.hour)) / 24;
    const status = age === 0 ? "今日采集" : age === 1 ? "昨日采集" : age > 7 ? "已过期" : age + "天前采集";
    return { market, cents: latest[market], date: dateLabel(latest.hour), status };
  });
}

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

// 列表和排序都只使用北京时间当天、同一版本的三平台最低有效参考价。
export function dailyLowest(rows: Quote[], now: number) {
  const result: Record<string, { cents: number; market: keyof typeof markets }> = {};
  for (const row of dailyPrices(rows, now)) {
    if (row.hour !== dayStart(now)) continue;
    const market = platforms.filter(m => row[m]).sort((a, b) => row[a] - row[b])[0];
    if (market) result[row.kit] = { cents: row[market], market };
  }
  return result;
}

export type Market = keyof typeof markets | "all";

// 输入为一个版本逐日去重后的报价。仅与相邻自然日比较，缺报不会跨日回填。
export function priceSeries(rows: Quote[], today: number, days: number, market: Market) {
  const prices = new Map<number, { price: number; source: keyof typeof markets }>();
  for (const row of rows) {
    const source = market === "all"
      ? platforms.filter(m => row[m] > 0).sort((a, b) => row[a] - row[b])[0]
      : market;
    if (source && row[source] > 0) prices.set(row.hour, { price: row[source], source });
  }
  return Array.from({ length: days }, (_, i) => {
    const hour = today - (days - 1 - i) * 24;
    const quote = prices.get(hour);
    if (!quote) return null;
    const previous = prices.get(hour - 24)?.price;
    const delta = previous ? quote.price - previous : 0;
    const sign = delta > 0 ? "+" : "";
    return {
      ...quote, hour, previous,
      move: previous ? {
        trend: Math.sign(delta),
        amount: sign + (delta / 100).toFixed(2),
        percent: sign + (delta * 100 / previous).toFixed(2) + "%",
      } : null,
    };
  }).filter(point => point !== null);
}
