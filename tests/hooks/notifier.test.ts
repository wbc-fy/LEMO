/**
 * notifier.pb.js 契约测试 —— 评论/关注通知 + 顶帖计数 + 楼中楼 + @提及 + 级联（批次4/5③/9）
 * 断言物：顶帖计数独立于通知成败、@提及行 legacyId 后缀、楼中楼分流、
 * 删评论级联 + 前缀撤回、finally 续链（铁律④）。
 */
import { describe, expect, it } from "vitest";
import {
  handlerOf,
  loadHook,
  makeApp,
  makeRecordEvent,
  MockRecord,
  type AppMock,
  type AppMockOptions,
} from "./_harness";

const AUTHOR = "u_author";
const ACTOR = "u_commenter";

interface Fixture {
  post: MockRecord;
  actor: MockRecord;
  author: MockRecord;
  bob: MockRecord;
  carol: MockRecord;
  parentFloor: MockRecord;
}

function baseFixture(): Fixture {
  return {
    post: new MockRecord({ id: "post_row", data: { legacyId: "p1", authorId: AUTHOR, title: "帖子标题" } }),
    actor: new MockRecord({ id: ACTOR, data: { name: "评论人", handle: "commenter", avatarStyle: { emoji: "x" } } }),
    author: new MockRecord({ id: AUTHOR, data: { name: "作者", handle: "author" } }),
    bob: new MockRecord({ id: "u_bob", data: { name: "鲍勃", handle: "bob" } }),
    carol: new MockRecord({ id: "u_carol", data: { name: "卡罗尔", handle: "carol" } }),
    parentFloor: new MockRecord({ id: "floor_row", data: { legacyId: "c_parent", authorId: "u_bob" } }),
  };
}

/** posts 按 legacyId 命中；users 按 id；comments 按 legacyId；notifications 查无（首次） */
function fixtureFx(fx: Fixture, extra: AppMockOptions = {}): { app: AppMock; hook: ReturnType<typeof loadHook> } {
  const appOpts: AppMockOptions = {
    ...extra,
    findFirst: (coll, filter, params) => {
      if (coll === "posts" && params.id === "p1") return fx.post;
      if (coll === "users" && filter.includes("handle")) {
        const h = String(params.h);
        if (h === "bob") return fx.bob;
        if (h === "carol") return fx.carol;
        return undefined;
      }
      if (coll === "comments" && params.p === "c_parent") return fx.parentFloor;
      return extra.findFirst?.(coll, filter, params) ?? undefined;
    },
    byId: (coll, id) => {
      if (coll === "posts" && id === fx.post.id) return fx.post;
      if (extra.byId) return extra.byId(coll, id); // 提供即全量接管（故障注入用）
      if (coll !== "users") return undefined;
      if (id === ACTOR) return fx.actor;
      if (id === AUTHOR) return fx.author;
      if (id === "u_bob") return fx.bob;
      if (id === "u_carol") return fx.carol;
      return undefined;
    },
  };
  return { app: makeApp(appOpts), hook: loadHook("notifier.pb.js") };
}

function commentEvent(app: AppMock, data: Record<string, unknown>, event = "onRecordAfterCreateSuccess") {
  const rec = new MockRecord({
    id: "c999",
    collection: "comments",
    data: { authorId: ACTOR, postId: "p1", postRecord: "post_row", text: "好文", ...data },
  });
  const ev = makeRecordEvent({ collection: "comments", record: rec, app });
  return { ev, rec };
}

describe("注册面（铁律②：comments/follows 的 After 系全归本文件）", () => {
  it("注册评论和关注的创建与删除", () => {
    const { hook } = fixtureFx(baseFixture());
    expect(hook.hooks.map((x) => [x.event, ...x.tags])).toEqual([
      ["onRecordAfterCreateSuccess", "comments"],
      ["onRecordAfterDeleteSuccess", "comments"],
      ["onRecordAfterCreateSuccess", "follows"],
      ["onRecordAfterDeleteSuccess", "follows"],
    ]);
  });
});

