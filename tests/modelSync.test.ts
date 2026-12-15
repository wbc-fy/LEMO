import { expect, it } from "vitest";
import { brands, companyLinks, duplicate, hpoiProduct, motorCatalog, parsePost, timeline } from "../scripts/lib/model-sources.mjs";
import { snapshotSchema } from "../src/lib/modelSync";
import { kitInputSchema } from "../src/lib/formSchemas";

const source = "1234567890123456";
const page = "https://www.hpoi.net/hobby/123";
const title = "测试模型";
const image = "https://rfx.hpoi.net/gk/cover/s/2026/05/abcdef.jpg";
const html = `<title>测试模型 | Hpoi</title><link rel="canonical" href="${page}">
<meta name="description" content="属性: 机甲 观感安心 可动 需拼装, 比例: 1/10, 制作: 和模线, 发行: 其他">
<meta property="og:image" content="${image}">`;

it("厂商与详情交叉验证，拒绝多版本、未确认类型、伪造图床与串品", () => {
  const index = '<title>和模线 | Hpoi</title><a href="/hobby/123" title="测试模型">';
  expect(companyLinks(index, "和模线").get(page)).toBe(title);
  expect(() => companyLinks(index, "核金重构")).toThrow();
  const row = hpoiProduct(html,"和模线",page,title);
  expect(row).not.toHaveProperty("image");
  const old = {updated:new Date().toISOString(),news:[],products:[{...row,image}]};
  expect(snapshotSchema.parse(old).products[0]).toEqual({kit:row.kit});
  expect(hpoiProduct(html.replace(image,"https://evil.example/track.png"),"和模线",page,title)).toEqual(row);
  const {id,...fields} = row.kit;
  expect(id).toHaveLength(15);
  expect(kitInputSchema.parse(fields)).toMatchObject({ productType:"拼装", scale:"1/10" });
  expect(duplicate(row.kit,[row.kit])).toBe(row.kit);
  for (const bad of [html.replace("和模线","其他"),html.replace("比例","套装版, 比例"),html.replace("可动 需拼装",""),
    html.replace("123","124")])
    expect(() => hpoiProduct(bad,"和模线",page,title)).toThrow();
});

it("摩动核精制版与通常版保留独立编号，重复品番停止该目录", () => {
  const card = '<a class="item" href="/MNP/1.html"><img src="/static/upload/image/20260101/10001.jpg"><p>MNP-XH01 | 白起</p>';
  const rows = motorCatalog(card+card.replace("01 |","01E |").replace("/1.html","/2.html"),"MNP");
  expect(rows).toHaveLength(2);
  const snapshot = {updated:new Date().toISOString(), news:[], products:rows};
  expect(snapshotSchema.parse(snapshot)).toEqual(snapshot);
  expect(() => snapshotSchema.parse({...snapshot,products:[{...rows[0],image}]})).toThrow();
  expect(duplicate(rows[1].kit,[rows[0].kit])).toBeUndefined();
  expect(() => motorCatalog(card+card,"MNP")).toThrow();
  expect(() => motorCatalog(card,"MNQ")).toThrow();
});

it("微博仅采用作者和原帖均匹配的有效动态，过滤抽奖、伪造和未来日期", () => {
  const block = `<a class="post-link" href="/news/detail/${source}.html"><div class="post-text">「测试模型」新品预告</div>`;
  const entries = timeline(block+block.replace("新品预告","新品预告转发抽奖"));
  expect(entries).toHaveLength(1);
  const item = {"@type":"NewsArticle",author:{name:brands[0].brand,url:"https://weibo.com/u/"+brands[0].uid},
    url:"https://www.sina.cn/news/detail/"+source+".html",datePublished:"2026-11-01 12:00",headline:"测试模型新品预告"};
  const post = '<script type="application/ld+json">'+JSON.stringify({"@graph":[item]})+'</script>';
  const news = parsePost(post,brands[0],entries[0],"2026-12-01");
  expect(snapshotSchema.parse({updated:new Date().toISOString(),news:[news],products:[]}).news[0].topic).toBe("新品");
  expect(() => parsePost(post,brands[1],entries[0],"2026-12-01")).toThrow();
  expect(() => parsePost(post,brands[0],entries[0],"2026-10-01")).toThrow();
  expect(() => parsePost(post.replace("新品预告","节日祝福"),brands[0],entries[0],"2026-12-01")).toThrow();
});
