import { storageKeys } from "./config";
import type { Visit } from "@lemo/model-library/discovery";
export * from "@lemo/model-library/discovery";

export const defaults = { interest: 100, heat: 100, freshness: 100, explore: 10 };
export type Tuning = typeof defaults;
export const tuningKey = "lemo.discovery.tuning.v1";

export function tuning(): Tuning {
  if (process.env.NODE_ENV !== "development") return defaults;
  try {
    const value = JSON.parse(sessionStorage.getItem(tuningKey) || "null");
    if (value && (Object.keys(defaults) as (keyof Tuning)[]).every(key =>
      Number.isInteger(value[key]) && value[key] >= 0 && value[key] <= (key === "explore" ? 40 : 200))) return value;
  } catch { /* 禁用存储时沿用默认值 */ }
  return defaults;
}

export function visitKey(owner: string | null) {
  return "lemo.discovery.views.v1." + (owner ? "user."+owner : "guest");
}
export function visitsFor(owner: string | null): Visit[] {
  try {
    const data = JSON.parse(localStorage.getItem(visitKey(owner)) || "[]");
    if (!Array.isArray(data)) return [];
    return data.slice(0, 100).filter((v: Visit) => v && typeof v.id === "string" && Number.isFinite(v.at)
      && Array.isArray(v.keys) && v.keys.length <= 10 && v.keys.every(k => typeof k === "string"));
  } catch { return []; }
}

export function savesSearches() {
  try {
    return window.localStorage.getItem(storageKeys.searchPaused) !== "1";
  } catch {
    return false;
  }
}
