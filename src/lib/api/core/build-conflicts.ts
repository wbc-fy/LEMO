import { version } from "@lemo/assembly/sessions";
import { buildSessionSchema } from "../../schemas";
import type { BuildSessionState } from "../../types";
import { storageRemove, storageSet } from "../../utils";

// 同一版本可能由两台离线设备分别生成。仅持久化字段一致才是回执丢失。
export function sameSession(a: BuildSessionState | null, b: BuildSessionState) {
  return !!a && a.modelId === b.modelId &&
    (a.updatedAt === b.updatedAt || (Number.isFinite(version(a)) && version(a) === version(b))) &&
    a.stepIndex === b.stepIndex && a.speed === b.speed && a.mode === b.mode &&
    (a.layout || "linear") === (b.layout || "linear") &&
    (a.completedAt || "") === (b.completedAt || "") &&
    JSON.stringify(a.stepOrder ?? []) === JSON.stringify(b.stepOrder ?? []) &&
    JSON.stringify(a.skippedStepIds ?? []) === JSON.stringify(b.skippedStepIds ?? []);
}

// 最新副本仍使用原字段，较早副本随同一条记录原子写入。读取异常时禁止覆盖历史。
export function readCopies(file: string, modelId: string): BuildSessionState[] | null {
  try {
    const raw = window.localStorage.getItem(file + ":conflict");
    if (raw === null) return [];
    const { previous = [], ...latest } = JSON.parse(raw);
    if (!Array.isArray(previous)) return null;
    const rows = [latest, ...previous].map(row => buildSessionSchema.parse(row));
    return rows.every(row => row.modelId === modelId && Number.isFinite(version(row))) ? rows : null;
  } catch {
    return null;
  }
}

function writeCopies(file: string, copies: BuildSessionState[]) {
  const [latest, ...previous] = copies;
  if (!latest) {
    storageRemove(file + ":conflict");
    return;
  }
  return storageSet(file + ":conflict", previous.length ? { ...latest, previous } : latest);
}

export function preserveCopy(file: string, copy: BuildSessionState) {
  if (!Number.isFinite(version(copy))) return false;
  const copies = readCopies(file, copy.modelId);
  if (!copies) return false;
  if (copies.some(row => sameSession(row, copy))) return true;
  return writeCopies(file, [copy, ...copies]);
}

export function consumeCopy(file: string, copy: BuildSessionState) {
  const copies = readCopies(file, copy.modelId);
  if (copies) writeCopies(file, copies.filter(row => !sameSession(row, copy)));
}
