/**
 * lifecycle.pb.js 契约测试 —— 帖子生命周期（状态转移通知 + 回收站清理）
 * 断言物：四类转移文案与 kind=system、无转移不通知、save 失败仍续链
 * （finally 铁律④）、cron 只删超 30 天且 removedAt 不可解析跳过。
 */
import { describe, expect, it } from "vitest";
import { loadHook, makeApp, makeRecordEvent, MockRecord, type AppMock } from "./_harness";

const UPDATE = "onRecordAfterUpdateSuccess";

function statusEvent(app: AppMock, before: string, after: string, extra: Record<string, unknown> = {}) {
  const hook = loadHook("lifecycle.pb.js");
  const rec = new MockRecord({
    id: "post_row",
    collection: "posts",
    data: { legacyId: "p1", authorId: "u_author", status: after, modNote: "", ...extra },
    original: { legacyId: "p1", authorId: "u_author", status: before, modNote: "" },
  });
  const ev = makeRecordEvent({ collection: "posts", record: rec, app });
  return { ev, rec };
}

describe("注册面", () => {
  it("Update AfterSuccess × posts + cron removed_posts_purge(41 19 UTC = 03:41 北京)", () => {
    const h = loadHook("lifecycle.pb.js");
    expect(h.hooks.map((x) => [x.event, ...x.tags])).toEqual([[UPDATE, "posts"]]);
    expect(h.crons).toEqual([{ name: "removed_posts_purge", expr: "41 19 * * *", fn: expect.any(Function) }]);
  });
});

describe("状态转移 → 通知作者（kind=system）", () => {
  it.each([
    ["published", "draft", "退回", "补充说明"],
    ["published", "removed", "移入回收站", ""],
    ["pending", "published", "重新发布成功", ""],
    ["removed", "published", "恢复", ""],
  ])("%s → %s 发通知", (before, after, keyword, note) => {
    const app = makeApp();
    const { ev, rec } = statusEvent(app, before, after, note ? { modNote: note } : {});
    handlerOfUpdate(ev.e);
    expect(app.saved).toHaveLength(1);
    const n = app.saved[0];
    expect(n.data.kind).toBe("system");
    expect(n.data.ownerId).toBe("u_author");
    expect(n.data.postId).toBe("p1");
    expect(String(n.data.actorName)).toBe("乐模管理");
    expect(String(n.data.text)).toContain(keyword);
    if (note) expect(String(n.data.text)).toContain(note);
    // 同帖多次处置不撞唯一键：srv_<行id>_<时间戳>
    expect(String(n.data.legacyId)).toMatch(new RegExp("^srv_" + rec.id + "_"));
    expect(ev.nextCount()).toBe(1);
  });

  it("状态未变 / 作者自发的 draft→pending → 不发通知但续链", () => {
    for (const [before, after] of [["published", "published"], ["draft", "pending"]] as const) {
      const app = makeApp();
      const { ev } = statusEvent(app, before, after);
      handlerOfUpdate(ev.e);
      expect(app.saved).toHaveLength(0);
      expect(ev.nextCount()).toBe(1);
    }
  });

  it("通知写入失败 → 只记日志、不阻断主流程（finally 续链）", () => {
    const app = makeApp({ saveShouldThrow: () => true });
    const { ev } = statusEvent(app, "published", "removed");
    handlerOfUpdate(ev.e);
    expect(ev.nextCount()).toBe(1);
  });
});

function handlerOfUpdate(e: Record<string, unknown>): void {
  const h = loadHook("lifecycle.pb.js");
  const hit = h.hooks.find((x) => x.event === UPDATE);
  if (!hit) throw new Error("未注册 " + UPDATE);
  hit.fn(e);
}

describe("cron：回收站 30 天到期清理", () => {
  it("只删 removedAt 超 30 天的 removed 帖；不可解析/新帖/非 removed 不动", () => {
    const h = loadHook("lifecycle.pb.js");
    const old = new MockRecord({ id: "old1", data: { status: "removed", removedAt: new Date(Date.now() - 40 * 864e5).toISOString() } });
    const recent = new MockRecord({ id: "new1", data: { status: "removed", removedAt: new Date(Date.now() - 864e5).toISOString() } });
    const noStamp = new MockRecord({ id: "nostamp", data: { status: "removed", removedAt: "" } });
    const app = makeApp({ byFilter: (coll) => (coll === "posts" ? [old, recent, noStamp] : []) });
    h.setApp(app);
    h.crons[0].fn();
    expect(app.deleted.map((r) => r.id)).toEqual(["old1"]);
  });
});
