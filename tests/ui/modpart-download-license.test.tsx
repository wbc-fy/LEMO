// @vitest-environment happy-dom
/** R-09：display 无加工档时不得再展示“下载原始件（未加工）”；online 不显示下载。 */
import { cleanup, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api/modparts", () => ({
  fetchModMagnitudes: vi.fn(async () => ({ jump: "", download: "" })),
  fetchModPlayUrl: vi.fn(),
  reportModEvent: vi.fn(),
}));

const { ModPartDownload } = await import("../../src/features/modparts/ModPartActions");
const h = createElement;

afterEach(cleanup);

describe("ModPartDownload 授权档展示", () => {
  it("display + 无 processed → 禁用「展示档暂不可下载」", () => {
    render(h(ModPartDownload, { partId: "p1", license: "display", processedKey: "" }));
    const btn = screen.getByRole("button", { name: "展示档暂不可下载" }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(screen.queryByText(/下载原始件/)).toBeNull();
  });

  it("display + 有 processed → 可下载展示档", () => {
    render(h(ModPartDownload, { partId: "p1", license: "display", processedKey: "x.processed.v1.glb" }));
    const btn = screen.getByRole("button", { name: "下载展示档" }) as HTMLButtonElement;
    expect(btn.disabled).toBe(false);
  });

  it("online → 不渲染下载按钮", () => {
    const { container } = render(h(ModPartDownload, { partId: "p1", license: "online" }));
    expect(container.querySelector("button")).toBeNull();
  });

  it("original → 下载原始档", () => {
    render(h(ModPartDownload, { partId: "p1", license: "original" }));
    expect(screen.getByRole("button", { name: "下载原始档" })).toBeTruthy();
  });
});
