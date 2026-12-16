export const markets = { all:"综合", pinduoduo:"拼多多", taobao:"淘宝", jd:"京东" };
export type Market = keyof typeof markets;
export type Quote = Record<Exclude<Market,"all">,number> & {kit:string; hour:number};
export const currentHour = () => Math.floor(Date.now()/3600000);
export const dayOf = (hour:number) => Math.floor((hour+8)/24);

export function tick(row:Quote, market:Market) {
  const best = (["pinduoduo","taobao","jd"] as const)
    .filter(m => (market === "all" || market === m) && row[m] > 0)
    .sort((a,b) => row[a]-row[b])[0];
  return best && {hour:row.hour, price:row[best], source:markets[best]};
}

export function change(price:number, close?:number) {
  if (!close) return null;
  const delta = price-close;
  const sign = delta > 0 ? "+" : "";
  return { trend:Math.sign(delta), amount:sign+(delta/100).toFixed(2), percent:sign+(delta*100/close).toFixed(2)+"%" };
}

// 按小时取各平台最低价；日线以当天最后一个有效样本收盘，缺日不补价。
export function series(rows:Quote[], market:Market, days:number, now:number) {
  const today = dayOf(now);
  const start = days === 1 ? today*24-8 : today-days+1;
  const end = days === 1 ? now : today;
  const points = new Map<number,ReturnType<typeof tick>>();
  const closes = new Map<number,number>();
  for (const row of [...rows].sort((a,b)=>a.hour-b.hour)) {
    const point = tick(row,market);
    if (!point || row.hour > now) continue;
    const day = dayOf(row.hour);
    closes.set(day,point.price);
    points.set(days === 1 ? row.hour : day, point);
  }
  return Array.from({length:end-start+1},(_,i)=>{
    const p = points.get(start+i);
    if (!p) return null;
    const close = closes.get(dayOf(p.hour)-1);
    return {...p,close,move:change(p.price,close),i};
  });
}
