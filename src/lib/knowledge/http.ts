import "server-only";

/**
 * 有界响应体读取（S1/S2 共用）。
 *
 * 为什么抽出来：知识检索与健康核验都要读 HTTP 响应体，若各自实现一份，超时/取消/体积上限
 * 的缺陷会出现两次（上一轮就是 `.catch(() => null)` 把 AbortError 吞成 schema_error）。
 *
 * 约定：
 * - 超过 `MAX_BODY_BYTES` 立即停止读取并**取消流**，抛 `BodyTooLargeError`；
 * - 读取过程不额外等待清理：取消流是"发起即返回"，不会把调用预算拖长；
 * - 不吞 AbortError：超时/取消原样抛出，由上层区分 timeout 与 aborted。
 */

/** 响应体体积上限（字节）。单个字段的长度上限由各契约自己校验，两者不是一回事。 */
export const MAX_BODY_BYTES = 256 * 1024;

export class BodyTooLargeError extends Error {
  constructor(public readonly limit: number = MAX_BODY_BYTES) {
    super(`响应体超过 ${limit} 字节上限`);
    this.name = "BodyTooLargeError";
  }
}

/** 主动丢弃响应体，避免连接被未消费的流占住（不等待，失败即忽略）。 */
export function discardBody(response: Response): void {
  try {
    void response.body?.cancel().catch(() => {});
  } catch {
    /* 已消费或已关闭 */
  }
}

/**
 * 在预算内读取响应体：
 * - 逐块累加，超过上限立刻 `cancel()` 并抛 `BodyTooLargeError`；
 * - 超时/取消时抛出原始 AbortError，**不吞**；
 * - 结束/异常都释放读锁。
 */
export async function readBodyWithBudget(
  response: Response,
  options: { signal?: AbortSignal; limit?: number } = {},
): Promise<string> {
  const limit = options.limit ?? MAX_BODY_BYTES;
  const body = response.body;
  if (!body) {
    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > limit) throw new BodyTooLargeError(limit);
    return text;
  }

  const reader = body.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        // 立即停读并取消流：不排空剩余字节，也不等待取消完成
        void reader.cancel().catch(() => {});
        throw new BodyTooLargeError(limit);
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return text;
  } finally {
    try {
      reader.releaseLock();
    } catch {
      /* 已经释放 */
    }
    if (options.signal?.aborted) discardBody(response);
  }
}