describe("create×comments：顶帖计数 + 主通知分流", () => {
  it("顶层评论 → lastReplyTime+repliesCount 同条原子 SQL + 帖作者收 comment 通知（srv_ 前缀）", () => {
    const fx = baseFixture();
    const { app, hook } = fixtureFx(fx);
    const { ev, rec } = commentEvent(app, {});
    handlerOf(hook, "onRecordAfterCreateSuccess")(ev.e);
    expect(app.queries).toHaveLength(1);
    expect(app.queries[0].sql).toMatch(/`lastReplyTime` = \{:now\}, `repliesCount` = COALESCE\(`repliesCount`, 0\) \+ 1/);
    expect(app.saved).toHaveLength(1);
    expect(app.saved[0].data.kind).toBe("comment");
    expect(app.saved[0].data.ownerId).toBe(AUTHOR);
    expect(String(app.saved[0].data.legacyId)).toBe("srv_" + rec.id);
    expect(String(app.saved[0].data.text)).toContain("评论了你的帖子");
    expect(ev.nextCount()).toBe(1);
  });

  it("顶帖计数独立于通知成败：actor 查无行（seed 哨兵）→ SQL 照走、零通知、仍续链", () => {
    const fx = baseFixture();
    const { app, hook } = fixtureFx(fx, { byId: () => undefined }); // users 全查无
    const { ev } = commentEvent(app, {});
    handlerOf(hook, "onRecordAfterCreateSuccess")(ev.e);
    expect(app.queries).toHaveLength(1);
    expect(app.saved).toHaveLength(0);
    expect(ev.nextCount()).toBe(1);
  });

  it("楼中楼（parentId）→ 通知被回复者而不是帖作者（replyToHandle 解析）", () => {
    const fx = baseFixture();
    const { app, hook } = fixtureFx(fx);
    const { ev } = commentEvent(app, { parentId: "c_parent", replyToHandle: "bob" });
    handlerOf(hook, "onRecordAfterCreateSuccess")(ev.e);
    expect(app.saved).toHaveLength(1);
    expect(app.saved[0].data.ownerId).toBe("u_bob");
    expect(String(app.saved[0].data.text)).toContain("回复了你的评论");
  });

  it("replyToHandle 解析不到 → 回落父楼层作者", () => {
    const fx = baseFixture();
    const { app, hook } = fixtureFx(fx);
    const { ev } = commentEvent(app, { parentId: "c_parent", replyToHandle: "ghost" });
    handlerOf(hook, "onRecordAfterCreateSuccess")(ev.e);
    expect(app.saved[0].data.ownerId).toBe("u_bob"); // parentFloor.authorId
  });

  it("@提及：去重取前 5、_m 后缀行、邮箱局部串排除、与主通知同人跳过", () => {
    const fx = baseFixture();
    fx.post.data.authorId = "u_carol"; // 主通知收者=carol，正文再 @carol 不重复建行
    const { app, hook } = fixtureFx(fx);
    const { ev, rec } = commentEvent(app, { text: "ping @bob 和 @carol，邮箱 foo@bar.com 不算" });
    handlerOf(hook, "onRecordAfterCreateSuccess")(ev.e);
    const kinds = app.saved.map((r) => String(r.data.legacyId));
    expect(kinds).toEqual(["srv_" + rec.id, "srv_" + rec.id + "_mbob"]); // carol 已在主通知、bar 是邮箱局部串
    expect(String(app.saved[1].data.text)).toContain("提到了你");
    expect(ev.nextCount()).toBe(1);
  });
});

