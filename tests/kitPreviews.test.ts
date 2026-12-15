import { readFileSync, existsSync } from "node:fs";
import { expect, it } from "vitest";
import { snapshotSchema } from "../src/lib/modelSync";
import { readKitPreviews } from "../src/lib/kitPreviews";

it("拒绝未核验的第三方图、伪造链接和同域未经核验的图片", () => {
  const page = "https://www.mdhtoy.com/MNP/87.html";
  for (const pair of [
    ["https://rfx.hpoi.net/gk/cover/example.jpg","https://www.hpoi.net/hobby/123"],
    ["https://cdn.shopify.com/s/files/example.jpg","https://newtype.us/p/test"],
    ["https://i1.hdslb.com/bfs/archive/example.jpg",page],
    ["https://www.mdhtoy.com.fake.test/example.jpg",page],
    ["https://www.mdhtoy.com/static/upload/image/example.jpg",page],
  ]) {
    const raw = JSON.stringify({cnmodel00000001:pair,cnmodel00000021:pair,bandai002000728:pair});
    expect(readKitPreviews("localhost","mock",raw)).toEqual({});
  }
  expect(readKitPreviews("localhost","mock","oops")).toEqual({});
});

// 私有清单不随仓库发布。配置完整演示库时对每个版本和两种运行环境做回归检查。
const raw = existsSync(".env.local")
  ? readFileSync(".env.local","utf8").match(/^LEMO_LOCAL_KIT_PREVIEWS='(.+)'$/m)?.[1] : undefined;
it.skipIf(!raw)("核验本机预览的来源、版本和环境隔离", () => {
  const file = (process.env.LEMO_SYNC_DIR || ".model-sync") + "/mock.json";
  const extra = existsSync(file) ? snapshotSchema.parse(JSON.parse(readFileSync(file,"utf8"))).products.map(p=>p.kit) : [];
  const previews = readKitPreviews("127.0.0.1:3268","mock",raw,extra);
  const pairs = JSON.parse(raw!);
  expect(Object.keys(previews).sort()).toEqual(Object.keys(pairs).sort());
  for (const [id, preview] of Object.entries(previews)) {
    expect(preview.image).not.toContain("hpoi.");
    expect(preview.site).toBeTruthy();
    expect([preview.image,preview.page]).toEqual(pairs[id]);
    const changed = JSON.stringify({[id]:[preview.image,preview.page+"?other"]});
    expect(readKitPreviews("localhost","mock",changed,extra)).toEqual({});
  }
  expect(readKitPreviews("localhost.evil.test","mock",raw)).toEqual({});
  expect(readKitPreviews("localhost","pocketbase",raw)).toEqual({});
});
