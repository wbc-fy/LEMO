import { expect, it } from "vitest";
import { brands, duplicate, motorCatalog, parsePost, timeline } from "../scripts/lib/model-sources.mjs";
import { collectedSchema, snapshotSchema } from "../src/lib/modelSync";

const source = "1234567890123456";
const page = "https://www.hpoi.net/hobby/123";
const image = "https://rfx.hpoi.net/gk/cover/s/2026/05/abcdef.jpg";

it("旧快照保留型号，丢弃停用来源和图片，新采集不能复用旧渠道", () => {
  const kit = {id:"auto123456789ab", brand:"和模线", name:"测试模型", grade:"other", productType:"拼装", sourceUrl:page};
  const old = {updated:new Date().toISOString(), news:[], products:[{kit,image,imagePage:page}]};
  const saved = snapshotSchema.parse(old);
  expect(saved.products[0]).toEqual({kit:{...kit,sourceUrl:""}});
  expect(JSON.stringify(saved)).not.toContain("hpoi");
  expect(snapshotSchema.parse(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
  for (const sourceUrl of [page, ""]) {
    expect(collectedSchema.safeParse({kit:{...kit,sourceUrl}}).success).toBe(false);
  }
  expect(snapshotSchema.safeParse({...old,products:[{kit:{...kit,sourceUrl:page+".bad"}}]}).success).toBe(false);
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
