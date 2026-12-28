// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ToastProvider, useToast } from "@/components/ui/Toast";

afterEach(cleanup);

it("显示和移除提示时不重绘只订阅 show 的页面", async () => {
  const renderCount = vi.fn();
  const retry = vi.fn();
  function Page() {
    renderCount();
    const { show } = useToast();
    return <button onClick={() => show("请稍后再试", "error", retry)}>测试提示</button>;
  }
  render(<ToastProvider><Page /></ToastProvider>);
  const initial = renderCount.mock.calls.length;
  fireEvent.click(screen.getByText("测试提示"));
  fireEvent.click(await screen.findByText("重试"));
  expect(retry).toHaveBeenCalledOnce();
  expect(renderCount).toHaveBeenCalledTimes(initial);
});
