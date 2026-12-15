import { expect, it } from "vitest";
import { readKitPreviews } from "../src/lib/kitPreviews";

it("拒绝旧图床、伪造链接和同域未经核验的图片", () => {
  const page = "https://www.mdhtoy.com/MNP/87.html";
  for (const pair of [
    ["https://rfx.hpoi.net/gk/cover/example.jpg","https://www.hpoi.net/hobby/123"],
    ["https://cdn.shopify.com/s/files/example.jpg","https://newtype.us/p/test"],
    ["https://i1.hdslb.com/bfs/archive/example.jpg",page],
    ["https://www.mdhtoy.com.fake.test/example.jpg",page],
    ["https://www.mdhtoy.com/static/upload/image/example.jpg",page],
  ]) {
    const raw = JSON.stringify({cnmodel00000021:pair});
    expect(readKitPreviews("localhost","mock",raw)).toEqual({});
  }
  expect(readKitPreviews("localhost","mock","oops")).toEqual({});
});
