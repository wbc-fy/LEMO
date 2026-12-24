import { expect, it, vi } from "vitest";
import { officialImage, recoverCovers } from "../scripts/lib/cover-recovery.mjs";

const title = "HGUC 1/144 RX-78-2 ガンダム";
const page = "https://manual.bandai-hobby.net/menus/detail/1004";
const row = {id:"bandai002301235",brand:"万代",productType:"拼装",grade:"HG",scale:"1/144",
  name:"元祖高达（2015年版）",aliases:title,productNo:"2301235",sourceUrl:page,manualUrl:page};
const img = "https://bandai-hobby.net/images/157_1345_s_test.jpg";
const html = '<h2 class="el_title"><span>'+title+'</span></h2><div class="bl_detail_img">'+
  '<img src="'+img+'" alt="'+title+'"></div>品番<span class="bl_detail_box_title_en"></span></dt>'+
  '<dd class="bl_detail_box_txt">2301235</dd>';

it("同名元祖按品番区分年代，拒绝错版、错比例、配色和站外图片", () => {
  expect(officialImage(row,html)?.image).toBe(img);
  expect(officialImage({...row,productNo:""},html)?.sku).toBe("2301235");
  for (const diff of [{productNo:"1102407"},{grade:"RG"},{scale:"1/100"},{version:"透明版"},
    {brand:"其他"},{productType:"成品"},{manualUrl:page+"1"}])
    expect(officialImage({...row,...diff},html)).toBeUndefined();
  for (const wrong of [html.replace("alt=\"","alt=\"绿色"),html.replace("bandai-hobby.net","hpoi.net")])
    expect(officialImage(row,wrong)).toBeUndefined();
});

it("万代商品页严格绑定 JAN、页面和原始标题", () => {
  const sourceUrl = "https://www.bandaispirits.co.jp/products/search/detail.php?prd_id=4543112836557000&grp_id=5325";
  const name = "MG 1/100 RX-78-2 ガンダムVer.3.0";
  const kit = {...row,name,grade:"MG",scale:"1/100",sourceUrl,jan:"4543112836557"};
  const detail = '<meta property="og:url" content="'+sourceUrl+'"><h1 class="l_productsTitle__title">'+name+
    '</h1><div class="l_productsSlider__item"><img src="https://bandai-a.akamaihd.net/bc/img/model/b/123_1.jpg" alt="'+name+'">';
  expect(officialImage(kit,detail)?.site).toBe("BANDAI SPIRITS");
  expect(officialImage({...kit,jan:"4902425606255"},detail)).toBeUndefined();
  expect(officialImage(kit,detail.replaceAll("3.0","2.0"))).toBeUndefined();
  expect(officialImage(kit,detail.replace("4543112836557","4902425606255"))).toBeUndefined();
});

it("没有授权只查单品页，图片内容变化时拒绝回填", async () => {
  const get = vi.fn().mockResolvedValueOnce(html).mockResolvedValueOnce(html).mockResolvedValueOnce(Buffer.from("changed"));
  const result = await recoverCovers([{row},{row,approval:{title,image:img,sku:"2301235",sha:"0".repeat(64)}}],get,new Set());
  expect(get.mock.calls).toEqual([[page],[page],[img,true]]);
  expect(result.map((r:{reason:string})=>r.reason)).toEqual(["待核画面与授权","原图变动或重复"]);
});
