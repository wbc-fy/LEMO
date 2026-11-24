import { expect, it } from "vitest";
import { coverSchema, modPartRowSchema } from "../../src/lib/schemas";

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

const part = { id: "p1", authorId: "u1", title: "头部改件" };

it("改件行保留首图取景焦点", () => {
  const parsed = modPartRowSchema.parse({ ...part, coverFocus: [0, 100] });
  expect(parsed.coverFocus).toEqual([0, 100]);
});

it.each([undefined, null, [50], [101, 20], "center"].map((coverFocus) => ({ coverFocus })))("坏焦点不丢改件行（回落居中）", ({ coverFocus }) => {
  const parsed = modPartRowSchema.parse({ ...part, coverFocus });
  expect(parsed.title).toBe(part.title);
  expect(parsed.coverFocus).toBeUndefined();
});
