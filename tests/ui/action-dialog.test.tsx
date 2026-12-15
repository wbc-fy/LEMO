// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { confirmAction, requestText } from "@/components/ui/ActionDialog";
import ActionDialogHost from "@/components/ui/ActionDialogHost";
import Sheet from "@/components/ui/Sheet";
import { sessionUserId } from "@/lib/pocketbase";

vi.mock("next/navigation", () => ({ usePathname: () => "/me" }));
vi.mock("@/lib/pocketbase", () => ({ sessionUserId: vi.fn(() => "owner") }));
afterEach(cleanup);

it("抽屉内切换，取消后保留输入，同时只处理一项操作", async () => {
  render(<><ActionDialogHost /><Sheet open title="编辑" onClose={vi.fn()}><input defaultValue="未保存" /></Sheet></>);
  let answer!: Promise<boolean>;
  act(() => { answer = confirmAction("删除", "不可恢复"); });
  expect(screen.getAllByRole("dialog")).toHaveLength(1);
  expect(await confirmAction("重复", "忽略")).toBe(false);
  fireEvent.click(screen.getByText("取消"));
  expect(await answer).toBe(false);
  expect(screen.getByRole("textbox")).toBe(screen.getByDisplayValue("未保存"));
});

it("校验邮箱并去除空格", async () => {
  render(<ActionDialogHost />);
  let answer!: Promise<string | null>;
  act(() => { answer = requestText({ title: "验证", message: "填写邮箱", action: "发送", field: "注册邮箱" }); });
  const input = screen.getByRole("textbox");
  fireEvent.change(input, { target: { value: "invalid" } });
  expect(screen.getByText("发送").hasAttribute("disabled")).toBe(true);
  fireEvent.change(input, { target: { value: " test@example.org " } });
  fireEvent.click(screen.getByText("发送"));
  expect(await answer).toBe("test@example.org");
});

it("确认后才放行，切换账号和卸载时取消", async () => {
  const { unmount } = render(<ActionDialogHost />);
  let answer!: Promise<boolean>;
  const open = () => act(() => { answer = confirmAction("删除", "不可恢复"); });
  open();
  fireEvent.click(screen.getByText("删除"));
  expect(await answer).toBe(true);
  open();
  vi.mocked(sessionUserId).mockReturnValue("other");
  fireEvent.click(screen.getByText("删除"));
  expect(await answer).toBe(false);
  open();
  unmount();
  expect(await answer).toBe(false);
});
