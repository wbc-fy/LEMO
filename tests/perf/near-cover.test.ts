// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { watchNearCover } from "@/features/kits/watchNearCover";

afterEach(() => { vi.unstubAllGlobals(); });

it("百张封面共用观察器，按需加载，卸载后忽略过期通知", () => {
  const nodes = Array.from({ length: 100 }, () => document.createElement("span"));
  const show = vi.fn();
  const observers: Fake[] = [];
  class Fake {
    constructor(public notify: Function) { observers.push(this); }
    observe = vi.fn();
    unobserve = vi.fn();
    disconnect = vi.fn();
  }
  vi.stubGlobal("IntersectionObserver", Fake);
  const stops = nodes.map(node => watchNearCover(node, () => show(node)));
  expect(observers).toHaveLength(1);
  const first = observers[0];
  stops[1]?.();
  const entries = nodes.map((target, i) => ({ target, isIntersecting: i < 3 }));
  first.notify(entries, first);
  expect(show.mock.calls).toEqual([[nodes[0]], [nodes[2]]]);
  expect(first.unobserve).toHaveBeenCalledTimes(3);
  stops.forEach(stop => stop?.());
  expect(first.disconnect).toHaveBeenCalledTimes(1);
  const stop = watchNearCover(nodes[0], show);
  first.notify(entries, first);
  expect(show).toHaveBeenCalledTimes(2);
  stop?.();
});

it("旧浏览器不支持观察器时直接展示封面", () => {
  vi.stubGlobal("IntersectionObserver", undefined);
  const show = vi.fn();
  watchNearCover(document.createElement("span"), show);
  expect(show).toHaveBeenCalledOnce();
});
