import { remoteBoot } from "../host/records";
import { sessionUserId } from "../host/session";

/* ---------- 内部工具 ---------- */

/** 远程 only 前置：确保远程模式 + 已登录，返回当前用户 id；否则抛错（面板 toast 真因） */
export async function requireRemote(): Promise<string> {
  if (!(await remoteBoot())) throw new Error("离线模式无法使用运营后台，请检查网络后重试");
  const uid = sessionUserId();
  if (!uid) throw new Error("请先登录后再使用运营后台");
  return uid;
}

/** PB 日期字面量（空格形 "YYYY-MM-DD HH:MM:SS"，探针 P15 实证 filter/DateField 均接受）；UTC */
export function fmtPB(d: Date): string {
  return d.toISOString().slice(0, 19).replace("T", " ");
}

/** 图表日期标签 "MM-DD" */
export function fmtMD(d: Date): string {
  return d.toISOString().slice(5, 10);
}

/** 今天 UTC 零点 + offsetDays（趋势分桶边界用；PB created 存 UTC，按 UTC 日界对齐） */
export function utcMidnight(offsetDays: number): Date {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + offsetDays);
  return d;
}

/** 永久封禁哨兵（远未来时刻；authRule `bannedUntil < @now` 永不为真 → 永久拦截） */
export const FOREVER = "2099-12-31 23:59:59";
