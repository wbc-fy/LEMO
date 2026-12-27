import { describe, expect, it } from "vitest";
import { authOf, handlerOf, loadHook, makeApp, makeRecordEvent, MockRecord } from "./_harness";

describe("国内版服务端发言范围", () => {
  function writer(mode: string, collection: string, data: Record<string, unknown>, original?: Record<string, unknown>) {
    const hook = loadHook("moderation.pb.js", { env: { LEMO_EDITION: mode } });
    const handler = handlerOf(hook, original ? "onRecordUpdateRequest" : "onRecordCreateRequest", collection);
    const event = makeRecordEvent({
      app: makeApp(),
      auth: authOf({}, { superuser: true }),
      collection,
      record: new MockRecord({ data, original }),
    });
    return { send: () => handler(event.e), next: event.nextCount };
  }

  it.each(["", "legacy"])("兼容旧站 %s", mode => {
    const request = writer(mode, "posts", { board: "模型讨论", status: "published" });
    request.send();
    expect(request.next()).toBe(1);
  });

  it.each(["cn", "CN", "typo"])("部署值 %s 下超管不能绕过限制发言", mode => {
    for (const collection of ["comments", "private_messages", "posts"]) {
      const request = writer(mode, collection, { board: "求助问答", status: "published" });
      expect(request.send).toThrow(/国内版/);
      expect(request.next()).toBe(0);
    }
  });

  it("允许私人草稿与管理处置，禁止直接把历史论坛帖改成广场稿", () => {
    const old = { board: "模型讨论", status: "published" };
    const save = writer("cn", "posts", { ...old, status: "draft" });
    const remove = writer("cn", "posts", { ...old, status: "removed" }, old);
    for (const request of [save, remove]) {
      request.send();
      expect(request.next()).toBe(1);
    }
    expect(writer("cn", "posts", { ...old, board: "广场" }, old).send).toThrow(/广场/);
  });

  it("停用私信推送后，系统通知仍入队且两个事件均正常续链", () => {
    const env = { LEMO_EDITION: "cn", LEMO_PUSH_SECRET: "test".repeat(8) };
    const hook = loadHook("push.pb.js", { env });
    const app = makeApp();
    for (const name of ["private_messages", "notifications"]) {
      const event = makeRecordEvent({ app, collection: name });
      event.e.record = { collection: () => ({ name }), getString: () => "owner", getBool: () => false };
      handlerOf(hook, "onRecordAfterCreateSuccess", name)(event.e);
      expect(event.nextCount()).toBe(1);
    }
    expect(app.queries).toHaveLength(1);
    expect(app.queries[0].sql).toContain("activity=1");
    expect(app.queries[0].params.rev).toMatch(/^cn_/);
  });
});
