import { gzipSync } from "node:zlib";
import { expect, it, vi } from "vitest";
import { measurePages } from "../../scripts/perf/page-budget.mjs";

const pages = {
  "/layout": ["static/a.js", "static/app.css"],
  "/kits/layout": ["static/b.js"],
  "/kits/page": ["static/a.js", "static/c.js"],
  "/kits/[id]/page": ["static/b.js", "static/c.js"],
};
const limits = { "/kits": 1, "/kits/[id]": 3 };

it("按页去重，包含父布局和共享包，gzip 按独立文件累加", () => {
  const data = Buffer.from(Array.from({ length: 3800 }, (_, i) => (i ** 2 >> 5) % 251));
  const read = vi.fn(() => data);
  const rows = measurePages(pages, ["static/a.js"], read, limits);
  expect(read).toHaveBeenCalledTimes(3);
  expect(rows[0].chunks).toBe(3);
  expect(rows[0].gzipKiB).toBe(Math.ceil(3 * gzipSync(data).length / 1024));
  expect(rows[0].over).toBe(true);
  expect(rows[1].gzipKiB).toBe(rows[0].gzipKiB);
});

it("缺失、空文件、越界路径都不能算作体积变小", () => {
  const read = () => Buffer.from("ok");
  expect(() => measurePages({}, ["static/a.js"], read, limits)).toThrow("/layout");
  expect(() => measurePages(pages, [], read, limits)).toThrow("共享");
  expect(() => measurePages(pages, ["static/a.js"], () => Buffer.alloc(0), limits)).toThrow("空脚本");
  expect(() => measurePages(pages, ["static/../private.js"], read, limits)).toThrow("越界");
  expect(() => measurePages(pages, ["static/a.js"], read, { "/missing": 5 })).toThrow("/missing/page");
  expect(measurePages(pages, ["static/a.js"], read, limits).every(row => !row.over)).toBe(true);
});
