// @vitest-environment node
import { readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";

const read = (file: string) => readFileSync(file, "utf8");
it("配对站继续只打包原站，旧社区镜像只收归档的独立实现", () => {
  expect(read(".dockerignore").split(/\r?\n/)).toContain("international/");
  const paired = read("services/backend-global/compose.yml");
  // 宿主机沿用 8787，本机端口指向原站 PB 的 8090。
  expect(paired).toContain("127.0.0.1:8787:8090");
  expect(paired).not.toMatch(/international\/|community\.sqlite|^\s+community:|:8787["'\s]/m);
  expect(readdirSync("international").filter(p => /\.(mjs|sql)$/.test(p))).toEqual(["start.mjs"]);
  expect(read("international/start.mjs").trim().split("\n").filter(s => !s.startsWith("//")))
    .toEqual(['await import("./archive/start.mjs");']);
  expect(read("international/Dockerfile")).toContain("COPY international/archive/*.mjs international/archive/schema.sql ./");
  expect(read("international/archive/store.mjs")).toContain('new URL("./schema.sql", import.meta.url)');
});
