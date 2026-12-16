import { expect, it } from "vitest";
import { catalogs, discover, detail, imageAllowed, makers } from "../scripts/lib/makers.mjs";
import { makerPages, collectedSchema } from "../src/lib/modelSync";
import { kitLines } from "../src/lib/kitLines";

const url="https://cdn.shopify.com/s/files/1/0533/2434/9616/files/a.jpg?v=123";
const sample={title:"Nendoroid Demo",vendor:"Good Smile Company",variants:[{title:"Default Title"}],
  handle:"nendoroid-demo",images:[{width:750,height:1000,src:url}]};

it("注册表和站内厂商一致，只从固定目录翻页",()=>{
  expect(Object.values(makers).map(x=>x.brand)).toEqual(Object.keys(makerPages));
  expect(catalogs("ice",2)).toEqual([]);
  expect(catalogs("hot",3)[0]).toMatch(/mms\/index_3\.php$/);
  expect(catalogs("three",2)[0]).toMatch(/threezero\/products.json\?limit=100&page=2$/);
  expect(()=>catalogs("inart",0)).toThrow();
});

it("排除代理商品和其他店铺图片，拒绝未知链接",async()=>{
  const [item,...others]=discover("good",JSON.stringify({products:[sample,{...sample,vendor:"Max Factory"},
    {...sample,handle:"../x"},{...sample,title:"Nendoroid Doll Clothes"}]}));
  expect(others).toEqual([]);
  expect(item.urls).toEqual([url]);
  expect(imageAllowed("inart",url)).toBe(false);
  expect(imageAllowed("good",url+"&secret=1")).toBe(false);
  expect(imageAllowed("hot","https://www.hottoys.jp.evil.test/catalog/swfdata/ht1/imgview_image/up_1.jpg")).toBe(false);
  const html='<title>Nendoroid Demo</title><div id="specificationsContent"><dl><dt>Specifications</dt><dd>Painted plastic non-scale complete product with stand included. Approximately 100mm in height.</dd><dt>Manufacturer</dt><dd>Good Smile Company</dd></dl>';
  const data=await detail("good",item,async()=>html);
  expect(data.info).toMatchObject({scale:"无固定比例",size:"100mm",contents:"含底座"});
  await expect(detail("good",item,async()=>html.replace("Good Smile Company","Other"))).rejects.toThrow();
});

it("冰感同页多版本不自动通过，不把配件或推荐区图片当图库",async()=>{
  const item=discover("ice",'<a href="/brand/51.html" title="冰感工作室 螳螂"><a href="/brand/2.html" title="其他">');
  expect(item).toHaveLength(1);
  const html='<title>冰感工作室 蟲系列 塗裝成品--店铺</title>尺寸：高約175mm 比例：1/12 <a href="/upfile/prod/abc.jpg"><img src="/upfile/prod_cover/fff.jpg">';
  expect((await detail("ice",item[0],async()=>html)).urls).toEqual(["https://www.btctoy.cn/upfile/prod/abc.jpg"]);
  await expect(detail("ice",item[0],async()=>html.replace("成品","成品 單兵版 / 小隊版"))).rejects.toThrow();
});

it("INART 同一版本的订金和全款只算一款，标准和豪华分开待核",()=>{
  const product={...sample,title:"Demo 1/6 Collectible Figure",vendor:"INART"};
  const card=(a:string,b:string)=>discover("inart",JSON.stringify({products:[{...product,variants:[{title:a},{title:b}]}]}))[0];
  expect(card("Deposit | Now","Full Payment | Now").issue).toBeUndefined();
  expect(card("Standard | Deposit","Deluxe | Deposit").issue).toBeTruthy();
});

it("Hot Toys 核对目录码和大图编号，拒绝跨厂商引用",async()=>{
  const page="https://www.hottoys.jp/item/view/1234567890123.php";
  const spec=(k:string,v:string)=>"<th>"+k+"</th><td>"+v+"</td>";
  const h='<title>人物</title>'+spec("メーカー","ホットトイズ")+spec("シリーズ番号","TM#199D85")+
    spec("バーコード番号","1234567890123")+spec("スケール","1/6スケール")+'<a href="imgview.php?product_id=ht55&thum_id=1">';
  const data=await detail("hot",{page},async (u:string)=>u===page?h:
    '<img src="../../catalog/swfdata/ht55/imgview_image/up_1.jpg"><img src="../../catalog/swfdata/ht56/imgview_image/up_2.jpg">');
  expect(data.urls).toHaveLength(1);
  const kit={...data.kit,id:"auto123456789ab",grade:"other" as const};
  expect(collectedSchema.safeParse({kit}).success).toBe(true);
  expect(collectedSchema.safeParse({kit,image:url}).success).toBe(false);
  expect(collectedSchema.safeParse({kit:{...kit,brand:"INART"}}).success).toBe(false);
  expect(kitLines(kit)).toEqual(["TMS"]);
});

it("threezero 的 MDLX 不重复归入 DLX",async()=>{
  const x=await detail("three",{page:"https://toydojo.com/products/demo",title:"ThreeZero - MDLX Demo",
    description:"approximately 15cm tall",urls:[]},async()=>"<title>ThreeZero - MDLX Demo</title>");
  expect(x.info.size).toBe("15cm");
  expect(kitLines({...x.kit,grade:"other"})).toEqual(["MDLX"]);
});
