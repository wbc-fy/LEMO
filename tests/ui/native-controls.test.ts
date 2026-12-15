import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

it("站内操作使用统一的选择器、确认和输入弹层", () => {
  const files = readdirSync("src", { recursive: true, encoding: "utf8" });
  const native = files.filter(file => /\.tsx?$/.test(file) &&
    /<select\b|\b(?:window|globalThis)\s*\.\s*(?:confirm|prompt|alert)\s*\(/.test(
      readFileSync(join("src", file), "utf8"),
    ));
  expect(native).toEqual([]);
});
