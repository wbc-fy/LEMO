// @vitest-environment happy-dom
import { act, createElement, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import useBuildSession from "@/features/build/useBuildSession";
import type { BuildModelDetail, BuildSessionState } from "@/lib/types";

const api = vi.hoisted(() => ({
  owner: "alice", read: vi.fn<() => BuildSessionState>(), save: vi.fn(),
}));
vi.mock("@/lib/pocketbase", () => ({ sessionUserId: () => api.owner }));
vi.mock("@/lib/api", () => ({ loadBuildSession: api.read, saveBuildSession: api.save }));
vi.mock("@/lib/api/core/session", () => ({ refreshBuildSessions: vi.fn() }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ show: vi.fn() }) }));
vi.mock("@/components/ui/ActionDialog", () => ({ confirmAction: async () => true }));
vi.mock("@/features/build/workbenchStore", () => ({ useWorkbenchView: { getState: () => ({ reset: vi.fn() }) } }));

it("工作台首次恢复和迟到的远端重置均不自动回写，仅本人编辑才保存", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const root = createRoot(document.createElement("div"));
  const model = {
    id: "kit", parts: [{id:"a"}], runners: [],
    steps: Array.from({ length: 12 }, (_, i) => ({ id: "step" + i, partIds: [] })),
  } as unknown as BuildModelDetail;
  const initial: BuildSessionState = {
    modelId: "kit", stepIndex: 2, updatedAt: "2026-01-01T00:00:00.000Z", mode: "quick", speed: 1,
  };
  api.read.mockReturnValue(initial);
  let work!: ReturnType<typeof useBuildSession>;
  function View() {
    work = useBuildSession(model);
    return String(work.stepIndex);
  }
  try {
    await act(async () => { root.render(createElement(StrictMode, null, createElement(View))); });
    expect(work.stepIndex).toBe(2);
    for (const [stepIndex, day] of [[9, 2], [0, 3]]) {
      api.read.mockReturnValue({ ...initial, stepIndex, updatedAt: `2026-01-0${day}T00:00:00.000Z` });
      await act(async () => { window.dispatchEvent(new Event("lemo:build-sessions")); });
      expect(work.stepIndex).toBe(stepIndex);
    }
    expect(api.save).not.toHaveBeenCalled();
    await act(async () => { work.nextStep(); });
    expect(api.save).toHaveBeenCalledWith(expect.objectContaining({ stepIndex: 1 }), "alice");
    await act(async () => { await work.resetProgress(); });
    expect(api.save).toHaveBeenCalledWith(expect.objectContaining({ stepIndex: 0 }), "alice");
    api.owner = "bob";
    await act(async () => { work.nextStep(); });
    expect(api.save).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
