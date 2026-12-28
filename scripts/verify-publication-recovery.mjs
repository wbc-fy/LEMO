#!/usr/bin/env node
import { verifyRecovery } from "./lib/publication-recovery.mjs";

try {
  if (process.argv.length !== 4) throw Error();
  const report = verifyRecovery(process.argv[2], process.argv[3]);
  console.log(JSON.stringify(report));
  if (!report.ok) process.exitCode = 1;
} catch {
  console.error("请提供两份独立、完整且已关闭的离线图文数据库快照。请核查文件、稿件及附件完整性。");
  process.exitCode = 2;
}
