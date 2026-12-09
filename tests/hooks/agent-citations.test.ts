import { describe, expect, it } from "vitest";

import { authOf, handlerOf, loadHook, makeApp, makeRecordEvent, MockRecord } from "./_harness";

/**
 * P2-E：agent_messages.citations 防伪造闸门。
 * 真实路由由 Next 服务端写 citations；浏览器直连 PB 不带内部凭证时必须被清空。
 */
const CREATE = "onRecordCreateRequest";
const UPDATE = "onRecordUpdateRequest";
const SECRET = "s3cret-key-0123456789";

function record(citations: unknown = [{ marker: "S1" }]) {
  return new MockRecord({ collection: "agent_messages", data: { role: "assistant", content: "答案 [S1]", citations } });
}

function run(
  event: typeof CREATE | typeof UPDATE,
  opts: {
    env?: Record<string, string>;
    headers?: Record<string, string>;
    record?: MockRecord | null;
    auth?: MockRecord;
  } = {},
) {
  const hook = loadHook("agent-citations.pb.js", { env: opts.env ?? {} });
  const handler = handlerOf(hook, event, "agent_messages");
  const ev = makeRecordEvent({
    app: makeApp(),
    record: opts.record === undefined ? record() : opts.record,
    auth: opts.auth ?? authOf({}, { id: "u1" }),
    headers: opts.headers,
  });
  handler(ev.e);
  return { rec: ev.e.record as MockRecord | null, nextCount: ev.nextCount };
}

describe("agent_messages.citations 防伪造", () => {
  it("配置 secret 时：带正确内部头放行；缺失/错误头清空 citations，且恒 next", () => {
    const secretEnv = { LEMO_INTERNAL_SECRET: SECRET };
    const ok = run(CREATE, { env: secretEnv, headers: { "X-Lemo-Internal-Key": SECRET } });
    expect(ok.rec?.get("citations")).toEqual([{ marker: "S1" }]);
    expect(ok.nextCount()).toBe(1);

    for (const headers of [undefined, { "X-Lemo-Internal-Key": "wrong" }]) {
      const denied = run(UPDATE, { env: secretEnv, headers });
      expect(denied.rec?.get("citations")).toBeNull();
      expect(denied.nextCount()).toBe(1);
    }
  });

  it("未配置 secret：只有 LEMO_INTERNAL_ALLOW_OPEN=1 才放行", () => {
    expect(run(CREATE, { env: {} }).rec?.get("citations")).toBeNull();
    expect(run(CREATE, { env: { LEMO_INTERNAL_ALLOW_OPEN: "1" } }).rec?.get("citations")).not.toBeNull();
  });

  it("超管直写视为可信（运维/迁移）", () => {
    const out = run(UPDATE, {
      env: { LEMO_INTERNAL_SECRET: SECRET },
      auth: authOf({ isAdmin: true }, { id: "adm", superuser: true }),
    });
    expect(out.rec?.get("citations")).not.toBeNull();
  });

  it("客户端改正文时旧 citations 一并清空，避免正文与来源不一致", () => {
    const rec = new MockRecord({
      collection: "agent_messages",
      data: { content: "被改过的正文", citations: [{ marker: "S1" }] },
      original: { content: "原正文", citations: [{ marker: "S1" }] },
    });
    const out = run(UPDATE, { env: {}, record: rec });
    expect(out.rec?.get("citations")).toBeNull();
    expect(out.nextCount()).toBe(1);
  });

  it("无 record 时失败关闭（拒绝写入，不 next）", () => {
    const hook = loadHook("agent-citations.pb.js", { env: { LEMO_INTERNAL_SECRET: SECRET } });
    const handler = handlerOf(hook, CREATE, "agent_messages");
    const empty = makeRecordEvent({ app: makeApp(), record: null });
    expect(() => handler(empty.e)).toThrow(/消息记录不可用/);
    expect(empty.nextCount()).toBe(0);
  });

  it("requestInfo 异常时清除 citations 并放行（不保留伪造值）", () => {
    const hook = loadHook("agent-citations.pb.js", { env: { LEMO_INTERNAL_SECRET: SECRET } });
    const handler = handlerOf(hook, CREATE, "agent_messages");
    const ev = makeRecordEvent({ app: makeApp(), record: record() });
    (ev.e as { requestInfo: () => never }).requestInfo = () => {
      throw new Error("mock: requestInfo 崩溃");
    };
    expect(() => handler(ev.e)).not.toThrow();
    expect((ev.e.record as MockRecord).get("citations")).toBeNull();
    expect(ev.nextCount()).toBe(1);
  });

  it("无法安全清除非可信引用时拒绝写入（不静默放行）", () => {
    const hook = loadHook("agent-citations.pb.js", { env: { LEMO_INTERNAL_SECRET: SECRET } });
    const handler = handlerOf(hook, CREATE, "agent_messages");
    const rec = record();
    rec.set = () => {
      throw new Error("mock: schema 不可写");
    };
    const ev = makeRecordEvent({ app: makeApp(), record: rec });
    expect(() => handler(ev.e)).toThrow(/无法安全清除/);
    expect(ev.nextCount()).toBe(0);
  });
});
