// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SmsVerification } from "@/features/auth/SmsVerification";

const send = vi.hoisted(() => vi.fn());
vi.mock("@/lib/pocketbase", () => ({ pb: () => ({ send }) }));
vi.mock("@/components/ui/Turnstile", () => ({ default: ({ onToken }: { onToken: (s: string) => void }) => <button onClick={() => onToken("mock")}>模拟人机验证</button> }));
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

it.each([true, false])("仅发送成功后显示真实签名，改号清除提示，注册=%s", async registration => {
  send.mockResolvedValueOnce({ enabled: true, bound: false })
    .mockRejectedValueOnce(new Error("模拟失败"))
    .mockResolvedValueOnce({ ok: true, signName: "恒创联众科技" });
  const register = { token: "fixture", reset: vi.fn(), change: vi.fn() };
  render(<SmsVerification register={registration ? register : undefined} />);
  const phone = await screen.findByLabelText("中国大陆手机号");
  fireEvent.change(phone, { target: { value: "13800000000" } });
  if (!registration) fireEvent.click(screen.getByText("模拟人机验证"));
  const button = screen.getByText("获取短信验证码");
  fireEvent.click(button);
  await screen.findByRole("alert");
  expect(screen.queryByText(/注意查收/)).toBeNull();
  if (!registration) fireEvent.click(screen.getByText("模拟人机验证"));
  fireEvent.click(button);
  await screen.findByText("验证码已发送，请注意查收来自【恒创联众科技】的短信。");
  expect(send.mock.calls[2][1].body.bindAccount).toBe(!registration);
  fireEvent.change(phone, { target: { value: "13900000000" } });
  expect(screen.queryByText(/注意查收/)).toBeNull();
});
