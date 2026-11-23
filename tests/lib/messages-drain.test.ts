/**
 * B5 审查修（P1）补拉纯函数回归：250 条积压不跳段 + 补拉期间到达新消息不漏。
 * 旧缺陷=页码与游标同时推进（第二轮取第 2 页直接读 201–250，跳过 101–200）。
 */
import { describe, expect, it } from "vitest";
import { drainBackfill, type MsgCursor } from "../../src/lib/api/messages";
import type { PrivateMessageRow } from "../../src/lib/types";

const row = (i: number): PrivateMessageRow => ({
  id: "m" + String(i).padStart(4, "0"),
  senderId: "u1",
  recipientId: "u2",
  text: "t" + i,
  read: false,
  deletedForSender: false,
  deletedForRecipient: false,
  created: `2026-11-23T00:00:00.${String(i).padStart(3, "0")}Z`,
});

function poolFetcher(pool: PrivateMessageRow[]) {
  const calls: MsgCursor[] = [];
  const fetchPage = async (c: MsgCursor) => {
    calls.push(c);
    return pool
      .filter((r) => r.created > c.created || (r.created === c.created && r.id > c.id))
      .sort((a, b) => (a.created === b.created ? a.id.localeCompare(b.id) : a.created.localeCompare(b.created)))
      .slice(0, 100) as unknown as Record<string, unknown>[];
  };
  return { fetchPage, calls };
}

const START: MsgCursor = { created: "2026-11-22T00:00:00.000Z", id: "x" };

describe("drainBackfill：积压不跳段", () => {
  it("250 条积压三批取齐、顺序连续、游标落在末行", async () => {
    const pool = Array.from({ length: 250 }, (_, i) => row(i + 1));
    const { fetchPage, calls } = poolFetcher(pool);
    const got: string[] = [];
    const end = await drainBackfill(fetchPage, START, (r) => got.push(r.id));
    expect(calls.length).toBe(3);
    expect(got.length).toBe(250);
    expect(got).toEqual(pool.map((r) => r.id));
    expect(end).toEqual({ created: pool[249].created, id: pool[249].id });
  });

  it("补拉期间到达的新消息（第二批后注入）不漏不重", async () => {
    const pool = Array.from({ length: 250 }, (_, i) => row(i + 1));
    const { fetchPage, calls } = poolFetcher(pool);
    const got: string[] = [];
    let injected = false;
    const end = await drainBackfill(
      async (c) => {
        const items = await fetchPage(c);
        if (!injected && calls.length === 1) {
          injected = true;
          pool.push(row(999)); // 实时到达：created 晚于全部积压
        }
        return items;
      },
      START,
      (r) => got.push(r.id)
    );
    expect(got.length).toBe(251);
    expect(new Set(got).size).toBe(251);
    expect(got[250]).toBe("m0999");
    expect(end?.id).toBe("m0999");
  });

  it("无游标不补拉（只从实时事件起算的既定语义）", async () => {
    const { fetchPage, calls } = poolFetcher([row(1)]);
    const end = await drainBackfill(fetchPage, null, () => {});
    expect(calls.length).toBe(0);
    expect(end).toBeNull();
  });

  it("不足一批即停（单批 51 条只取一次）", async () => {
    const pool = Array.from({ length: 51 }, (_, i) => row(i + 1));
    const { fetchPage, calls } = poolFetcher(pool);
    const got: string[] = [];
    await drainBackfill(fetchPage, START, (r) => got.push(r.id));
    expect(calls.length).toBe(1);
    expect(got.length).toBe(51);
  });
});