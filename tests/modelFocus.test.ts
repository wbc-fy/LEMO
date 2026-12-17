import {expect,it,vi,afterEach} from "vitest";
import {focusQueue,hotTopic,modelFocus} from "../scripts/lib/model-focus.mjs";
import {shortlist} from "../scripts/lib/catalog-prepare.mjs";
import {manufacturer} from "../src/lib/catalogRegistry.mjs";

afterEach(()=>vi.unstubAllEnvs());

it("冰感英文厂商前缀不会误伤商品，标题本身的过滤保持生效",()=>{
  const brand=manufacturer("sexyice2019");
  expect(brand).toBe("冰感工作室");
  const row={brand,name:"SexyIce2019 Vermin: Smasher",page:"https://toydojo.com/products/vermin",photos:[[],[]],info:{}};
  expect(shortlist([row,{...row,name:"SexyIce2019 Sexy Maid"}],new Set())).toEqual([[row]]);
});

it("国内厂商英文目录与日文目录合并，同一品牌的非机甲产品不靠厂商名放行",()=>{
  for(const [vendor,brand] of [
    ["HEMOXIAN","和模线"],["MS General","将魂姬"],["Motor Nuclear","摩动核"],["IN ERA","无限新星"],
    ["Mechanicore","机甲之城"],["核誠治造（Earnestcore Craft）","核诚治造"],["鉄創模型","铁创模型"],
    ["Mecha Core Industry 機核工業","机核工业"],
  ]) expect(manufacturer(vendor)).toBe(brand);
  for(const [brand,name] of [
    ["暗源 JOYTOY","Warhammer 40K Space Marine Sergeant"],["模寿","MCT-E02 Quick Charger"],
    ["Funko","POP! Voltron Red Lion"],["Youtooz","机器人"],["寿屋","Frame Arms Girl Option Parts"],
    ["和模线","普通角色手办"],["Good Smile","Nendoroid Gundam"],["暗源 JOYTOY","Mecha Type Pilot Set"],
  ])expect(modelFocus({brand,name})).toBeNull();
});

it("拼装与成品都按产品线识别，机娘优先于包含在名称里的机甲词",()=>{
  for(const [brand,name] of [
    ["寿屋","Frame Arms Girl 轰雷"],["寿屋","メガミデバイス"],["万代","30MS 莉谢塔"],
    ["御模道","A.T.K. GIRL"],["将魂姬","RS-05 辰龙"],["核金重构","雷霆特遣队"],["Nuke Matrix","Cyber Forest"],
  ])expect(modelFocus({brand,name})?.category).toBe("机娘");
  for(const [brand,name] of [
    ["和模线","超限零点 孤影"],["摩动核","MNQ-XH06"],["暗源 JOYTOY","XV8 Crisis Battlesuit"],
    ["万代","RG ガンダム"],["酋长大陆","锋狼"],["核金重构","核心晶者"],["模寿","先祖效应"],
  ])expect(modelFocus({brand,name})?.category).toBe("机甲");
});

it("大厂与国内交替，厂商轮转，缺少某类时补齐，暂缓项可以恢复",()=>{
  vi.stubEnv("LEMO_MODEL_SCOPE","mecha");
  const group=(brand:string,...names:string[])=>names.map(name=>({brand,name}));
  const rows=[group("万代","高达1","高达2"),group("模寿","机甲1","机娘1"),group("和模线","孤影"),group("Funko","POP!")];
  expect(focusQueue(rows,"2027-03-18").map(r=>r.name)).toEqual(["高达1","机娘1","高达2","孤影","机甲1"]);
  expect(focusQueue(rows,"2026-12-17")[0].name).toBe("孤影");
  expect(focusQueue([])).toEqual([]);
  vi.stubEnv("LEMO_MODEL_SCOPE","all");
  expect(focusQueue(rows)).toHaveLength(6);
});

it("玖莲、冰感和大厂可动人偶不再依赖机甲字样",()=>{
  for(const name of ["玖莲","玖蓮","Hemoxian 1/10 Reverberation Of Medta Jiangshi Jiulian Model Kit"])
    expect(modelFocus({brand:"和模线",name})?.category).toBe("机娘");
  for(const name of ["蟲系列 螳螂","VERMIN B006","可動人偶 新系列"])
    expect(modelFocus({brand:"冰感工作室",name})?.category).toBe("可动人偶");
  for(const brand of ["Max Factory","Good Smile","FREEing","Tomytec"])
    expect(modelFocus({brand,name:"figma Link"})?.category).toBe("可动人偶");
  expect(modelFocus({brand:"Max Factory",name:"figma Option Parts"})).toBeNull();
  expect(modelFocus({brand:"寿屋",name:"YGGDRASIS SKOLL"})?.category).toBe("机娘");
  expect(modelFocus({brand:"万代",name:"S.H.Figuarts 孙悟空"})).not.toBeNull();
});

it("热门型号优先且国内与大厂轮转，保留普通候选，过期后恢复原顺序",()=>{
  const rider={brand:"万代",name:"S.H. Figuarts Kamen Rider Geats IX"};
  const girl={brand:"核金重构",name:"紫微星·白"};
  const normal={brand:"万代",name:"RG Gundam"};
  const groups=[[normal,rider],[girl]];
  const today="2026-12-17";
  expect(focusQueue(groups,today)).toEqual([rider,girl,normal]);
  expect(focusQueue(groups,"2027-03-18")).toEqual([normal,girl,rider]);
  expect(hotTopic(rider,today)).toMatchObject({topic:"极狐"});
  expect(hotTopic({...rider,name:"SHF 假面骑士极狐 配件包"},today)).toBeUndefined();
  expect(hotTopic({...rider,name:"DX Kamen Rider Geats Driver"},today)).toBeUndefined();
  expect(hotTopic({brand:"寿屋",name:"机甲少女 极狐"},today)).toBeUndefined();
  expect(hotTopic({brand:"将魂姬",name:"UBP-A04S 黑豹"},today)?.topic).toBe("解限机");
  expect(hotTopic({brand:"万代",name:"真骨雕 假面骑士亚极陀"},today)?.topic).toBe("真骨彫製法");
});
it("只对确认发行归属的紫微星页面校正目录厂商",()=>{
  const page="https://77figure.com/products/animester-polestars-white-model-kit";
  expect(manufacturer("Animester",page)).toBe("核金重构");
  expect(manufacturer("Animester",page+"-other")).toBe("大漫匠");
  expect(manufacturer("Bandai",page)).toBe("万代");
});
