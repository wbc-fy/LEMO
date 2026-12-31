import { afterEach, expect, it, vi } from "vitest";

import { connect } from "../../scripts/lib/cdp.mjs";
import { percentile } from "../../scripts/lib/percentile.mjs";
import { waitHealth } from "../../scripts/lib/test-pocketbase.mjs";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("验证脚本共用命令配对，乱序响应不吞事件，断开后拒绝挂起及新增命令", async () => {
  const socket = {
    send: vi.fn(),
    onopen: vi.fn(),
    onclose: vi.fn(),
    onmessage: vi.fn(),
  };
  vi.stubGlobal("WebSocket", class { constructor() { return socket; } });
  const opening = connect("ws://example.invalid");
  socket.onopen();
  const { send, on } = await opening;
  const listener = vi.fn();
  on(listener);
  const first = send("Page.enable");
  const second = send("Page.navigate", { url: "about:blank" });
  const messages = socket.send.mock.calls.map(([text]) => JSON.parse(text));
  expect(messages[1]).toMatchObject({ method: "Page.navigate", params: { url: "about:blank" } });
  const emit = (value: unknown) => socket.onmessage({ data: JSON.stringify(value) });
  emit({ id: messages[1].id, result: { frameId: "main" } });
  emit({ method: "Page.loadEventFired" });
  emit({ id: messages[0].id, error: { message: "拒绝" } });
  await expect(first).rejects.toThrow("拒绝");
  await expect(second).resolves.toEqual({ frameId: "main" });
  expect(listener).toHaveBeenCalledTimes(1);
  expect(listener).toHaveBeenCalledWith({ method: "Page.loadEventFired" });
  const pending = send("Page.enable");
  socket.onclose();
  await expect(pending).rejects.toThrow("连接已关闭");
  await expect(send("Page.enable")).rejects.toThrow("连接已关闭");
});

it("知识报告过滤缺失值，命中实测样本时保留原精度", () => {
  const values = [6, 1.125, NaN, 4.125];
  expect(percentile([], 0.5)).toBeNull();
  expect(percentile(values, 0.5)).toBe(4.125);
  expect(percentile(values, 0.75)).toBe(5.1);
  expect(values).toEqual([6, 1.125, NaN, 4.125]);
});

it("临时库健康探测兼容启动异常和未就绪状态，耗尽演练指定次数时失败", async () => {
  vi.useFakeTimers();
  const fetch = vi.fn().mockRejectedValueOnce(new Error("启动中"))
    .mockResolvedValueOnce({ ok: false }).mockResolvedValueOnce({ ok: true });
  vi.stubGlobal("fetch", fetch);
  const base = "http://127.0.0.1:12345";
  const ready = waitHealth(base, 3);
  await vi.advanceTimersByTimeAsync(500);
  await expect(ready).resolves.toBe(true);
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(fetch).toHaveBeenCalledWith(base + "/api/health", { signal: expect.any(AbortSignal) });
  fetch.mockClear().mockResolvedValue({ ok: false });
  const failed = expect(waitHealth(base, 2)).rejects.toThrow("临时 PocketBase 未就绪");
  await vi.advanceTimersByTimeAsync(500);
  await failed;
  expect(fetch).toHaveBeenCalledTimes(2);
});
