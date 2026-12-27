import { describe, expect, it } from "vitest";
import { feedCheck, load, lockMonitor, options, verdict } from "../../scripts/perf/post-load.mjs";
import { checkPostParity } from "../../scripts/perf/post-parity.mjs";
import type { PostQuery } from "@/lib/api/posts/postPage";

it("仅接受有界且递增的本地压测参数，不接收地址、目录或令牌", () => {
  expect(options([])).toEqual({ posts: 240, operations: 200, levels: [1, 8, 24], parityOnly: false, feed: "plaza" });
  expect(options(["--feed", "forum"]).feed).toBe("forum");
  expect(options(["--posts", "60", "--parity-only"]).parityOnly).toBe(true);
  for (const args of [["--posts", "0"], ["--posts", "2001"], ["--posts"], ["--operations", "101"],
    ["--concurrency", "1,65"], ["--concurrency", "2,2"], ["--concurrency", "2,1"],
    ["--posts", "60", "--posts", "70"], ["--token", "x"], ["--url", "localhost"], ["--dir", "."],
    ["--feed", "unknown"], ["--parity-only", "--operations", "100"]]) expect(() => options(args)).toThrow();
});

it("同一锁告警跨块也能检出，后续分片不重复计数", () => {
  const locks = lockMonitor();
  for (const chunk of ["database table is lo", "cked SQLITE_", "BUSY", "!", "SQLITE_LOCKED"]) locks.capture(chunk);
  expect(locks.count()).toBe(3);
});

it("按读写各自编号，统计超时、限流和内容错误，不能跳过每第五页", async () => {
  const reads: number[] = [], writes: number[] = [];
  const result = await load({
    concurrency: 3, operations: 10,
    async read(i: number) {
      reads.push(i);
      if (i === 0) throw Object.assign(Error(), { status: 429 });
      if (i === 1) throw Object.assign(Error(), { name: "TimeoutError" });
      if (i === 3) throw new SyntaxError("无效 JSON");
      return i !== 2;
    },
    async write(i: number) { writes.push(i); return true; },
  });
  expect(reads).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  expect(writes).toEqual([0, 1]);
  expect(result).toMatchObject({ success: 6, failed: 4, read: { count: 4 }, write: { count: 2 },
    errors: { timeout: 1, http429: 1, invalid: 2 } });
});

it("三轮的纯读和混合指标均齐全且达标才能通过，丢写或锁告警单独拦截", async () => {
  const args = { concurrency: 2, operations: 100, read: async () => true };
  const mixed = await load({ ...args, write: async () => true });
  const round = { baseline: await load({ ...args, write: undefined }), mixed, integrity: true, lockSignals: 0 };
  expect(verdict([round, round, round], 100, 2).pass).toBe(true);
  expect(verdict([round, round], 100, 2).pass).toBe(false);
  for (const change of [
    { integrity: false }, { lockSignals: 1 }, { mixed: { ...mixed, write: null } },
    { mixed: { ...mixed, success: 99, failed: 1 } },
    { mixed: { ...mixed, write: { ...mixed.write, p95Ms: 501 } } },
    { baseline: { ...round.baseline, read: { count: 100, p95Ms: 301 } } },
  ]) expect(verdict([round, { ...round, ...change }, round], 100, 2).pass).toBe(false);
});

describe("SQL 对账与分页契约", () => {
  const first = { id: "a", legacyId: "same", title: "不输出的标题", authorId: "u", board: "容量演练",
    time: "1", lastReplyTime: "1", status: "published", pinned: false, essence: false, isAd: false,
    likes: 0, views: 0, repliesCount: 0, featured: false };
  const visible = [first, { ...first, id: "b" }];
  const ad = { ...first, id: "e", isAd: true, featured: true, pinned: true };
  const rows = [...visible, { ...first, id: "c", status: "draft" }, { ...first, id: "d", isAd: true }, ad];
  it("压测用独立快照校验每页，防止一直返回空页或重放首页仍达标", () => {
    const check = feedCheck([...rows].reverse(), 1, "forum");
    const page = { page: 2, totalPages: 2, totalItems: 2, items: [visible[1]] };
    expect(check.matches(page, 2)).toBe(true);
    for (const items of [undefined, [], [first], [rows[2]], visible, [null]]) {
      expect(check.matches({ ...page, items }, 2)).toBe(false);
    }
  });
  const read = (query: PostQuery) => {
    const { page } = query;
    if (query.channel === "plaza")
      return { page, items: page === 1 ? [...visible, ad] : [], totalItems: 3, totalPages: 1 };
    const { board, essenceOnly } = query;
    const hit = !essenceOnly && (!board || board === first.board);
    return { page, items: hit && page === 1 ? visible : [], totalItems: hit ? 2 : 0, totalPages: hit ? 1 : 0 };
  };

  it("同旧号仍按主键分别比较，检查越界空页", async () => {
    expect(await checkPostParity(rows, read)).toEqual({ rows: 5, scenarios: 13, pages: 20 });
    const plaza = feedCheck(rows, 17, "plaza");
    const page = { page: 1, totalItems: 3, totalPages: 1, items: [...visible, ad] };
    expect(plaza.matches(page, 1)).toBe(true);
    expect(plaza.matches({ ...page, items: [ad, ...visible] }, 1)).toBe(false);
  });

  it("拒绝错序、错号、计数漂移、隐私泄漏与末页重放，异常不输出行内容", async () => {
    for (const mutate of [
      () => ({ items: [...visible].reverse() }), () => ({ items: [rows[2], visible[1]] }),
      () => ({ items: [{ ...first, legacyId: "b" }, visible[1]] }), () => ({ totalItems: 3 }),
      (page: number) => page > 1 ? { items: visible } : {},
    ]) {
      const bad = (q: PostQuery) => q.channel === "forum" ? { ...read(q), ...mutate(q.page) } : read(q);
      await expect(checkPostParity(rows, bad)).rejects.toThrow(/^帖子分页对账失败（场景 2（lastReply）第 [12] 页）$/);
    }
    await expect(checkPostParity([], read)).rejects.toThrow("载入快照");
    await expect(checkPostParity([...rows, first], read)).rejects.toThrow("载入快照");
  });
});
