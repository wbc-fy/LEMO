/**
 * Git HEAD 文件完整性闸门（上线验收 1.9）。
 *
 * 不是"再看一眼 git status"，而是可复现地断言：
 *   1) 对象库可校验（git fsck，不把 dangling 当失败）；
 *   2) 没有未解决的合并冲突（ls-files -u 为空）；
 *   3) HEAD 树里每个被跟踪文件在当前工作树真实存在且未被删除（ls-files -d 为空）；
 *   4) 工作树相对 HEAD 没有已跟踪改动（避免"发版内容其实没提交"）。
 *
 * 只读，不写仓库；untracked/ignored 文件不算失败（如 .env、node_modules、E2E 产物）。
 * 用法：npm run verify:head
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

function git(args, { allowFail = false } = {}) {
  const result = spawnSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (!allowFail && result.status !== 0) {
    throw new Error(`git ${args.join(" ")} 失败（exit ${result.status}）：\n${result.stderr || result.stdout}`);
  }
  return result;
}

const checks = [];
function check(name, ok, detail = "") {
  checks.push({ name, ok, detail });
  console.log(`${ok ? "✓" : "✗"} ${name}${detail ? ` — ${detail}` : ""}`);
}

const top = git(["rev-parse", "--show-toplevel"]).stdout.trim();
const head = git(["rev-parse", "HEAD"]).stdout.trim();
const subject = git(["log", "-1", "--format=%s"]).stdout.trim();

const fsck = git(["fsck", "--full", "--no-progress", "--no-dangling"], { allowFail: true });
check("Git 对象库可校验（git fsck）", fsck.status === 0, fsck.status === 0 ? "" : (fsck.stderr || "").trim().slice(0, 300));

const unmerged = git(["ls-files", "-u"]).stdout.trim();
check("没有未解决的合并冲突", unmerged === "", unmerged ? `${unmerged.split("\n").length} 条冲突路径` : "");

const deleted = git(["ls-files", "--deleted"]).stdout.trim();
check("没有已跟踪文件被删除", deleted === "", deleted ? deleted.split("\n").slice(0, 5).join(", ") : "");

const tracked = git(["ls-files", "-z"]).stdout.split("\0").filter(Boolean);
const missing = tracked.filter((file) => !existsSync(join(top, file)));
check(`HEAD 跟踪的 ${tracked.length} 个文件在工作树齐备`, missing.length === 0,
  missing.length ? `缺失：${missing.slice(0, 5).join(", ")}` : "");

const diff = git(["diff", "--quiet", "HEAD", "--"], { allowFail: true });
check("工作树无相对 HEAD 的已跟踪改动", diff.status === 0,
  diff.status === 0 ? "" : "存在未提交改动（请先提交/还原再发版）");

const failed = checks.filter((item) => !item.ok);
console.log(`\nHEAD ${head.slice(0, 7)} · ${subject}`);
console.log(failed.length ? `\nHEAD 完整性闸门未通过（${failed.length}/${checks.length}）` : `\nHEAD 完整性闸门通过（${checks.length}/${checks.length}）`);
process.exitCode = failed.length ? 1 : 0;
