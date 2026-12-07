/**
 * R-12 业务限流契约：评论/私信/关注/举报的账号级与目标级上限。
 * 拒绝路径必须 429 且不续链；未超限必须放行。
 */
import { describe, expect, it } from "vitest";
import { authOf, handlerOf, loadHook, makeApp, makeRecordEvent, MockRecord } from "./_harness";

function rows(n: number) {
  return Array.from({ length: n }, (_, i) => new MockRecord({ id: "row" + i }));
}

describe("评论限流（moderation）", () => {
  const hook = () => loadHook("moderation.pb.js");
  const ev = (app: ReturnType<typeof makeApp>, data: Record<string, unknown> = {}) => {
    const rec = new MockRecord({ collection: "comments", data: { postId: "p1", text: "hi", authorId: "u1", ...data } });
    return makeRecordEvent({ collection: "comments", record: rec, auth: authOf({}, { id: "u1" }), app });
  };

  it("同一账号 1 分钟第 11 条 → 429 且不续链", () => {
    const app = makeApp({ byFilter: (coll, filter) => (coll === "comments" && filter.includes("authorId") ? rows(10) : []) });
    const e = ev(app);
    expect(() => handlerOf(hook(), "onRecordCreateRequest")(e.e)).toThrow();
    expect(e.nextCount()).toBe(0);
  });

  it("同一目标 1 小时第 61 条 → 429", () => {
    const app = makeApp({
      byFilter: (coll, filter) => (coll === "comments" && filter.includes("postId") ? rows(60) : []),
    });
    const e = ev(app);
    expect(() => handlerOf(hook(), "onRecordCreateRequest")(e.e)).toThrow();
  });

  it("未超限 → 放行", () => {
    const app = makeApp({
      byFilter: (coll) => coll === "posts"
        ? [new MockRecord({ id: "post1", data: { status: "published", authorId: "u1", legacyId: "p1", title: "t" } })]
        : [],
    });
    const auth = authOf({ handle: "u1", name: "U" }, { id: "u1" });
    (auth as unknown as { collection: () => { name: string } }).collection = () => ({ name: "users" });
    const rec = new MockRecord({ collection: "comments", data: { postId: "p1", text: "hi", authorId: "u1" } });
    const e = makeRecordEvent({ collection: "comments", record: rec, auth, app });
    handlerOf(hook(), "onRecordCreateRequest")(e.e);
    expect(e.nextCount()).toBe(1);
  });
});

describe("私信限流（moderation）", () => {
  it("发送方 1 分钟第 21 条 → 429", () => {
    const app = makeApp({
      byFilter: (coll, filter) => (coll === "private_messages" && filter.includes("senderId") && !filter.includes("recipientId") ? rows(20) : []),
    });
    const rec = new MockRecord({ collection: "private_messages", data: { senderId: "u1", recipientId: "u2", text: "hi" } });
    const e = makeRecordEvent({ collection: "private_messages", record: rec, auth: authOf({}, { id: "u1" }), app });
    expect(() => handlerOf(loadHook("moderation.pb.js"), "onRecordCreateRequest")(e.e)).toThrow();
    expect(e.nextCount()).toBe(0);
  });
});

describe("关注限流（follows）", () => {
  it("1 小时第 31 个关注 → 429", () => {
    const app = makeApp({
      byFilter: (coll, filter) => (coll === "follows" && filter.includes("ownerId") ? rows(30) : []),
      byId: (coll, id) => (coll === "users" ? new MockRecord({ id, data: {} }) : undefined),
    });
    const rec = new MockRecord({ collection: "follows", data: { ownerId: "u1", targetId: "u2" } });
    const e = makeRecordEvent({ collection: "follows", record: rec, auth: authOf({}, { id: "u1" }), app });
    expect(() => handlerOf(loadHook("follows.pb.js"), "onRecordCreateRequest")(e.e)).toThrow();
    expect(e.nextCount()).toBe(0);
  });

  it("限流查询异常 → 503 失败即拒", () => {
    const app = makeApp({ byFilter: () => { throw new Error("db down"); } });
    const rec = new MockRecord({ collection: "follows", data: { ownerId: "u1", targetId: "u2" } });
    const e = makeRecordEvent({ collection: "follows", record: rec, auth: authOf({}, { id: "u1" }), app });
    expect(() => handlerOf(loadHook("follows.pb.js"), "onRecordCreateRequest")(e.e)).toThrow();
    expect(e.nextCount()).toBe(0);
  });

  it("目标 1 小时第 201 个关注 → 429", () => {
    const app = makeApp({
      byFilter: (coll, filter) => (coll === "follows" && filter.includes("targetId") ? rows(200) : []),
      byId: (coll, id) => (coll === "users" ? new MockRecord({ id, data: {} }) : undefined),
    });
    const rec = new MockRecord({ collection: "follows", data: { ownerId: "u1", targetId: "u2" } });
    const e = makeRecordEvent({ collection: "follows", record: rec, auth: authOf({}, { id: "u1" }), app });
    expect(() => handlerOf(loadHook("follows.pb.js"), "onRecordCreateRequest")(e.e)).toThrow();
  });
});

describe("举报限流（limits）", () => {
  const hook = () => loadHook("limits.pb.js");
  it("同一账号 24h 第 11 条 → 429 且不续链", () => {
    const app = makeApp({ byFilter: (coll, filter) => (coll === "reports" && filter.includes("reporterId") ? rows(10) : []) });
    const rec = new MockRecord({ collection: "reports", data: { reporterId: "u1", targetId: "p1" } });
    const e = makeRecordEvent({ collection: "reports", record: rec, auth: authOf({}, { id: "u1" }), app });
    expect(() => handlerOf(hook(), "onRecordCreateRequest")(e.e)).toThrow();
    expect(e.nextCount()).toBe(0);
  });

  it("同一目标 24h 第 21 条 → 429", () => {
    const app = makeApp({ byFilter: (coll, filter) => (coll === "reports" && filter.includes("targetId") ? rows(20) : []) });
    const rec = new MockRecord({ collection: "reports", data: { reporterId: "u1", targetId: "p1" } });
    const e = makeRecordEvent({ collection: "reports", record: rec, auth: authOf({}, { id: "u1" }), app });
    expect(() => handlerOf(hook(), "onRecordCreateRequest")(e.e)).toThrow();
  });

  it("查询异常 → 503 失败即拒", () => {
    const app = makeApp({ byFilter: () => { throw new Error("db down"); } });
    const rec = new MockRecord({ collection: "reports", data: { reporterId: "u1", targetId: "p1" } });
    const e = makeRecordEvent({ collection: "reports", record: rec, auth: authOf({}, { id: "u1" }), app });
    expect(() => handlerOf(hook(), "onRecordCreateRequest")(e.e)).toThrow();
    expect(e.nextCount()).toBe(0);
  });
});
