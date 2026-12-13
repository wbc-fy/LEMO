// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import FitResults from "../../src/features/modparts/FitResults";
import { FitFields } from "../../src/features/modparts/FitFields";
import { fitDeclarationForm, emptyDeclaration } from "../../src/lib/formSchemas";

const send = vi.hoisted(() => vi.fn());
vi.mock("../../src/lib/pocketbase", () => ({ pb: () => ({ send }) }));

const partId = "a".repeat(15);
const kitId = "b".repeat(15);
const item = {
  partId, kitId, title: "测试改件", author: "作者", handle: "tester", name: "测试套件",
  claim: "confirmed", evidence: "图一", conditions: "", status: "unverified", test: null,
};
afterEach(() => { cleanup(); send.mockReset(); });

describe("适配声明与公开查询", () => {
  it("无证据无法提交肯定声明，有条件必须填写安装条件", () => {
    expect(fitDeclarationForm.safeParse(emptyDeclaration).success).toBe(true);
    expect(fitDeclarationForm.safeParse({ ...item, evidence: " " }).success).toBe(false);
    expect(fitDeclarationForm.safeParse({ ...item, claim: "conditional" }).success).toBe(false);
    expect(fitDeclarationForm.safeParse({ ...item, claim: "conditional", conditions: "仅初版" }).success).toBe(true);
    const onChange = vi.fn();
    render(createElement(FitFields, { kit: { name: item.name, id: kitId }, value: emptyDeclaration, locked: false, onChange }));
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "conditional" } });
    expect(onChange).toHaveBeenCalledWith({ ...emptyDeclaration, claim: "conditional" });
  });

  it("自报适配保留出处与未确认提示，不显示已确认，切换到机体反查", async () => {
    send.mockResolvedValue({ items: [item], hasMore: false });
    const { container } = render(await FitResults({ partId, page: 1 }));
    expect(container.textContent).toContain("未确认");
    expect(container.textContent).toContain("自报适配");
    expect(container.textContent).toContain("图一");
    expect(container.textContent).not.toContain("已确认");
    expect(screen.getByRole("link", { name: /测试套件/ }).getAttribute("href")).toBe("/kits/" + kitId + "/fits");
    expect(send).toHaveBeenCalledWith("/api/lemo/part-fits/query", expect.objectContaining({
      cache: "no-store", body: { partId, page: 1 },
    }));
  });

  it("反查显示实测主体、日期及来源，关联作品与设计师", async () => {
    send.mockResolvedValue({ items: [{ ...item, status: "confirmed",
      test: { by: "测试员", date: "2026-12-10", evidence: "记录一" } }], hasMore: false });
    const { container } = render(await FitResults({ kitId, page: 1 }));
    expect(container.textContent).toContain("已确认");
    expect(container.textContent).toContain("测试员 · 2026-12-10");
    expect(container.textContent).toContain("记录一");
    expect(screen.getByRole("link", { name: /测试改件/ }).getAttribute("href")).toBe("/mod-parts/" + partId);
    expect(screen.getByRole("link", { name: "作者" }).getAttribute("href")).toBe("/u/tester");
  });

  it.each([{ status: "confirmed" }, { status: "conditional", claim: "conditional" }, { partId: kitId }])(
    "接口缺失实测、条件或命中错误作品时关闭结论 %j", async (changes) => {
      send.mockResolvedValue({ items: [{ ...item, ...changes }], hasMore: false });
      const { container } = render(await FitResults({ partId, page: 1 }));
      expect(container.textContent).toContain("不能确认适配");
      expect(container.textContent).not.toContain("图一");
    });
});
