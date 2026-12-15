import { expect,it } from "vitest";
import { kitLines, lineCounts } from "../src/lib/kitLines";
import { brandResults } from "../src/lib/api/modparts/kitSearch";
import { candyCatalog } from "../scripts/lib/official-catalogs.mjs";

it("寿屋按官网系列识别角色名，世界树也计入女神装置",()=>{
  const medic={brand:"寿屋",name:"DESIRE MAIDEN MEDIC NIGHT SHIFT",sourceUrl:"https://kotobukiya-us.com/products/190526077775"};
  const skoll={brand:"寿屋",name:"YGGDRASIS SKOLL SHARPSHOOTER"};
  expect(kitLines(medic)).toEqual(["女神装置"]);
  expect(kitLines({...medic,brand:"万代"})).toEqual(["其他系列"]);
  expect(lineCounts([medic,skoll])).toEqual([["女神装置",2],["世界树",1]]);
});

it("分类在分页之前执行，切换品牌不会串进同名系列",()=>{
  const rows=Array.from({length:70},(_,i)=>({id:String(i),brand:"和模线",name:i<32?"永劫无间":"超限零点 "+i}));
  const query={brand:"和模线",keyword:"",grade:"",scale:"",line:"超限零点"};
  const result=brandResults([...rows,{id:"x",name:"超限零点",brand:"寿屋"}],query,2);
  expect(result.total).toBe(38);
  expect(result.items).toHaveLength(8);
  expect(brandResults(rows,{...query,keyword:"67"},1).items[0].name).toBe("超限零点 67");
});

it("万代高达食玩独立于高达拼装，拒绝套装和外站图床",()=>{
  const html='<title>FW GUNDAM CONVERGE｜バンダイ キャンディ公式サイト</title><a href="https://www.bandai.co.jp/candy/products/2026/123.html" class="hoverAction"><span class="thumbImage thumbImageSquare"><img src="https://www.bandai.co.jp/candy/published/bnc_files/product/abc/123-product-main.jpg" alt="FW GUNDAM CONVERGE CORE ガンダム" /></span>';
  expect(kitLines(candyCatalog(html)[0].kit)).toEqual(["食玩"]);
  expect(kitLines({brand:"万代",name:"HG 1/144 ガルスJ",productNo:"2783936"})).toEqual(["高达"]);
  expect(kitLines({brand:"万代",name:"HG 1/144 未确认"})).toEqual(["其他系列"]);
  expect(()=>candyCatalog(html.replace("ガンダム","ガンダムセット"))).toThrow();
  expect(()=>candyCatalog(html.replace("https://www.bandai.co.jp/candy/published","https://example.com/candy/published"))).toThrow();
});
