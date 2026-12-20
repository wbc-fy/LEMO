// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SmsVerification } from "@/features/auth/SmsVerification";

const send = vi.hoisted(() => vi.fn());
vi.mock("@/lib/pocketbase", () => ({ pb: () => ({ send }) }));
vi.mock("@/components/ui/Turnstile", () => ({ default: () => null }));
afterEach(() => { cleanup(); send.mockReset(); });

it.each([true, false])("撤回同意后迟到的发送结果不得回写注册信息或重置新验证，成功=%s", async ok => {
  let finish!: () => void;
  const pending = new Promise<void>((resolve, reject) => {
    finish = () => ok ? resolve() : reject(new Error("模拟失败"));
  });
  send.mockResolvedValueOnce({ enabled: true, bound: false }).mockReturnValueOnce(pending);
  const register = { token: "fixture", reset: vi.fn(), change: vi.fn() };
  const view = render(<SmsVerification register={register} />);
  fireEvent.change(await screen.findByLabelText("中国大陆手机号"), { target: { value: "13800000000" } });
  fireEvent.click(screen.getByText("获取短信验证码"));
  expect(send).toHaveBeenCalledTimes(2);
  view.unmount();
  register.change.mockClear();
  await act(async () => { finish(); });
  expect(register.change).not.toHaveBeenCalled();
  expect(register.reset).not.toHaveBeenCalled();
});
