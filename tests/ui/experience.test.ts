// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { conserveData, preferences, setPreference, watchPreferences } from "../../src/lib/experience";
import { clearDiagnostics, diagnosticReport, monitorPage } from "../../src/lib/diagnostics";
import { preloadPhotoTiers } from "../../src/lib/image";
import { previousHome, rememberHome } from "../../src/features/feed/homeReturn";

const owner = vi.hoisted(() => ({ id: "a" }));
vi.mock("@/lib/pocketbase", () => ({ persistedUserId: () => owner.id }));
afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("设置同步且损坏的存储不能开启诊断", () => {
  localStorage.setItem("lemo.experience.v1", '{"diagnostics":"true"}');
  expect(preferences().diagnostics).toBe(false);
  const sync = vi.fn();
  const stop = watchPreferences(sync);
  setPreference("continuous", false);
  expect(preferences().continuous).toBe(false);
  expect(sync).toHaveBeenCalledTimes(2);
  stop();
  setPreference("continuous", true);
  expect(sync).toHaveBeenCalledTimes(2);
});

it("去重展示图，省流和慢网不预取", () => {
  const seen: string[] = [];
  vi.stubGlobal("Image", class { set src(url: string) { seen.push(url); } });
  preloadPhotoTiers(["a", "a", undefined]);
  setPreference("saver", true);
  preloadPhotoTiers(["b"]);
  setPreference("saver", false);
  vi.stubGlobal("navigator", { connection: { effectiveType: "2g" } });
  expect(conserveData()).toBe(true);
  preloadPhotoTiers(["c"]);
  expect(seen).toEqual(["a"]);
});

it("仅在开启期间累计异常次数，报告不含异常详情，清空与停止生效", () => {
  expect(diagnosticReport()).toBe("");
  setPreference("diagnostics", true);
  const stop = monitorPage();
  window.dispatchEvent(new ErrorEvent("error", { message: "private token" }));
  window.dispatchEvent(new Event("unhandledrejection"));
  expect(diagnosticReport()).toContain("脚本异常 1 次");
  expect(diagnosticReport()).toContain("异步异常 1 次");
  expect(diagnosticReport()).not.toContain("private");
  clearDiagnostics();
  expect(diagnosticReport()).toContain("脚本异常 0 次");
  stop();
  window.dispatchEvent(new Event("unhandledrejection"));
  expect(diagnosticReport()).toContain("异步异常 0 次");
});

it("首页记忆按账号隔离、半小时过期", () => {
  vi.useFakeTimers();
  rememberHome("following", "机甲", 360);
  expect(previousHome()).toMatchObject({ tab: "following", category: "机甲", y: 360 });
  owner.id = "b";
  expect(previousHome()).toBeUndefined();
  rememberHome("plaza", "", 20);
  vi.advanceTimersByTime(1800001);
  expect(previousHome()).toBeUndefined();
});

it("滚动时统计绘制间隔，失去可见性和关闭诊断后停止取样", () => {
  setPreference("diagnostics", true);
  const frames = new Map<number, FrameRequestCallback>();
  let next = 0;
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => {
    frames.set(++next, fn);
    return next;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  const tick = (now: number) => {
    const fn = frames.get(next)!;
    frames.delete(next);
    fn(now);
  };
  const stop = monitorPage();
  expect(frames.size).toBe(0);
  window.dispatchEvent(new Event("scroll"));
  window.dispatchEvent(new Event("scroll"));
  expect(frames.size).toBe(1);
  const start = performance.now();
  tick(start);
  tick(start + 16);
  tick(start + 80);
  expect(diagnosticReport()).toContain("1 / 2");
  expect(diagnosticReport()).toContain("64 ms");
  document.dispatchEvent(new Event("visibilitychange"));
  expect(frames.size).toBe(0);
  window.dispatchEvent(new Event("scroll"));
  stop();
  window.dispatchEvent(new Event("scroll"));
  expect(frames.size).toBe(0);
  expect(diagnosticReport()).toContain("0 / 0");
});
