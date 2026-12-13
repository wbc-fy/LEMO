// @vitest-environment happy-dom
/**
 * SearchInput 公共组件回归（Batch 02C 起新增 onSubmit 可选能力）。
 *
 * 该组件被首页、搜索页、我的笔记/收藏/作品、展柜、设计师索引、管理后台等 10+ 处复用：
 * 新增能力必须是**可选的**，且不能破坏既有的清空/无障碍/回车行为。
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import SearchInput from "../../src/components/ui/SearchInput";

const h = createElement;

afterEach(cleanup);

function setup(overrides: { value?: string; onSubmit?: (v: string) => void } = {}) {
  const onChange = vi.fn();
  const onSubmit = overrides.onSubmit ?? vi.fn();
  const value = overrides.value ?? "";
  const utils = render(
    h(SearchInput, {
      value,
      onChange,
      onSubmit,
      ariaLabel: "搜索改件作品",
      placeholder: "搜索改件、设计师、模型",
    })
  );
  const input = screen.getByRole("searchbox") as HTMLInputElement;
  return { ...utils, input, onChange, onSubmit };
}

describe("SearchInput 公共组件", () => {
  it("保持无障碍名与占位符；空值时没有清空按钮", () => {
    const { container, input } = setup();
    expect(input.getAttribute("placeholder")).toBe("搜索改件、设计师、模型");
    expect(container.querySelector(".lm-sr-only")?.textContent).toBe("搜索改件作品");
    expect(screen.queryByRole("button", { name: "清空搜索" })).toBeNull();
  });

  it("输入变化透传 onChange；有值时清空按钮可访问并清空输入", () => {
    const { input, onChange } = setup({ value: "机娘" });
    fireEvent.change(input, { target: { value: "机娘 肩甲" } });
    expect(onChange).toHaveBeenCalledWith("机娘 肩甲");

    const clear = screen.getByRole("button", { name: "清空搜索" });
    fireEvent.click(clear);
    expect(onChange).toHaveBeenLastCalledWith("");
  });

  it("清空后把焦点交回输入框（不可见按钮卸载也不会丢焦点）", () => {
    const { input, onChange } = setup({ value: "机娘" });
    input.focus();
    fireEvent.click(screen.getByRole("button", { name: "清空搜索" }));
    expect(onChange).toHaveBeenLastCalledWith("");
    expect(document.activeElement).toBe(input);
  });

  it("回车 = 显式提交：onSubmit 收到当前值并收起键盘焦点", () => {
    const { input, onSubmit } = setup({ value: "机娘" });
    input.focus();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith("机娘");
    expect(document.activeElement).not.toBe(input);
  });

  it("输入法组合中的回车不算提交（不记录半截关键词）", () => {
    const { input, onSubmit } = setup({ value: "ji" });
    input.focus();
    const composing = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    Object.defineProperty(composing, "isComposing", { value: true });
    fireEvent(input, composing);
    expect(onSubmit).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(input);
  });

  it("不传 onSubmit 时回车仍是既有行为（只收起焦点，不抛错）", () => {
    const onChange = vi.fn();
    render(h(SearchInput, { value: "老调用方", onChange, ariaLabel: "搜索" }));
    const input = screen.getByRole("searchbox") as HTMLInputElement;
    input.focus();
    expect(() => fireEvent.keyDown(input, { key: "Enter" })).not.toThrow();
    expect(document.activeElement).not.toBe(input);
  });
});
