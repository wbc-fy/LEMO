// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { sessionKeys } from "@lemo/assembly/sessions";
import { buildConfig } from "@/lib/config";
import BuildRecovery from "@/features/build/BuildRecovery";

const api = vi.hoisted(() => ({ owner: "alice", queue: vi.fn(() => true), show: vi.fn() }));
vi.mock("@/lib/pocketbase", () => ({ sessionUserId: () => api.owner }));
vi.mock("@/features/build/favorites", () => ({ useBuildOwner: () => api.owner }));
vi.mock("@/lib/api/core/session", () => ({ queueBuildSession: api.queue }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ show: api.show }) }));
vi.mock("@/components/ui/Sheet", () => ({ default: ({ children }: { children: ReactNode }) => <div>{children}</div> }));

it("重开工作台后本人可选择取消或确认，切号和旧弹窗不能恢复", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  const root = createRoot(host);
  const pause = vi.fn();
  const render = () => act(async () => {
    root.render(<BuildRecovery key={api.owner} modelId="kit" steps={Array.from({length:10},(_,i)=>({id:String(i)}))} onPause={pause}>已保存</BuildRecovery>);
  });
  const click = (name: string) => act(async () => {
    Array.from(host.querySelectorAll("button")).find(button => button.textContent === name)!.click();
  });
  const file = sessionKeys("alice", buildConfig).file("kit");
  const state = { modelId: "kit", stepIndex: 5, updatedAt: "2027-04-01T00:00:00Z" };
  localStorage.setItem(file, JSON.stringify(state));
  localStorage.setItem(file + ":conflict", JSON.stringify({ ...state, stepIndex: 2 }));
  try {
    await render();
    await click("恢复副本");
    expect(pause).toHaveBeenCalledOnce();
    expect(host.textContent).toContain("已完成 2 步");
    await click("取消");
    expect(api.queue).not.toHaveBeenCalled();
    await click("恢复副本");
    api.owner = "bob";
    await click("确认恢复");
    expect(api.show).toHaveBeenCalledWith(expect.stringContaining("已变化"), "error");
    await render();
    expect(host.textContent).toBe("已保存");
    expect(api.queue).not.toHaveBeenCalled();
    api.owner = "alice";
    await render();
    await click("恢复副本");
    await click("确认恢复");
    expect(api.queue).toHaveBeenCalledOnce();
    expect(JSON.parse(localStorage.getItem(file)!).stepIndex).toBe(2);
    expect(host.textContent).toBe("已保存");
    localStorage.setItem(file + ":conflict", JSON.stringify({ ...state, previous: [{ ...state, stepIndex: 1 }] }));
    await act(async () => { window.dispatchEvent(new Event("storage")); });
    await click("恢复副本");
    await click("下一份");
    expect(host.textContent).toContain("已完成 1 步");
    await click("确认恢复");
    expect(JSON.parse(localStorage.getItem(file)!).stepIndex).toBe(1);
    expect(JSON.parse(localStorage.getItem(file + ":conflict")!).stepIndex).toBe(5);
    expect(host.textContent).toContain("恢复副本");
  } finally {
    await act(async () => root.unmount());
    localStorage.clear();
    vi.unstubAllGlobals();
  }
});
