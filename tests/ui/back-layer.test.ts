// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useBackLayer } from "@/components/ui/useBackLayer";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it("Esc 关闭后立即重开菜单，迟到的返回事件不关闭新菜单，下一次返回只关一层", async () => {
  history.replaceState({ marker: "list" }, "", "/kits");
  const back = vi.spyOn(history, "back").mockImplementation(() => {});
  const closePage = vi.fn();
  const closeMenu = vi.fn();
  const page = renderHook(() => useBackLayer(true, closePage));
  const parent = history.state;
  const menu = renderHook((open: boolean) => useBackLayer(open, closeMenu), { initialProps: true });
  menu.rerender(false);
  await Promise.resolve();
  expect(back).toHaveBeenCalledTimes(1);

  // history.back 已发出，浏览器还没派发 popstate。
  menu.rerender(true);
  const pop = (state: object) => act(() => {
    history.replaceState(state, "", "/kits");
    window.dispatchEvent(new PopStateEvent("popstate", { state }));
  });
  pop(parent);
  expect(closeMenu).not.toHaveBeenCalled();
  expect(history.state.lemoLayer).not.toBe(parent.lemoLayer);
  expect(history.state.marker).toBe("list");
  pop(parent);
  expect(closeMenu).toHaveBeenCalledTimes(1);
  expect(closePage).not.toHaveBeenCalled();
  menu.unmount();
  pop({ marker: "list" });
  expect(closePage).toHaveBeenCalledTimes(1);
  page.unmount();
  await Promise.resolve();
  expect(back).toHaveBeenCalledTimes(1);
});
