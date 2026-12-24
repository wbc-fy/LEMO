import {writeFileSync} from "node:fs";
import {gtin} from "./catalog-rules.mjs";
import {sha} from "./catalog-prepare.mjs";

const spirits = /^https:\/\/www\.bandaispirits\.co\.jp\/products\/search\/detail\.php\?prd_id=(\d{13})\d{3}&grp_id=\d+$/;
const manual = /^https:\/\/manual\.bandai-hobby\.net\/menus\/detail\/\d+$/;
const normalize = s => s.normalize("NFKC").replace(/&amp;/g,"&").replace(/\s+/g,"").toUpperCase();

// 只访问档案绑定的官方单品。相同标题也必须逐页核对品番或条码。
export function source(row) {
  if (row.brand !== "万代" || row.productType !== "拼装") return;
  const code = spirits.exec(row.sourceUrl)?.[1];
  if (code && gtin(code) === code && row.jan === code) return "BANDAI SPIRITS";
  if (manual.test(row.sourceUrl) && row.sourceUrl === row.manualUrl && (!row.productNo || /^\d{7}$/.test(row.productNo)))
    return "万代说明书";
}

export function officialImage(row, html) {
  const site = source(row);
  let title, picture, sku;
  if (site === "BANDAI SPIRITS") {
    const url = html.match(/<meta property="og:url" content="([^"]+)"/)?.[1]?.replace(/&amp;/g,"&");
    if (!url || ![row.sourceUrl,row.sourceUrl.replace("https://www.bandaispirits.co.jp","http://")].includes(url)) return;
    title = html.match(/<h1 class="l_productsTitle__title">([^<]+)<\/h1>/)?.[1];
    picture = html.match(/<div class="l_productsSlider__item">\s*<img src="(https:\/\/bandai-a\.akamaihd\.net\/bc\/img\/model\/b\/\d+_1\.jpg)" alt="([^"]+)"/);
  } else if (site === "万代说明书") {
    sku = html.match(/品番\s*<span class="bl_detail_box_title_en">[^]*?<\/dt>\s*<dd class="bl_detail_box_txt">(\d{7})<\/dd>/)?.[1];
    if (!sku || (row.productNo && sku !== row.productNo)) return;
    title = html.match(/<h2 class="el_title"><span>([^<]+)<\/span>/)?.[1];
    picture = html.match(/<div class="bl_detail_img">\s*<img src="(https:\/\/bandai-hobby\.net\/images\/\w+\.jpe?g)" alt="([^"]+)"/);
  }
  if (!title || !picture || normalize(title) !== normalize(picture[2])) return;
  if (![row.name,row.englishName,...row.aliases.split(/[,，、]/)].some(v => v && normalize(v) === normalize(title))) return;
  const grade = title.normalize("NFKC").match(/^(HG|MGEX|MG|RG|PG)(?:UC|CE|AC|FC|BF|IBO)?\s/i)?.[1];
  const scale = title.normalize("NFKC").match(/\b1\/\d+\b/)?.[0];
  if ((row.grade && row.grade !== "other" && grade?.toUpperCase() !== row.grade) ||
      (row.scale && row.scale !== scale) || (row.version && !normalize(title).includes(normalize(row.version)))) return;
  return {site, title, image:picture[1], ...(sku ? {sku} : {})};
}

// 每轮仅下载少量单品。未经许可只登记原页面和候选，不保存图片。
export async function recoverCovers(tasks,get,hashes) {
  const results = [];
  for (const {row,approval} of tasks) {
    const result = {id:row.id,reason:"版本或图源待核"};
    results.push(result);
    if (!source(row)) continue;
    try {
      const candidate = officialImage(row,String(await get(row.sourceUrl)));
      if (!candidate) continue;
      Object.assign(result,candidate,{reason:"待核画面与授权"});
      if (approval?.image !== candidate.image || approval.title !== candidate.title || approval.sku !== candidate.sku) continue;
      const data = await get(candidate.image,true);
      result.reason = "原图变动或重复";
      if (sha(data) !== approval.sha || hashes.has(approval.sha)) continue;
      const sharp = (await import("sharp")).default;
      const meta = await sharp(data,{limitInputPixels:24000000}).metadata();
      result.reason = "图片规格待核";
      if (meta.format !== "jpeg" || Math.min(meta.width,meta.height) < 320 || data.length > 5242880) continue;
      await sharp(data,{limitInputPixels:24000000,failOn:"warning"}).resize(32).toBuffer();
      writeFileSync("/output/"+approval.sha+".jpg",data,{flag:"wx"});
      hashes.add(approval.sha);
      result.reason = "等待写入";
      result.sha = approval.sha;
    } catch {
      result.reason = "来源或图片异常";
    }
  }
  return results;
}
