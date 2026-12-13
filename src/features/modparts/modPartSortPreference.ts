/**
 * 改件发现页的排序偏好（Batch 02C，仅本机 localStorage）。
 *
 * 口径：
 * - 只接受 `comprehensive | latest | hot` 三个合法枚举；非法/缺省一律视为"没有偏好"，
 *   由调用方回落到综合——**不把坏值写进存储，也不让坏值影响查询**。
 * - 不新增数据库字段、不新增接口；`listModPartsPage` 的默认排序仍是 latest，
 *   其他 API 调用方零影响（偏好只在发现页被读取）。
 * - 优先级：合法的返回保持快照 > 合法的本地偏好 > 默认综合。快照存在时
 *   **不得**用偏好改写快照里已经加载的数据排序（见 useModPartDiscovery 的恢复分支）。
 */
import { isModPartSort, type ModPartSort } from "@/lib/api";

export const MODPART_SORT_PREF_KEY = "lemo.modparts.sort.v1";

/** localStorage 原始值 → 合法排序；非法/空 → null（= 没有偏好） */
export function parseModPartSortPreference(raw: string | null): ModPartSort | null {
  if (!raw) return null;
  const value = raw.trim();
  return isModPartSort(value) ? value : null;
}

export function readModPartSortPreference(): ModPartSort | null {
  if (typeof window === "undefined") return null;
  try {
    return parseModPartSortPreference(window.localStorage.getItem(MODPART_SORT_PREF_KEY));
  } catch {
    return null;
  }
}

/** 只写合法枚举；写失败（隐私模式 / 配额满）静默放弃，不影响本次浏览 */
export function writeModPartSortPreference(sort: ModPartSort): void {
  if (!isModPartSort(sort)) return;
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(MODPART_SORT_PREF_KEY, sort);
  } catch {
    /* 同上 */
  }
}

/**
 * 首屏排序优先级（纯函数，单测锁契约）：
 * 合法快照 > 合法偏好 > 默认综合。快照的排序来自"离开时真正加载过的那组结果"，
 * 优先级必须高于本地偏好，否则会拿偏好去解释一份按别的排序取回的数据。
 */
export function resolveInitialSort(
  snapshotSort: ModPartSort | null | undefined,
  preference: ModPartSort | null | undefined
): ModPartSort {
  if (isModPartSort(snapshotSort)) return snapshotSort;
  if (isModPartSort(preference)) return preference;
  return "comprehensive";
}
