import { expect, it, vi } from "vitest";
import { readChatRequest, resolvePageContext } from "@/lib/agent/chat/request";
import { prepareHistory } from "../../services/ai/chat/history";
import { chatEvents } from "../../services/ai/chat/events";
import { imageLimit, PHOTO_MARK, CABINET_MARK } from "@/lib/agent/memory";

it("流式请求超过总字节限制即取消读取，不进入生成", async () => {
  const cancel = vi.fn();
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(imageLimit));
      controller.enqueue(new Uint8Array(32001));
    },
    cancel,
  });
  const result = await readChatRequest({ body } as Request);
  expect(result).toMatchObject({ status: 413 });
  expect(cancel).toHaveBeenCalledOnce();
});

it("上下文拒绝非页面属性，受限制的资源名不写入问题", async () => {
  const getOne = vi.fn().mockRejectedValue({ status: 403 });
  const pb = { collection: vi.fn(() => ({ getOne })) } as unknown as Parameters<typeof resolvePageContext>[0];
  expect(await resolvePageContext(pb, { page: "constructor" })).toBeUndefined();
  expect(await resolvePageContext(pb, { page: "/build", modelId: "a".repeat(15) })).toEqual({ page: "3D 预拼装" });
  expect(getOne).toHaveBeenCalledOnce();
});

it("重新生成只采用当前轮可信问题，不能误删前一轮或重复授权私人附件", () => {
  const question = { id: "q", role: "user", content: "本轮" };
  const answer = { id: "a", role: "assistant", content: "回答" };
  const rows = [{ ...question, id: "old-q" }, { ...answer, id: "old-a" }, question];
  expect(prepareHistory(rows, "客户端输入", true)).toMatchObject({ question: "本轮", supersededIds: [] });
  expect(prepareHistory([...rows, answer, { ...answer, id: "b" }], "", true))
    .toMatchObject({ question: "本轮", supersededIds: ["a", "b"], prior: { id: "old-a" } });
  for (const mark of [PHOTO_MARK, CABINET_MARK]) {
    expect(prepareHistory([{ ...question, content: mark + "资料" }], "", true)).toEqual({ error: "attachment" });
  }
});

it("流断开后不再向控制器写入，不抛出清理异常", () => {
  const enqueue = vi.fn(() => { throw Error("closed"); });
  const close = vi.fn();
  const stream = chatEvents({ enqueue, close } as unknown as ReadableStreamDefaultController<Uint8Array>);
  stream.send("start", {});
  stream.send("done", {});
  stream.close();
  expect(enqueue).toHaveBeenCalledOnce();
  expect(close).not.toHaveBeenCalled();
});
