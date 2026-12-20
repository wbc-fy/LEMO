import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Client from "@alicloud/dypnsapi20170525";
import { POST } from "../src/app/api/internal/sms/route";

const secret = "t".repeat(40);
function request(action: string, key = secret) {
  return POST(new Request("http://localhost/api/internal/sms", {
    method: "POST", headers: { "x-lemo-internal-key": key },
    body: JSON.stringify({ action, phoneNumber: "13800000000", verifyCode: "123456", outId: "A".repeat(32) }),
  }));
}

describe("短信认证内部接口", () => {
  beforeEach(() => {
    vi.stubEnv("LEMO_INTERNAL_SECRET", secret);
    vi.stubEnv("LEMO_SMS_ENABLED", "1");
    vi.stubEnv("LEMO_SMS_KEY", "a".repeat(64));
    for (const name of ["ID", "SECRET", "SIGN", "TEMPLATE", "SCHEME"]) vi.stubEnv("LEMO_SMS_" + name, "test");
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

  it("拒绝外部请求和不完整配置", async () => {
    expect((await request("send", "wrong")).status).toBe(403);
    vi.stubEnv("LEMO_SMS_KEY", "");
    expect((await request("send")).status).toBe(503);
  });
  it("发送只返回成功标志，不回显供应商内容", async () => {
    const send = vi.spyOn(Client.prototype, "sendSmsVerifyCode").mockResolvedValue({
      body: { success: true, code: "OK", model: { verifyCode: "123456" } },
    } as never);
    expect(await (await request("send")).json()).toEqual({ ok: true });
    expect(send.mock.calls[0][0]).toMatchObject({ validTime: 300, returnVerifyCode: false, autoRetry: 0 });
  });
  it("只接受 PASS，凭据不含明文，异常不回显", async () => {
    const check = vi.spyOn(Client.prototype, "checkSmsVerifyCode");
    check.mockResolvedValueOnce({ body: { code: "OK", success: true, model: { verifyResult: "UNKNOWN" } } } as never);
    expect((await request("check")).status).toBe(400);
    check.mockResolvedValueOnce({ body: { code: "OK", success: true, model: { verifyResult: "PASS" } } } as never);
    const json = await (await request("check")).json();
    expect(json.receipt).toMatch(/^v1\./);
    expect(json.receipt).not.toContain("13800000000");
    check.mockRejectedValueOnce(new Error("13800000000"));
    expect(await (await request("check")).json()).toEqual({ ok: false });
  });
});
