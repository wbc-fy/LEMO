// @vitest-environment happy-dom
/**
 * 渲染层 owner 校验（V3.1.2）：即使 hook 因为任何原因交来了别人的行/记录，
 * 渲染边界也必须再按当前会话 myId 过滤——私密数据不跨会话出现在屏上。
 */
import { cleanup, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import BlocksLoader from "../../src/features/blocks/BlocksLoader";
import ReportsLoader from "../../src/features/reports/ReportsLoader";
import ReportDetailSheet from "../../src/features/reports/ReportDetailSheet";
import type { BlockEntry, ReportRecord, User } from "../../src/lib/types";

const h = createElement;

const user = (id: string, name: string): User => ({ id, name, handle: "h_" + id } as unknown as User);

const block = (id: string, blockerId: string, name: string): BlockEntry => ({
  id,
  blockerId,
  blockedId: "peer_" + id,
  user: user("peer_" + id, name),
});

const report = (id: string, reporterId: string, detail: string): ReportRecord =>
  ({
    id,
    targetKind: "post",
    targetId: "p_" + id,
    postId: "p_" + id,
    reason: "other",
    detail,
    reporterId,
    status: "pending",
  }) as ReportRecord;

describe("BlocksLoader 渲染层 owner 过滤", () => {
  it("只渲染 blockerId === 当前会话 的行", () => {
    render(
      h(BlocksLoader, {
        status: "ready",
        items: [block("1", "u_a", "A的目标"), block("2", "u_b", "B的目标")],
        busyId: null,
        ownerId: "u_b",
        onRetry: () => {},
        onUnblock: () => {},
      }),
    );
    expect(screen.queryByText("A的目标")).toBeNull();
    expect(screen.getByText("B的目标")).not.toBeNull();
  });

  it("ownerId 为空（已登出）时不渲染任何行", () => {
    render(
      h(BlocksLoader, {
        status: "ready",
        items: [block("1", "u_a", "A的目标")],
        busyId: null,
        ownerId: null,
        onRetry: () => {},
        onUnblock: () => {},
      }),
    );
    expect(screen.queryByText("A的目标")).toBeNull();
    expect(screen.getByText("还没有拉黑任何人")).not.toBeNull();
  });
});

describe("ReportsLoader 渲染层 owner 过滤", () => {
  it("只把 reporterId === 当前会话 的记录交给列表", () => {
    const onOpen = vi.fn();
    render(
      h(ReportsLoader, {
        status: "ready",
        items: [report("r1", "u_a", "A的说明"), report("r2", "u_b", "B的说明")],
        filter: "all",
        ownerId: "u_b",
        onRetry: () => {},
        onOpen,
      }),
    );
    expect(screen.getAllByRole("button", { name: /查看举报详情/ }).length).toBe(1);
  });

  it("ownerId 为空（已登出）时渲染空态", () => {
    render(
      h(ReportsLoader, {
        status: "ready",
        items: [report("r1", "u_a", "A的说明")],
        filter: "all",
        ownerId: null,
        onRetry: () => {},
        onOpen: () => {},
      }),
    );
    expect(screen.queryByRole("button", { name: /查看举报详情/ })).toBeNull();
  });
});

describe("ReportDetailSheet 渲染层 owner 校验", () => {
  it("记录不属于当前会话 → 不渲染详情内容", () => {
    render(
      h(ReportDetailSheet, {
        report: report("r1", "u_a", "A的举报补充说明"),
        ownerId: "u_b",
        onClose: () => {},
      }),
    );
    expect(screen.queryByText("A的举报补充说明")).toBeNull();
  });

  it("记录属于当前会话 → 正常渲染详情", () => {
    render(
      h(ReportDetailSheet, {
        report: report("r1", "u_a", "A的举报补充说明"),
        ownerId: "u_a",
        onClose: () => {},
      }),
    );
    expect(screen.getByText("A的举报补充说明")).not.toBeNull();
  });
});

afterEach(() => {
  cleanup();
});
