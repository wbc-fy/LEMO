import {expect,it,vi,afterEach} from "vitest";
import {focusQueue,modelFocus} from "../scripts/lib/model-focus.mjs";
import {manufacturer} from "../src/lib/catalogRegistry.mjs";

afterEach(()=>vi.unstubAllEnvs());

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

it("四个名额优先三个国内，厂商轮转，缺少某类时补齐，暂缓项可以恢复",()=>{
  vi.stubEnv("LEMO_MODEL_SCOPE","mecha");
  const group=(brand:string,...names:string[])=>names.map(name=>({brand,name}));
  const rows=[group("万代","高达1","高达2"),group("模寿","机甲1","机娘1"),group("和模线","孤影"),group("Funko","POP!")];
  expect(focusQueue(rows).map(r=>r.name)).toEqual(["机娘1","孤影","机甲1","高达1","高达2"]);
  expect(focusQueue([])).toEqual([]);
  vi.stubEnv("LEMO_MODEL_SCOPE","all");
  expect(focusQueue(rows)).toHaveLength(6);
});
