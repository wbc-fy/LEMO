import { spawnSync } from "node:child_process";
import { mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const cli = fileURLToPath(new URL("../../scripts/comment-integrity.mjs", import.meta.url));

it("报告孤儿评论并拒绝写入选项；空快照必须包含全部集合", () => {
  const dir = mkdtempSync(join(tmpdir(), "lemo-integrity-cli-"));
  const file = join(dir, "snapshot.json");
  const run = (...args: string[]) => spawnSync(process.execPath, [cli, "--snapshot", file, "--json", ...args], {
    encoding: "utf8",
    timeout: 5000,
  });
  const empty = { posts: [], parts: [], comments: [], likes: [], favorites: [] };
  try {
    writeFileSync(file, JSON.stringify({ ...empty, comments: [{ id: "c1", legacyId: "c1", postId: "missing" }] }));
    const report = run();
    expect(report.status).toBe(1);
    expect(JSON.parse(report.stdout).issues).toContainEqual(expect.objectContaining({ code: "orphan-target" }));
    for (const flag of ["--fix", "--rekey-duplicates", "--recount"]) expect(run(flag).status).toBe(2);

    writeFileSync(file, JSON.stringify(empty));
    expect(run().status).toBe(0);
    writeFileSync(file, "{}");
    expect(run().status).toBe(2);
  } finally {
    unlinkSync(file);
    rmdirSync(dir);
  }
}, 30_000);
