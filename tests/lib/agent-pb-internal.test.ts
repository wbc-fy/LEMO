import { afterEach, describe, expect, it } from "vitest";

import { attachInternalKey } from "../../src/lib/agent/pbInternal";

const ORIGINAL = process.env.LEMO_INTERNAL_SECRET;

afterEach(() => {
  if (ORIGINAL === undefined) delete process.env.LEMO_INTERNAL_SECRET;
  else process.env.LEMO_INTERNAL_SECRET = ORIGINAL;
});

function fakePb() {
  return {} as {
    beforeSend?: (url: string, options: { headers?: Record<string, string> }) => {
      url: string;
      options: { headers?: Record<string, string> };
    };
  };
}

describe("R2 可信服务端 PB 内部凭证头", () => {
  it("配置 secret 时给所有 PB 请求补内部头，且保留原有 headers", () => {
    process.env.LEMO_INTERNAL_SECRET = "s3cret-key-0123456789";
    const pb = fakePb();
    attachInternalKey(pb as never);
    expect(typeof pb.beforeSend).toBe("function");
    const result = pb.beforeSend!("http://pb/api", { headers: { "X-Other": "1" } });
    expect(result.options.headers).toEqual({
      "X-Other": "1",
      "X-Lemo-Internal-Key": "s3cret-key-0123456789",
    });
  });

  it("未配置 secret 时不注入（本地靠 LEMO_INTERNAL_ALLOW_OPEN 显式开关）", () => {
    delete process.env.LEMO_INTERNAL_SECRET;
    const pb = fakePb();
    attachInternalKey(pb as never);
    expect(pb.beforeSend).toBeUndefined();
  });
});
