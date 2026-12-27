// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CabinetKitPicker } from "@/features/cabinet/CabinetKitPicker";
import { useCabinetKitState } from "@/features/modparts/KitMarket";
import type { OwnedModel } from "@/lib/types";

const api = vi.hoisted(() => ({
  uid: "a",
  cabinetKitReferences: vi.fn(),
  bindCabinetKit: vi.fn(),
}));
vi.mock("@/features/auth/useAuth", () => ({ useAuth: () => ({ user: { id: api.uid } }) }));
vi.mock("@/lib/api/cabinet", () => api);
vi.mock("@/lib/api/modparts/kitSearch", () => ({ kitsByIds: async () => [{ id: "kit-a", name: "试作机" }] }));
vi.mock("@/features/modparts/KitSelector", () => ({ default: () => null }));

const key = (uid: string) => "lemo.cabinet.kits.v1." + uid;
afterEach(() => {
  cleanup();
  localStorage.removeItem(key("a"));
  localStorage.removeItem(key("b"));
  api.uid = "a";
  vi.resetAllMocks();
});

it("切号后忽略原账号晚到的关联，只显示现有藏品，并以云端关联为准", async () => {
  localStorage.setItem(key("a"), JSON.stringify([["same", "kit-a"]]));
  localStorage.setItem(key("b"), JSON.stringify([["same", "kit-b"], ["other", "old"], ["removed", "gone"]]));
  let finish!: (rows: { id: string }[]) => void;
  api.cabinetKitReferences.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }))
    .mockResolvedValueOnce([{ id: "same" }, { id: "other", kitId: "cloud" }]);
  const { result, rerender } = renderHook(useCabinetKitState);
  api.uid = "b";
  rerender();
  expect(result.current.ready).toBe(false);
  expect(result.current.ids.size).toBe(0);
  await waitFor(() => expect(result.current.ready).toBe(true));
  await act(async () => { finish([{ id: "same" }]); });
  expect(result.current.ids).toEqual(new Set(["kit-b", "cloud"]));
});

it("关联失败保留旧映射，重试成功只清理本人这件藏品", async () => {
  const model = { id: "same", ownerId: "a" } as OwnedModel;
  const mine = JSON.stringify([["same", "kit-a"], ["other", "keep"]]);
  const theirs = JSON.stringify([["same", "kit-b"]]);
  localStorage.setItem(key("a"), mine);
  localStorage.setItem(key("b"), theirs);
  api.cabinetKitReferences.mockResolvedValue([model]);
  api.bindCabinetKit.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ ...model, kitId: "kit-a" });
  const onUpdated = vi.fn();
  render(<CabinetKitPicker model={model} onUpdated={onUpdated} />);
  fireEvent.click(screen.getByText("确认原本机关联"));
  await screen.findByRole("alert");
  expect(api.bindCabinetKit).toHaveBeenCalledTimes(1);
  expect(onUpdated).not.toHaveBeenCalled();
  expect(localStorage.getItem(key("a"))).toBe(mine);
  fireEvent.click(screen.getByText("确认原本机关联"));
  await waitFor(() => expect(onUpdated).toHaveBeenCalledTimes(1));
  expect(onUpdated).toHaveBeenCalledWith({ ...model, kitId: "kit-a" });
  expect(localStorage.getItem(key("a"))).toBe(JSON.stringify([["other", "keep"]]));
  expect(localStorage.getItem(key("b"))).toBe(theirs);
});
