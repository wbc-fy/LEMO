/**
 * B7：快照比较器对“ID 集相同、仅并列次序互换”必须标记 orderDifferent/tieOnly。
 */
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const lab = new URL("../../", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

test("B7 并列互换：集合相同、顺序不同、仅并列", () => {
  const dir = mkdtempSync(join(tmpdir(), "b7-snap-"));
  const key = { p: 0, k1: 7, k2: 3 };
  const base = {
    params: { pages: 1, limit: 2, sort: "hot", category: "" },
    pageCount: 1,
    ids: ["a", "b"],
  };
  const pb = { ...base, pages: [["a", "b"]], meta: [[key, key]] };
  const java = { ...base, pages: [["b", "a"]], meta: [[key, key]] };
  const p = join(dir, "pb.json");
  const j = join(dir, "java.json");
  writeFileSync(p, JSON.stringify(pb));
  writeFileSync(j, JSON.stringify(java));
  const run = spawnSync(process.execPath, [join(lab, "bench/snapshot.mjs"), "--compare", p, j], {
    encoding: "utf8",
    cwd: lab,
  });
  const report = JSON.parse(run.stdout);
  assert.equal(report.sameIdSet, true);
  assert.equal(report.orderDifferent, true);
  assert.equal(report.tieOnly, true);
  assert.equal(report.tieDifferences, 2);
  assert.equal(report.problems.length, 0);
  assert.equal(run.status, 0);
});
