/**
 * interactions.pb.js 契约测试 —— 点赞/收藏计数与通知（批次4/5③，P0-3 原子化）
 * 断言物：原子 SQL 形状（COALESCE / MAX 封底）、聚合去重 bump、
 * 顶/撤语义、接收者守卫、finally 续链（铁律④）。
 */
import { describe, expect, it } from "vitest";
import {
  authOf,
  handlerOf,
  loadHook,
  makeApp,
  makeRecordEvent,
  MockRecord,
  type AppMock,
  type AppMockOptions,
} from "./_harness";

const POST_AUTHOR = "u_owner";
const ACTOR = "u_actor";

function fixture(opts: {
  existingNotification?: MockRecord;
  users?: string[];
} = {}): { app: AppMock; hook: ReturnType<typeof loadHook> } {
  const post = new MockRecord({ id: "post_row", data: { legacyId: "p1", authorId: POST_AUTHOR, title: "我的帖子" } });
  const owner = new MockRecord({ id: POST_AUTHOR, data: { name: "作者", handle: "owner" } });
  const actor = new MockRecord({ id: ACTOR, data: { name: "点赞人", handle: "actor", avatarStyle: { emoji: "x" } } });
  const appOpts: AppMockOptions = {
    findFirst: (coll, filter, params) => {
      if (coll === "posts" && String(params.id) === "p1") return post;
      if (coll === "notifications") return opts.existingNotification ?? undefined;
      return undefined;
    },
    byId: (coll, id) => {
      if (coll === "users" && (id === POST_AUTHOR || (opts.users ?? []).includes(id))) {
        return id === POST_AUTHOR ? owner : new MockRecord({ id, data: { name: "用户" + id, handle: id } });
      }
      if (coll === "users" && id === ACTOR) return actor;
      return undefined;
    },
  };
  return { app: makeApp(appOpts), hook: loadHook("interactions.pb.js") };
}

function interactionEvent(app: AppMock, data: Record<string, unknown>, event = "onRecordAfterCreateSuccess") {
  const rec = new MockRecord({ id: "ix1", collection: "user_interactions", data: { ownerId: ACTOR, postId: "p1", ...data } });
  const ev = makeRecordEvent({ collection: "user_interactions", record: rec, auth: authOf({}, { id: ACTOR }), app });
  return { ev, rec };
}

describe("注册面", () => {
  it("Create/Delete AfterSuccess × user_interactions 各一", () => {
    const { hook } = fixture();
    expect(hook.hooks.map((x) => [x.event, ...x.tags])).toEqual([
      ["onRecordCreateRequest", "user_interactions"],
      ["onRecordAfterCreateSuccess", "user_interactions"],
      ["onRecordAfterDeleteSuccess", "user_interactions"],
    ]);
  });
});

describe("R-03：create request 归属钉死", () => {
  it("客户端自带他人 ownerId → 覆盖为当前用户", () => {
    const app = makeApp();
    const rec = new MockRecord({ collection: "user_interactions", data: { ownerId: "victim", kind: "like", postId: "p1" } });
    const ev = makeRecordEvent({ collection: "user_interactions", record: rec, auth: authOf({}, { id: ACTOR }), app });
    handlerOf(loadHook("interactions.pb.js"), "onRecordCreateRequest")(ev.e);
    expect(rec.data.ownerId).toBe(ACTOR);
    expect(ev.nextCount()).toBe(1);
  });

  it("封禁判定异常 → 503 且不续链（不得放行）", () => {
    const app = makeApp();
    const rec = new MockRecord({ collection: "user_interactions", data: { kind: "like", postId: "p1" } });
    const auth = authOf({}, { id: ACTOR });
    (auth as unknown as { getBool: () => never }).getBool = () => { throw new Error("db down"); };
    const ev = makeRecordEvent({ collection: "user_interactions", record: rec, auth, app });
    let caught: unknown = null;
    try { handlerOf(loadHook("interactions.pb.js"), "onRecordCreateRequest")(ev.e); } catch (err) { caught = err; }
    expect((caught as { status?: number })?.status).toBe(503);
    expect(ev.nextCount()).toBe(0);
  });

  it("封禁期用户 → 400 且不续链", () => {
    const app = makeApp();
    const rec = new MockRecord({ collection: "user_interactions", data: { kind: "like", postId: "p1" } });
    const ev = makeRecordEvent({
      collection: "user_interactions",
      record: rec,
      auth: authOf({ isBanned: true, bannedUntil: "2099-01-01 00:00:00" }, { id: ACTOR }),
      app,
    });
    expect(() => handlerOf(loadHook("interactions.pb.js"), "onRecordCreateRequest")(ev.e)).toThrow(/封禁/);
    expect(ev.nextCount()).toBe(0);
  });
});

