// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import MobileExperience from "@/components/ui/MobileExperience";

vi.mock("@/components/ui/NetworkStatus", () => ({ default: () => null }));
vi.mock("@/lib/nativePush", () => ({ androidBridge: () => null }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

it.each([true, false])("页顶触摸仅在原生下拉无法由样式关闭时阻塞，样式支持 %s", supported => {
  document.body.innerHTML = '<main class="lm-main"></main><nav class="lm-bottomnav"></nav>';
  vi.stubGlobal("CSS", { supports: () => supported });
  vi.spyOn(window, "matchMedia").mockImplementation(query => ({
    matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }) as unknown as MediaQueryList);
  const main = document.querySelector("main")!;
  const listen = vi.spyOn(main, "addEventListener");
  const view = render(createElement(MobileExperience, { pathname: "/" }));
  const moves = () => listen.mock.calls.filter(([type]) => type === "touchmove");
  expect(moves().at(-1)?.[2]).toMatchObject({ passive: supported });
  view.rerender(createElement(MobileExperience, { pathname: "/cabinet" }));
  expect(moves().at(-1)?.[2]).toMatchObject({ passive: true });
});
