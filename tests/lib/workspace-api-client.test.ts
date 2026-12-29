import { afterEach, describe, expect, it, vi } from "vitest";
import * as records from "@lemo/api-client/records";
import { timeoutSignal } from "@lemo/api-client/timeoutSignal";
import * as legacy from "../../src/lib/api/core/records";
import { timeoutSignal as legacyTimeout } from "../../src/lib/timeoutSignal";

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("公共请求工具", () => {
  it("原入口复用包实现，过滤值保留引号与反斜杠", () => {
    expect(legacy.q).toBe(records.q);
    expect(legacy.rk).toBe(records.rk);
    expect(records.q('a\\b"c')).toBe('"a\\\\b\\"c"');
  });

  it("只为未指定请求键的查询生成键，保留信号和显式空值", () => {
    const options = Object.freeze({ fields: "id", signal: new AbortController().signal });
    const result = records.readOptions(options);
    expect(result.signal).toBe(options.signal);
    expect(result.requestKey).toMatch(/^lemo_/);
    for (const requestKey of [null, "", "detail"]) {
      expect(records.readOptions({ ...options, requestKey }).requestKey).toBe(requestKey);
    }
  });

  it("优先采用非空旧编号，按首次出现顺序去重并保留主列表记录", () => {
    expect(legacy.withId).toBe(records.withId);
    expect(legacy.mergeById).toBe(records.mergeById);
    const row = { id: "pb", legacyId: "client" };
    const other = { id: "other", legacyId: "" };
    const mapped = records.withId(row);
    expect(mapped.id).toBe("client");
    expect(row.id).toBe("pb");
    expect(records.withId(other)).toBe(other);
    expect(records.mergeById([row], [{ ...row, legacyId: "old" }, other, { id: "", legacyId: "" }]))
      .toEqual([row, other]);
  });

  it("兼容两种字段错误层次及旧版文本，普通校验错误不视为冲突", () => {
    expect(legacy.isUniqueConflict).toBe(records.isUniqueConflict);
    const fields = { owner: { code: "validation_not_unique" } };
    expect(records.isUniqueConflict({ response: fields })).toBe(true);
    expect(records.isUniqueConflict({ response: { data: fields } })).toBe(true);
    expect(records.isUniqueConflict(new Error("UNIQUE constraint failed"))).toBe(true);
    expect(records.isUniqueConflict({ response: { data: { owner: { code: "required" } } } })).toBe(false);
    expect(records.isUniqueConflict(null)).toBe(false);
  });

  it("优先使用原生超时信号", () => {
    expect(legacyTimeout).toBe(timeoutSignal);
    const signal = new AbortController().signal;
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(signal);
    expect(timeoutSignal(123)).toBe(signal);
    expect(timeout).toHaveBeenCalledWith(123);
  });

  it("缺少静态方法的 WebView 在指定毫秒数后取消", () => {
    vi.useFakeTimers();
    vi.stubGlobal("AbortSignal", {});
    const signal = timeoutSignal(50);
    vi.advanceTimersByTime(49);
    expect(signal.aborted).toBe(false);
    vi.advanceTimersByTime(1);
    expect(signal.aborted).toBe(true);
  });
});
