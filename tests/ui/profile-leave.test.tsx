// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import ProfileEditPage from "@/app/me/edit/page";
import ActionDialogHost from "@/components/ui/ActionDialogHost";

const router = vi.hoisted(() => ({ back: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => "/me/edit", useRouter: () => router }));
vi.mock("@/features/auth/useAuth", () => ({
  useAuth: () => ({ ready: true, isRemote: true, user: { id: "owner", name: "原昵称", handle: "model" } }),
}));
vi.mock("@/lib/api", () => ({}));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it("编辑资料连续返回只询问一次，取消保留昵称，确认才离开", async () => {
  history.replaceState({}, "", "/me");
  history.pushState({}, "", "/me/edit");
  const go = vi.spyOn(history, "go").mockImplementation(() => {});
  const { container } = render(<><ActionDialogHost /><ProfileEditPage /></>);
  const name = container.querySelector<HTMLInputElement>("#pf-name")!;
  fireEvent.change(name, { target: { value: "新昵称" } });
  await waitFor(() => expect(history.state?.lemoProfileEditPending).toBe(true));
  const pop = () => act(() => {
    history.replaceState({}, "", "/me/edit");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  fireEvent.click(screen.getByLabelText("返回上一页"));
  await waitFor(() => expect(router.back).toHaveBeenCalledOnce());
  pop();
  pop();
  expect(screen.getAllByRole("dialog")).toHaveLength(1);
  fireEvent.click(screen.getByText("取消"));
  expect(name.value).toBe("新昵称");
  expect(go).not.toHaveBeenCalled();
  pop();
  fireEvent.click(screen.getByText("放弃修改"));
  await waitFor(() => expect(go).toHaveBeenCalledWith(-2));
});
