import { expect, it } from "vitest";
import { firstCovers, listCover } from "../src/lib/listCover";

it("仅列表缩小支持尺寸参数的寿屋商品图", () => {
  const image = "https://kotobukiya-us.com/cdn/shop/files/a.jpg?v=15&width=460";
  expect(listCover(image)).toBe(image.replace("460","320"));
  for (const url of [image.replace("460","4600"),image.replace(".com/",".com.other/"),"/uploads/a.jpg"]) {
    expect(listCover(url)).toBe(url);
  }
});
it("只预热默认排序的前四款，不取本地专用预览", () => {
  const entry = { image:"local", site:"test", page:"test" };
  const entries = ["B","A","C","E","D"].map(name => [name, {
    ...entry, image:name, identity:{name,brand:"test",productNo:""}
  }]);
  expect(firstCovers({ ...Object.fromEntries(entries), local:entry })).toEqual(["A","B","C","D"]);
});
