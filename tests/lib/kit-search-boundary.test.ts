// @vitest-environment happy-dom
import { expect, it } from "vitest";
import * as current from "@/lib/api/kits/search";
import * as legacy from "@/lib/api/modparts/kitSearch";
import { localCatalog } from "@/lib/api/kits/localCatalog";
import { localCatalog as legacyCatalog } from "@/lib/api/modparts/localCatalog";
import { clearSearches } from "@/lib/searchPrivacy";

it("旧改件入口复用同一份目录查询、缓存和模拟目录", () => {
  expect(Object.keys(legacy).sort()).toEqual(Object.keys(current).sort());
  for (const key of Object.keys(current) as (keyof typeof current)[]) expect(legacy[key]).toBe(current[key]);
  expect(legacyCatalog).toBe(localCatalog);
});

it("清除搜索仍识别旧存储键，保留用户草稿及无关会话", () => {
  const history = ["lemo.search.history.v1", "lemo.modparts.search.history.v1", "lemo.discovery.views.v1.test"];
  const session = ["lemo.search.state.v1", "lemo.modparts.discovery.test", "lemo.kits.firstPage.test"];
  try {
    for (const k of [...history, "draft"]) localStorage.setItem(k, "local");
    for (const k of [...session, "editing"]) sessionStorage.setItem(k, "session");
    clearSearches();
    for (const k of history) expect(localStorage.getItem(k)).toBeNull();
    for (const k of session) expect(sessionStorage.getItem(k)).toBeNull();
    expect(localStorage.getItem("draft")).toBe("local");
    expect(sessionStorage.getItem("editing")).toBe("session");
  } finally {
    for (const k of [...history, "draft"]) localStorage.removeItem(k);
    for (const k of [...session, "editing"]) sessionStorage.removeItem(k);
  }
});
