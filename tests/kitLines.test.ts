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

it("按实际厂商分配产品线，支持玩家惯用名",()=>{
  const query={brand:"",keyword:"肥姑妈",grade:"",scale:"",line:"figma"};
  const kits=["Max Factory","Good Smile","FREEing","Tomytec"].map((brand,id)=>({id:String(id),brand,name:"figma Link"}));
  expect(brandResults(kits,query,1).total).toBe(4);
  expect(brandResults(kits,{...query,brand:"FREEing"},1).total).toBe(1);
  expect(brandResults([{brand:"冰感工作室",name:"虫系列 螳螂",id:"z"}],{...query,keyword:"兵感 蟲系列",line:"虫系列"},1).total).toBe(1);
  for(const [brand,name,line] of [
    ["和模线","玖莲","梅德塔残响"],["和模线","NZS-05-3 雷神","诸神之熵"],
    ["万代","MG 1/100 MS-06J Zaku II","高达"],["万代","MG 1/35 Patlabor","机动警察"],
    ["万代","RG 福音战士 三号机","福音战士"],["寿屋","FRAME ARMS GIRL","机甲少女"],
    ["暗源 JOYTOY","荷鲁斯之乱 禁军","荷鲁斯之乱"],["将魂姬","七宗罪 暴食","七宗罪"]
  ]) expect(kitLines({brand,name})).toContain(line);
});

it("区分同角色不同产品线，保留寿屋成品分类",()=>{
  expect(kitLines({brand:"摩动核",name:"SP-XH02 闻仲"})).toEqual(["星烁级"]);
  expect(kitLines({brand:"摩动核",name:"BV-XH02 闻仲"})).toEqual(["迅勇级"]);
  expect(kitLines({brand:"和模线",name:"守护降临 十二神将 禁卫猛牛"})).toEqual(["十二神将"]);
  expect(kitLines({brand:"寿屋",name:"GHOST MECH COFFINS COMMANDER"})).toEqual(["死亡搁浅"]);
  expect(kitLines({brand:"寿屋",name:"PUNI☆MOFU TU",sourceUrl:"https://kotobukiya-us.com/products/190526071698"})).toEqual(["女神装置","比例手办"]);
});

it("国产机甲按厂商识别中日英系列名，同名不跨厂商",()=>{
  expect(kitLines({brand:"伊达斯科技",name:"EDDAS Technology Nomes"})).toEqual(["诺姆"]);
  expect(kitLines({brand:"壹理创玩",name:"Fruity Robo Turbo Grape"})).toEqual(["果宝特攻"]);
  expect(kitLines({brand:"NUMBER 57",name:"マンハンター 神荼"})).toEqual(["狩人小队"]);
  expect(kitLines({brand:"万象聚变",name:"TMS 流星"})).toEqual(["TMS"]);
  expect(kitLines({brand:"和模线",name:"流星"})).toEqual(["其他系列"]);
});

it("按厂商区分龙纹镖局、铁啸和同名联名款，识别高达机体编号",()=>{
  expect(kitLines({brand:"小T",name:"DP-H02 岚羿"})).toEqual(["龙纹镖局"]);
  expect(kitLines({brand:"小T",name:"C.A.T-04 阵"})).toEqual(["铁啸"]);
  expect(kitLines({brand:"ZZA Model",name:"GZSS-OX01 Regus"})).toEqual(["GZSS"]);
  expect(kitLines({brand:"铭匠传",name:"雪鬼 清盛"})).toEqual(["清盛"]);
  expect(kitLines({brand:"Sunday Hobby",name:"逍遥子 两仪"})).toEqual(["逍遥子"]);
  expect(kitLines({brand:"万代",name:"HGUC TX-ff104 Alyzeus"})).toEqual(["高达"]);
  expect(kitLines({brand:"小T",name:"逍遥子"})).toEqual(["其他系列"]);
});

it("极狐与真骨彫分开归档，并可按作品查找",()=>{
  const bandai=(name:string)=>kitLines({brand:"万代",name});
  expect(bandai("S.H. Figuarts Kamen Rider Geats IX")).toEqual(["S.H.Figuarts","假面骑士"]);
  expect(bandai("SHF 真骨雕 假面骑士龙骑")).toEqual(["S.H.Figuarts","真骨彫製法","假面骑士"]);
  expect(bandai("S.H.Figuarts 真骨彫製法 迪迦")).toEqual(["S.H.Figuarts","真骨彫製法"]);
  expect(kitLines({brand:"核金重构",name:"紫微星·白"})).toEqual(["紫微星"]);
  expect(kitLines({brand:"御模道",name:"A.T.K.GIRL 妲己"})).toEqual(["A.T.K.GIRL"]);
});
