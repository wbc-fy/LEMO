import { expect, it } from "vitest";
import { initialReleases, releaseKey, releaseLink, releaseList, formatPlan, planChange } from "@/lib/kitReleases";
import { validBarcode } from "@/lib/kitProduct";
import { watchUpdates, acknowledge, parseWatch, wishFor } from "@/lib/kitWatch";
import { parseCalendar, reconcile } from "../../scripts/lib/kit-releases.mjs";

const item=initialReleases.find(row=>row.jan==="4580886848690")!;
const id=releaseKey(item);
const day="2027-01-01";
const fixture=(date:string, name:string)=>`<title>BANDAI SPIRITS</title><h2>2027年01月発売の商品</h2>
<h3 class="m_titleB__title">2027年01月${date}</h3><div class="m_panel__listItem">
<a href="/products/search/detail.php?prd_id=4580886848690000&amp;grp_id=5325"></a>
<div class="m_cardA__title">${name}</div>`;
const watch=parseWatch(JSON.stringify({
  wishes:[{id,release:id,name:item.name,plan:item.date,since:"2026-12-28",remind:true}],read:[],brands:[],
}));

it("外部日历只认正确月份和万代拼装条目，月份不补日，排除配件和异常条码",()=>{
  expect(initialReleases.every(row=>validBarcode(row.jan))).toBe(true);
  expect(new Set(initialReleases.map(releaseKey)).size).toBe(initialReleases.length);
  expect(releaseLink(item)).toContain("prd_id=4580886848690000");
  const parse=(html:string)=>parseCalendar(html,"2027-01",day);
  expect(parse(fixture("予定","30MS 実機"))[0]).toMatchObject({group:"机娘",date:"2027-01"});
  expect(parse(fixture("09日","HG 実機"))[0]).toMatchObject({group:"机甲",date:"2027-01-09"});
  expect(parse(fixture("予定","30MS オプションボディパーツ"))).toEqual([]);
  expect(parse(fixture("予定","HG テスト").replace("458088","358088"))).toEqual([]);
  expect(()=>parseCalendar(fixture("予定","HG テスト"),"2027-02",day)).toThrow();
  expect(()=>releaseList.parse([{...item,date:"2027-02-30"}])).toThrow();
  expect(formatPlan("2027-02")).toBe("2027年2月");
});

it("档期变化保留前值，冲突时不覆盖，跨版本或跨厂商不能自动绑定",()=>{
  const newer={...item,date:"2027-03",checked:day};
  const kit={jan:item.jan,id:"gallerykit00001",brand:item.brand};
  const get=(list:typeof item[])=>list.find(row=>row.jan===item.jan);
  const moved=get(reconcile([item],[newer],[kit]));
  expect(moved).toMatchObject({date:newer.date,previous:item.date,kitId:kit.id});
  expect(get(reconcile([item],[newer,{...newer,date:"2027-02"}],[]))?.date).toBe(item.date);
  expect(get(reconcile([item],[newer],[kit,{...kit,id:"gallerykit00002"}]))?.kitId).toBeUndefined();
  expect(get(reconcile([item],[newer],[{...kit,brand:"寿屋"}]))?.kitId).toBeUndefined();
  expect(get(reconcile([newer],[],[]))?.date).toBe(newer.date);
});

it("未入库先想要，正式收录后沿用同一条，延期、定日、七天、当天提醒独立且可读",()=>{
  const delayed={...item,date:"2027-02",kitId:"gallerykit00001"};
  const kit={id:delayed.kitId,name:"模型"};
  expect(wishFor(watch,kit.id,id)?.id).toBe(id);
  const before=watchUpdates(watch,[kit],day,[delayed]);
  expect(before.index.get(id)).toEqual(kit);
  expect(before.changes[0].label).toContain("推迟");
  expect(before.alerts).toEqual([]);
  const read=acknowledge(watch,before);
  expect(watchUpdates(read,[],day,[delayed]).changes).toEqual([]);
  const date={...delayed,date:"2027-02-08"};
  const scheduled=watchUpdates(read,[],"2027-02-01",[date]);
  expect(scheduled.changes[0].label).toContain("日期已确定");
  expect(scheduled.alerts[0].days).toBe(7);
  const next=acknowledge(read,scheduled);
  expect(watchUpdates(next,[],"2027-02-02",[date]).alerts).toEqual([]);
  expect(watchUpdates(next,[],date.date,[date]).alerts[0].days).toBe(0);
  expect(planChange(date.date,"2027-01")).toBe("档期提前");
  const muted={...watch,wishes:[{...watch.wishes[0],remind:false}]};
  expect(watchUpdates(muted,[],"2027-02-01",[date])).toMatchObject({changes:[],alerts:[]});
});
