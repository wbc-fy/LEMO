import { dateLabel } from "./kitPrices";

export type Observation = { hour: number; cents: number; count: number; comparable: boolean };
export const periods = ["日线", "周线", "月线", "年线"] as const;
type Period = typeof periods[number];

function bucket(hour: number, period: Period) {
  const date = new Date((hour + 8) * 3600000);
  const year = date.getUTCFullYear();
  switch (period) {
    case "日线": return (hour + 8) / 24;
    case "周线": return Math.floor(((hour + 8) / 24 + 3) / 7);
    case "月线": return year * 12 + date.getUTCMonth();
    case "年线": return year;
  }
}

export function bars(rows: Observation[], period: Period, today: number, range: number) {
  const end = bucket(today, period);
  const start = range ? today - (range - 1) * 24 : 0;
  const result: { index:number; first:number; last:number; open:number; high:number; low:number;
    close:number; days:number; count:number; change:number | null }[] = [];
  let previous: Observation | undefined;
  let base: number | undefined;
  for (const row of rows) {
    if (!row.cents || row.hour > today) continue;
    const index = bucket(row.hour, period);
    let bar = result.at(-1);
    const continuous = previous && row.hour === previous.hour + 24 && row.comparable;
    if (!bar || index !== bar.index) {
      base = continuous ? previous?.cents : undefined;
      bar = {index, first:row.hour, last:row.hour, open:row.cents, high:row.cents, low:row.cents,
        close:row.cents, days:0, count:row.count, change:null};
      result.push(bar);
    }
    if (!continuous) base = undefined;
    bar.high = Math.max(bar.high, row.cents);
    bar.low = Math.min(bar.low, row.cents);
    bar.close = row.cents;
    bar.count = row.count;
    bar.last = row.hour;
    bar.days++;
    bar.change = base ? (bar.close - base) * 100 / base : null;
    previous = row;
  }
  const points = result.filter(b => b.last >= start);
  return {points, end, begin: range ? bucket(start, period) : points[0]?.index ?? end};
}

export function barLabel(bar: ReturnType<typeof bars>["points"][number]) {
  return dateLabel(bar.first) + (bar.last === bar.first ? "" : " 至 " + dateLabel(bar.last));
}
