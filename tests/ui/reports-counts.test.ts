// @vitest-environment happy-dom
/**
 * 举报统计的 owner 派生（V3.1.2 复审）：counts 与列表都只能来自当前会话的记录，
 * 混入其他账号的数据时统计不得跟着变大。
 */
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReportRecord } from "../../src/lib/types";

const mocks = vi.hoisted(() => ({
  auth: {
    user: { id: "u_a" } as { id: string } | null,
    loggedOut: false,
    ready: true,
    isLoggedIn: true,
    isRemote: true,
  },
  getMyReportsStrict: vi.fn(),
}));

vi.mock("@/features/auth/useAuth", () => ({ useAuth: () => mocks.auth }));
vi.mock("@/lib/api", () => ({ getMyReportsStrict: mocks.getMyReportsStrict }));

const useReports = (await import("../../src/features/reports/useReports")).default;
const h = createElement;

const report = (id: string, reporterId: string, status: "pending" | "resolved"): ReportRecord =>
  ({
    id,
    targetKind: "post",
    targetId: "p_" + id,
    postId: "p_" + id,
    reason: "other",
    reporterId,
    status,
  }) as ReportRecord;

function Probe() {
  const { status, counts, visible } = useReports();
  return h(
    "div",
    null,
    h("span", { "data-testid": "status" }, status),
    h("span", { "data-testid": "all" }, String(counts.all)),
    h("span", { "data-testid": "pending" }, String(counts.pending)),
    h("span", { "data-testid": "visible" }, visible.map((item) => item.id).join(",")),
  );
}

beforeEach(() => {
  mocks.auth.user = { id: "u_a" };
  mocks.getMyReportsStrict.mockReset();
});

afterEach(() => {
  cleanup();
});

describe("useReports 统计按 owner 派生", () => {
  it("混入他人举报时，counts 与列表只算当前账号的记录", async () => {
    mocks.getMyReportsStrict.mockResolvedValueOnce([
      report("mine1", "u_a", "pending"),
      report("mine2", "u_a", "resolved"),
      report("other1", "u_b", "pending"),
    ]);
    render(h(Probe));

    await waitFor(() => expect(screen.getByTestId("status").textContent).toBe("ready"));
    expect(screen.getByTestId("all").textContent).toBe("2");
    expect(screen.getByTestId("pending").textContent).toBe("1");
    expect(screen.getByTestId("visible").textContent).toBe("mine1,mine2");
  });

  it("登出（myId=null）时统计归零", async () => {
    mocks.auth.user = null;
    mocks.getMyReportsStrict.mockResolvedValueOnce([report("mine1", "u_a", "pending")]);
    render(h(Probe));

    await waitFor(() => expect(screen.getByTestId("status").textContent).toBe("login"));
    expect(screen.getByTestId("all").textContent).toBe("0");
    expect(screen.getByTestId("visible").textContent).toBe("");
  });
});
