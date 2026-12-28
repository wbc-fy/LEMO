import { it, expect } from "vitest";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { liveReader } from "../src/lib/liveCovers";
import { gtin,compatible,detailCode,identities,line,hold,official } from "../scripts/lib/catalog-rules.mjs";

const page="https://kotobukiya-us.com/products/test";
const row={k:"kot",page,name:"Frame Arms Girl Gourai",brand:"寿屋",productType:"拼装",
  variants:1,info:{scale:"1/10"},pid:7,vid:8,vendor:"Kotobukiya",title:"Gourai",code:"4006381333931"};

it("校验条码、单品、版本和产品线",()=>{
  expect(gtin(row.code)).toBe(row.code);
  expect(gtin("4006381333932")).toBe("");
  expect(gtin("0000000000000")).toBe("");
  expect(gtin("036000291452")).toBe("0036000291452");
  const detail={id:7,title:"Gourai",vendor:row.vendor,handle:"test",variants:[{id:8,barcode:row.code}]};
  expect(detailCode(row,detail)).toBe(row.code);
  expect(()=>detailCode({...row,vid:9},detail)).toThrow();
  expect(line(row)).toBe("机甲少女");
  expect(hold(row)).toBe("");
  expect(hold({...row,variants:2})).toBeTruthy();
  expect(official(row)).toBe(true);
  expect(official({...row,brand:"万代"})).toBe(false);
});

it("独立来源不能有比例或条码冲突，去重覆盖老库和批内",()=>{
  const other={...row,k:"fig"};
  expect(compatible(row,row)).toBe(false);
  expect(compatible(row,other)).toBe(true);
  expect(compatible(row,{...other,info:{scale:"1/12"}})).toBe(false);
  expect(compatible(row,{...other,code:"0036000291452"})).toBe(false);
  const index=identities([{name:"另一个名称",jan:row.code}]);
  expect(index.has(row)).toBe(true);
  index.add({sourceUrl:page,name:row.name});
  expect(index.has({...row,page:page+"2",code:"",name:"FRAME-ARMS-GIRL Gourai"})).toBe(true);
});

const upc="036000291452",ean="0"+upc;
it("再版包装兼容 UPC-A 和 EAN-13，不同页面撞码待核，同页照常去重",()=>{
  const old={id:"old",name:"另一种包装",sourceUrl:page+"-old",jan:row.code,
    extraBarcodes:"4573102630575\t"+upc};
  const index=identities([Object.freeze(old)]);
  for(const code of [upc,ean,row.code,"4573102630575"]){
    expect(index.has({...row,code})).toBe(true);
    expect(index.needsBarcodeReview({...row,code})).toBe(true);
    expect(index.needsBarcodeReview({...row,code,page:old.sourceUrl})).toBe(false);
  }
  const batch=identities([]);
  batch.add({name:"先入库",jan:ean});
  expect(batch.has({...row,code:upc})).toBe(true);
  for(const extraBarcodes of ["1"+ean,ean+"1","0000000000000","036000291453"]){
    expect(identities([{extraBarcodes}]).has({...row,code:ean})).toBeFalsy();
  }
});

// 仅在 VM 中替代 PocketBase 的读写接口，覆盖采集快照生成后才补录条码的情形。
function insert(jan:string,existing:Record<string,string>[]){
  let inserted=0;
  const app={
    findCollectionByNameOrId:()=> "kits",
    findRecordsByFilter(_table:string,filter:string,_sort:string,limit:number,_offset:number,
      params:Record<string,string>){
      if(!filter.includes("extraBarcodes"))return [];
      expect(filter).toContain("extraBarcodes~{:short}");
      expect(limit).toBe(0);
      return existing.filter(r=>r.jan===params.full||r.jan===params.short||r.extraBarcodes?.includes(params.short))
        .map(r=>({getString:(key:string)=>r[key]??""}));
    },
    save:()=>{inserted++;},
  };
  runInNewContext(readFileSync("scripts/ops/catalog/insert.js","utf8"),{
    migrate:(up:(api:typeof app)=>void)=>up(app),
    $os:{readFile:()=>JSON.stringify([{id:"new",name:"另一款",jan}])},
    toString:String,Record:class {set(){}},
  });
  return inserted;
}

it("入库前按完整包装条码再次核对，略过包含相同数字的长串",()=>{
  for(const [jan,other] of [[upc,ean],[ean,upc]]){
    expect(()=>insert(jan,[{jan:other}])).toThrow("包装条码已收录");
    const substring={extraBarcodes:"1"+ean};
    expect(()=>insert(jan,[substring,{extraBarcodes:row.code+" "+other}])).toThrow("包装条码已收录");
    expect(insert(jan,[substring])).toBe(1);
  }
  expect(insert("",[{extraBarcodes:ean}])).toBe(1);
});

it("同一进程热载新图库，摘要错误保留上版",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"gallery-"));
  try {
    const read=liveReader(dir),id="auto123456789ab";
    expect(await read()).toEqual({});
    const raw=JSON.stringify({[id]:{page,brand:row.brand,name:row.name,site:"寿屋美国官网",productNo:"",
      file:id+"-0123456789abcdefabcd.jpg",gallery:[id+"-0123456789abcdefabce.jpg"]}});
    const hash=createHash("sha256").update(raw).digest("hex");
    writeFileSync(join(dir,"live-"+hash+".json"),raw);
    writeFileSync(join(dir,"live.sha256"),hash);
    expect((await read())[id].gallery).toHaveLength(1);
    writeFileSync(join(dir,"live.sha256"),"a".repeat(64));
    writeFileSync(join(dir,"live-"+"a".repeat(64)+".json"),"{}");
    expect((await read())[id].page).toBe(page);
  }finally {rmSync(dir,{recursive:true,force:true});}
});

it("不同渠道附加系列、比例与游戏名也不重复收录",()=>{
  const db=identities(["ASH【ARMOR TYPE: PAWN A1】","CREST CR-C90U3 DUALFACE Ver."].map(name=>({name,brand:"寿屋"})));
  for(const name of ["Megalomaria Unlimited Universe x Hexa Gear Ash (Armor Type Pawn A1) Model Kit",
    "1/72 Crest CR-C90U3 Dualface Ver. (Armored Core)"]) expect(db.has({...row,name})).toBe(true);
});

it("厂商官网有独立条码的手型、换装和扩展套件不得当作整机",()=>{
  for(const name of ["MEGAMI DEVICE M.S.G 09 HAND SET SKIN COLOR E","Frame Arms Girl HANDS",
    "30MS Option Body Parts","Megami Device Hair Set","MODEROID Extension Kit"]) {
    expect(hold({...row,name})).toBe("配件或组合待核");
  }
  expect(hold({...row,name:"FRAME ARMS GIRL GOURAI 2"})).toBe("");
});

it("识别旧别名中的条码和跨站调整词序的标题",()=>{
  const brand="Good Smile";
  const old={brand,name:"MODEROID 环太平洋 暴风赤红",aliases:"4570232595804 MODEROID Crimson Typhoon (Pacific Rim)"};
  const r={...row,brand,name:"Pacific Rim - MODEROID Crimson Typhoon Model Kit",code:"4570232595804"};
  expect(identities([old]).has(r)).toBe(true);
  expect(identities([{...old,aliases:"",sourceUrl:"https://www.gundamplanet.com/products/moderoid-crimson-typhoon-pacific-rim"}]).has({...r,code:""})).toBe(true);
  expect(identities([old]).has({...r,name:"Pacific Rim - MODEROID Striker Eureka Model Kit",code:"4570232599369"})).toBeFalsy();
});
