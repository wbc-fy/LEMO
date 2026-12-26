// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { restoreKitPosition } from "@/features/kits/kitPosition";

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

it("列表补价后保持原卡片位置，用户滚动后不再纠正", () => {
  let resize!: () => void;
  let frame!: FrameRequestCallback;
  const disconnect = vi.fn();
  vi.stubGlobal("ResizeObserver", class {
    constructor(cb: () => void) { resize = cb; }
    observe() {}
    disconnect = disconnect;
  });
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => { frame = cb; return 1; });
  const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const grid = document.createElement("div");
  grid.innerHTML = '<a class="lm-library-open" href="/kits/model"></a>';
  document.body.append(grid);
  const link = grid.querySelector("a")!;
  let top = 800;
  vi.spyOn(link, "getBoundingClientRect").mockImplementation(() => ({ top } as DOMRect));
  const stop = restoreKitPosition(grid, { y: 900, anchor: { href: link.href, top: 200 } }, vi.fn());
  frame(0);
  expect(scroll).toHaveBeenLastCalledWith({ top: 600, behavior: "instant" });
  top += 300;
  resize();
  frame(1);
  expect(scroll).toHaveBeenLastCalledWith({ top: 900, behavior: "instant" });
  window.dispatchEvent(new Event("touchstart"));
  expect(disconnect).toHaveBeenCalledOnce();
  stop();
});
