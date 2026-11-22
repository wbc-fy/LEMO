import { expect, it } from "vitest";
import { coverSchema } from "../../src/lib/schemas";

const cover = { gradient: ["#fff", "#ccc"], photo: "cover.jpg" };

it("封面行保留作者选择的边缘焦点", () => {
  const framed = { ...cover, focus: [0, 100] };
  expect(coverSchema.parse(framed)).toEqual(framed);
});

it.each([undefined, null, [50], [101, 20]].map((focus) => ({ focus })))("缺失或损坏的焦点不丢失封面与帖子", ({ focus }) => {
  const parsed = coverSchema.parse({ ...cover, focus });
  expect(parsed.photo).toBe(cover.photo);
  expect(parsed.focus).toBeUndefined();
});
