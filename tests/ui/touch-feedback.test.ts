import { expect, test } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

test("全站按压不改底色、透明度、阴影、滤镜或位置，含 CSS 模块与子元素", () => {
  const violations: string[] = [];
  for (const file of readdirSync("src", { recursive: true, encoding: "utf8" })) {
    if (!file.endsWith(".css")) continue;
    const css = readFileSync(join("src", file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (/-webkit-tap-highlight-color\s*:\s*(?!transparent\b)\S+/.test(body))
        violations.push(file + " 默认灰罩 " + selector.trim());
      if (!/:active\b|data-lm-pressed/.test(selector)) continue;
      if (/(?:^|;)\s*(?:background(?:-[\w-]+)?|opacity|box-shadow|filter|translate|transform|inset|top|left|right|bottom)\s*:/i.test(body) ||
          /(?:^|;)\s*scale\s*:\s*(?!var\(--lemo-press-scale\))\S+/.test(body))
        violations.push(file + " " + selector.trim());
    }
  }
  expect(violations).toEqual([]);
});