describe("create×like：计数与通知", () => {
  it("like → posts.likes 原子 SQL（COALESCE +1）+ 作者收 like 通知", () => {
    const { app, hook } = fixture();
    const { ev, rec } = interactionEvent(app, { kind: "like" });
    handlerOf(hook, "onRecordAfterCreateSuccess")(ev.e);
    expect(app.queries).toHaveLength(1);
    expect(app.queries[0].sql).toMatch(/UPDATE `posts` SET `likes` = COALESCE\(`likes`, 0\) \+ 1/);
    expect(app.queries[0].params).toEqual({ lid: "p1" });
    expect(app.saved).toHaveLength(1);
    expect(app.saved[0].data.kind).toBe("like");
    expect(app.saved[0].data.ownerId).toBe(POST_AUTHOR);
    expect(app.saved[0].data.actorId).toBe(ACTOR);
    expect(String(app.saved[0].data.legacyId)).toBe("srv_" + rec.id);
    expect(String(app.saved[0].data.text)).toContain("赞了你的帖子");
    expect(ev.nextCount()).toBe(1);
  });

  it("fav → 不动 likes 计数、通知 kind=favorite", () => {
    const { app, hook } = fixture();
    const { ev } = interactionEvent(app, { kind: "fav" });
    handlerOf(hook, "onRecordAfterCreateSuccess")(ev.e);
    expect(app.queries).toHaveLength(0); // 收藏不是赞
    expect(app.saved[0].data.kind).toBe("favorite");
    expect(String(app.saved[0].data.text)).toContain("收藏了你的帖子");
  });

  it("聚合键命中 → 刷新既有行不新建（bump 语义）", () => {
    const existing = new MockRecord({ data: { kind: "like", actorName: "旧名", time: "旧时间" } });
    const { app, hook } = fixture({ existingNotification: existing });
    const { ev } = interactionEvent(app, { kind: "like" });
    handlerOf(hook, "onRecordAfterCreateSuccess")(ev.e);
    expect(app.saved).toEqual([existing]); // 只 save 旧行，没有新行
    expect(existing.data.actorName).toBe("点赞人");
    expect(existing.data.time).not.toBe("旧时间");
  });

  it("自己赞自己的帖 → 计数照走、不产通知", () => {
    const { app, hook } = fixture();
    const rec = new MockRecord({ id: "ix2", data: { kind: "like", ownerId: POST_AUTHOR, postId: "p1" } });
    const ev = makeRecordEvent({ collection: "user_interactions", record: rec, auth: null, app });
    handlerOf(hook, "onRecordAfterCreateSuccess")(ev.e);
    expect(app.queries).toHaveLength(1);
    expect(app.saved).toHaveLength(0);
  });

  it("接收者非真实用户（种子 mock authorId）→ 不产垃圾通知行；计数不受影响", () => {
    const app = makeApp({
      findFirst: (coll) => {
        if (coll === "posts") return new MockRecord({ data: { legacyId: "p1", authorId: "u_seed", title: "种子帖" } });
        return undefined;
      },
      byId: (coll, id) => (coll === "users" && id === ACTOR ? new MockRecord({ id, data: { name: "A" } }) : undefined),
    });
    const hook = loadHook("interactions.pb.js");
    const { ev } = interactionEvent(app, { kind: "like" });
    handlerOf(hook, "onRecordAfterCreateSuccess")(ev.e);
    expect(app.queries).toHaveLength(1);
    expect(app.saved).toHaveLength(0);
  });

  it("帖查无服务端行 → 早退仍续链（finally 铁律④）", () => {
    const { app, hook } = fixture();
    const rec = new MockRecord({ data: { kind: "like", ownerId: ACTOR, postId: "ghost" } });
    const ev = makeRecordEvent({ collection: "user_interactions", record: rec, auth: null, app });
    handlerOf(hook, "onRecordAfterCreateSuccess")(ev.e);
    expect(app.queries).toHaveLength(0);
    expect(ev.nextCount()).toBe(1);
  });
});

describe("delete×like：撤回", () => {
  it("取消赞 → likes-1 封底 0（MAX(COALESCE-1,0)）+ 按聚合键撤回通知", () => {
    const notif = new MockRecord({ data: { kind: "like", ownerId: POST_AUTHOR, actorId: ACTOR, postId: "p1" } });
    const { app, hook } = fixture({ existingNotification: notif });
    const { ev } = interactionEvent(app, { kind: "like" }, "onRecordAfterDeleteSuccess");
    handlerOf(hook, "onRecordAfterDeleteSuccess")(ev.e);
    expect(app.queries[0].sql).toMatch(/MAX\(COALESCE\(`likes`, 0\) - 1, 0\)/);
    expect(app.deleted).toEqual([notif]);
    expect(ev.nextCount()).toBe(1);
  });

  it("撤回时查无通知行 → 静默跳过、仍续链", () => {
    const { app, hook } = fixture();
    const { ev } = interactionEvent(app, { kind: "fav" }, "onRecordAfterDeleteSuccess");
    handlerOf(hook, "onRecordAfterDeleteSuccess")(ev.e);
    expect(app.deleted).toHaveLength(0);
    expect(app.queries).toHaveLength(0); // fav 不动计数
    expect(ev.nextCount()).toBe(1);
  });
});
