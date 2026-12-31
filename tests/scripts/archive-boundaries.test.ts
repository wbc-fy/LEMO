// @vitest-environment node
import { readFileSync, existsSync } from "node:fs";
import { expect, it } from "vitest";

const read = (file: string) => readFileSync(file, "utf8");
it("只保留原站服务与跨站授权，不能重新引入独立论坛", () => {
  expect(read(".dockerignore").split(/\r?\n/)).toContain("international/");
  const paired = read("services/backend-global/compose.yml");
  // 宿主机沿用 8787，本机端口指向原站 PB 的 8090。
  expect(paired).toContain("127.0.0.1:8787:8090");
  expect(paired).not.toMatch(/international\/|community\.sqlite|^\s+community:|:8787["'\s]/m);
  for (const path of ["international/archive", "international/start.mjs", "international/compose.yml",
    "services/backend-global/index.mjs", "src/features/edition/Forum.tsx", "src/lib/edition/session.ts"])
    expect(existsSync(path), path).toBe(false);
});
