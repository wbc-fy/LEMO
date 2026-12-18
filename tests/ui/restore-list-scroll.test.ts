// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { restoreListScroll } from "../../src/lib/restoreListScroll";

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function setup() {
  vi.useFakeTimers();
  const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const cancel = restoreListScroll(640);
  return { scroll, cancel };
}

it("离开列表后旧页面不能再改滚动位置", () => {
  const { scroll, cancel } = setup();
  cancel();
  vi.runAllTimers();
  expect(scroll).not.toHaveBeenCalled();
});

it("短页恢复失败时只补一次", () => {
  const { scroll } = setup();
  vi.runAllTimers();
  expect(scroll).toHaveBeenCalledTimes(1);
  expect(scroll).toHaveBeenCalledWith(0, 640);
});

it.each(["touchstart", "pointerdown", "keydown", "wheel"])("%s 后不抢回滚动位置", event => {
  const { scroll } = setup();
  vi.advanceTimersByTime(30);
  window.dispatchEvent(new Event(event));
  vi.runAllTimers();
  expect(scroll).not.toHaveBeenCalled();
});
