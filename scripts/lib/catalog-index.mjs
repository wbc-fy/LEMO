import { sources, manufacturer, normalize } from "../../src/lib/catalogRegistry.mjs";

export function normalizeProduct(p) {
  return productFields(p,5200);
}

export function productFields(p,bodyLimit) {
  return {v:p.vendor,t:p.title,h:p.handle,type:p.product_type,variants:p.variants.map(v=>v.title),
    imgs:p.images.map(im=>[im.src,im.width,im.height]),body:(p.body_html||"").replace(/<[^>]*>/g," ").replace(/\s+/g," ").trim().slice(0,bodyLimit)};
}

export function validPhoto(k,url){
  const prefix="https://cdn.shopify.com/s/files/1/"+sources[k][1]+"/";
  return url.startsWith(prefix)&&/^(files|products)\/[\w.%+-]+\.(?:png|jpe?g|webp)(?:\?v=\d+)?$/i.test(url.slice(prefix.length));
}

export function candidate(k,p){
  const page="https://"+sources[k][0]+"/products/"+p.h;
  const brand=manufacturer(p.v,page);
  if(!brand||!/^[-\w]+$/.test(p.h)||!p.t||/[<>\n]/.test(p.t)) return;
  if(/(?:decal|face parts|parts case|outfit|spare parts|option set|dress up|replacement|soft vinyl coin bank|keychain|storage|trading card|accessor(?:y|ies)|stand only|plush|keychain|upgrade kit|upgrade set|expansion set|option parts|parts set|body only|head sculpt|outfit set|replacement|weapon set|water slide|display base|light kit|lighting kit|effect parts|face plate|doll clothes|交換用|改造パーツ|特典のみ|素体のみ|武器セット|専用装備|換装パーツ|抱き枕|アクリル|ぬいぐるみ|18禁|成人向|NSFW|hentai|nude|cast.off|18\+)/i.test(p.t)) return;
  const label=p.type+" "+p.t;
  const assembled=/Model Kits?|Plastic Model|プラモデル|モデルキット|ガンプラ|Gunpla|\b[HRMP]G(EX)?\s*1[/:]|MODEROID|Megami Device|Frame Arms|30 Minut|Figure-rise|^(?:Real|High|Master|Perfect) Grade/i.test(label);
  if(!assembled&&!/figur(?:e|ine)|action toy|statue|フィギュア|トランスフォーマー|diecast|figma|nendoroid|POP UP PARADE|S\.H\.Figuarts|ROBOT魂|MDLX|\bDX9\b|1\/6 Scale/i.test(label)) return;
  const name=p.t.replace(/^【(?:予約商品|在庫品|先行販売|再販|取り寄せ商品)】\s*/,"").replace(/\s*(?:PRE-ORDER|\[Holiday Sale \d+\])$/i,"").trim();
  const photos=[...new Map(p.imgs.filter(([url,w,h])=>validPhoto(k,url)&&Math.max(w,h)>=900&&Math.min(w,h)>=400&&h/w<=3)
    .map(img=>[img[0].split("?")[0],img])).values()].slice(0,9);
  const info={};
  // 正文中的 1/2 英寸和日期不是比例。说明文字只认明确的比例标注。
  const scalePattern=/(?:^|[^\d/])1[/:]([1-9]\d{0,3})(?![\d/])/g;
  const scales=[...new Set([...p.t.matchAll(scalePattern),...p.body.matchAll(scalePattern)]
    .filter(m=>m.input===p.t||/(?:scale|比例|スケール)\s*[:：]?\s*$/i.test(m.input.slice(0,m.index+1))||
      /^\s*(?:scale|比例|スケール)/i.test(m.input.slice(m.index+m[0].length)))
    .map(m=>"1/"+m[1]))];
  if(scales.length===1) info.scale=scales[0];
  else if(!scales.length&&/non.scale|ノンスケール/i.test(p.body)) info.scale="无固定比例";
  const height=p.body.match(/(?:全高|高さ|height|stands? (?:at )?|tall[: ])[:：約\s~]*(?:approximately |approx\.? )?(\d+(?:\.\d+)?\s*(?:mm|cm))/i)
    ||p.body.match(/(\d+(?:\.\d+)?\s*(?:cm|mm))\)? (?:tall|in height)/i);
  if(height) info.size="高约 "+height[1];
  const materials=[...new Set(p.body.match(/\b(?:PVC|ABS|POM|ATBC-PVC|TPE|TPR|die-cast|resin|polystone)\b/gi))];
  if(materials.length) info.material=materials.join("、");
  const series=p.t.match(/『([^』]{1,65})』/)?.[1]||
    p.t.match(/\b(Marvel Legends|Star Wars The Black Series|Star Wars Vintage|Diaclone Reboot|Transformers Legacy|Huggy Good Smile|POP UP PARADE|figma|Nendoroid Doll|Nendoroid|S\.H\.Figuarts|Figuarts Zero|MAFEX|Frame Arms Girl|Megami Device|HEXA GEAR|30 Minutes? (?:Missions?|Sisters?|Fantasy)|Figure-rise Standard|MODEROID|Metal Build|Robot Spirits|3min Project|Round Table Knight|P\.O\.P|ARTFX J|Bishoujo|Ichibansho|SHF|Figuarts mini|Amazing Yamaguchi|Revoltech|S\.H\.MonsterArts|Q Posket|Grandista|Luminasta|Coreful|Bicute Bunnies|TENITOL|Trio-Try-iT|Desktop Cute|Look Up|FiguartsZERO|FiguartsZero|Figma|FigZero|DLX|MDLX|ROBO-DOU)\b/i)?.[1];
  if(brand==="冰感工作室"&&/\bVermin\b/i.test(p.t)) info.series="虫系列";
  else if(series) info.series=series;
  // 目录的付款方式也会出现在 variants。只合并明确的付款项，不能吞掉括号内的配色。
  const payment=/^(?:Default Title|(?:全額|予約金|頭金|Deposit|Full Payment)(?:\((?:未定|未知|予約期間限定)\))?|残金\(予約金?支払い(?:済の方専用|後限定)\))$/i;
  const split=p.variants.length>1&&p.variants.some(t=>!payment.test(t.normalize("NFKC").trim()));
  const issue=split?"版本待拆分":scales.length>1?"存在多种比例":photos.length<2?"高清图不足":!Object.keys(info).length?"待补参数":"";
  return {brand,name,productType:assembled?"拼装":"成品",page,info,photos,issue,k,vendor:p.v};
}

// 同名和同一来源只保留一份。待核的不同配色、套装不能自动合并为正式型号。
export function indexCatalog(pages) {
  const result=new Map(),seen=new Set();
  for(const [k,products] of pages) for(const p of products){
    const row=candidate(k,p);
    if(!row||seen.has(row.page)) continue;
    seen.add(row.page);
    const key=row.brand+"|"+normalize(row.name);
    const prev=result.get(key);
    if(!prev||prev.issue&&!row.issue) result.set(key,row);
  }
  return [...result.values()];
}
