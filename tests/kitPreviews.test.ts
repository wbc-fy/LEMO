import { expect, it } from "vitest";
import { readKitPreviews } from "../src/lib/kitPreviews";

it("分享卡片仅供本机演示，不向远程环境暴露外部图片", () => {
  const key = "cnmodel00000001";
  const url = "https://www.hpoi.net/hobby/123";
  const image = "https://rfx.hpoi.net/gk/cover/example.jpg";
  const raw = JSON.stringify({[key]:[image,url]});
  expect(readKitPreviews("127.0.0.1:3268","mock",raw)[key]).toEqual({image,page:url,site:"Hpoi"});
  expect(readKitPreviews("localhost","pocketbase",raw)).toEqual({});
  expect(readKitPreviews("localhost.evil.test","mock",raw)).toEqual({});
  expect(readKitPreviews("localhost","mock",raw.replace("rfx.hpoi.net","rfx.hpoi.net.fake.test"))).toEqual({});
  expect(readKitPreviews("localhost","mock","oops")).toEqual({});
});