describe("delete×comments：级联 + 撤回", () => {
  it("删楼层 → 级联删子回复、repliesCount-1 封底 0、前缀撤回主行+_m 行", () => {
    const fx = baseFixture();
    const child = new MockRecord({ id: "c_child", data: { parentId: "c_main", postId: "p1", text: "子回复" } });
    const notifMain = new MockRecord({ data: { legacyId: "srv_c999" } });
    const notifMention = new MockRecord({ data: { legacyId: "srv_c999_mbob" } });
    const notifOther = new MockRecord({ data: { legacyId: "srv_c888" } }); // 别的评论，不许误删
    const { app, hook } = fixtureFx(fx, {
      byFilter: (collection, filter, _sort, _limit, _offset, params) =>
        collection === "comments" && filter.includes("targetType") && params.parent === "c_main" && params.id === "p1" ? [child] : [],
      tables: {
        notifications: [notifMain, notifMention, notifOther],
      },
    });
    const { ev, rec } = commentEvent(app, { legacyId: "c_main" }, "onRecordAfterDeleteSuccess");
    handlerOf(hook, "onRecordAfterDeleteSuccess")(ev.e);
    expect(app.deleted).toContain(child); // 级联
    expect(app.deleted).toContain(notifMain);
    expect(app.deleted).toContain(notifMention);
    expect(app.deleted).not.toContain(notifOther);
    expect(app.queries[0].sql).toMatch(/`repliesCount` = MAX\(COALESCE\(`repliesCount`, 0\) - 1, 0\)/);
    expect(ev.nextCount()).toBe(1);
  });

  it("内部异常（findAllRecords 失败）→ finally 仍续链（铁律④）", () => {
    const fx = baseFixture();
    const { app, hook } = fixtureFx(fx, { failFindAll: ["comments"] });
    const { ev } = commentEvent(app, { legacyId: "c_main" }, "onRecordAfterDeleteSuccess");
    handlerOf(hook, "onRecordAfterDeleteSuccess")(ev.e);
    expect(ev.nextCount()).toBe(1);
  });
});

describe("follows：关注通知聚合与撤回", () => {
  function followEvent(app: AppMock, data: Record<string, unknown>, event = "onRecordAfterCreateSuccess") {
    const rec = new MockRecord({ id: "f1", collection: "follows", data: { ownerId: ACTOR, targetId: AUTHOR, ...data } });
    const ev = makeRecordEvent({ collection: "follows", record: rec, app });
    return { ev, rec };
  }

  it("新关注 → 被关注人收 follow 通知（三元组聚合首次建行）", () => {
    const fx = baseFixture();
    const { app, hook } = fixtureFx(fx);
    const { ev } = followEvent(app, {});
    handlerOf(hook, "onRecordAfterCreateSuccess", "follows")(ev.e);
    expect(app.saved).toHaveLength(1);
    expect(app.saved[0].data.kind).toBe("follow");
    expect(app.saved[0].data.ownerId).toBe(AUTHOR);
    expect(String(app.saved[0].data.text)).toContain("关注了你");
    expect(ev.nextCount()).toBe(1);
  });

  it("取关 → 按三元组撤回 follow 通知", () => {
    const fx = baseFixture();
    const notif = new MockRecord({ data: { kind: "follow", ownerId: AUTHOR, actorId: ACTOR } });
    const { app, hook } = fixtureFx(fx, {
      findFirst: (coll) => (coll === "notifications" ? notif : undefined),
    });
    const { ev } = followEvent(app, {}, "onRecordAfterDeleteSuccess");
    handlerOf(hook, "onRecordAfterDeleteSuccess", "follows")(ev.e);
    expect(app.deleted).toEqual([notif]);
    expect(ev.nextCount()).toBe(1);
  });

  it("actor 查无（已删用户）→ 不产无主通知，仍续链", () => {
    const fx = baseFixture();
    const { app, hook } = fixtureFx(fx, { byId: () => undefined });
    const { ev } = followEvent(app, {});
    handlerOf(hook, "onRecordAfterCreateSuccess", "follows")(ev.e);
    expect(app.saved).toHaveLength(0);
    expect(ev.nextCount()).toBe(1);
  });
});
