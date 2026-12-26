import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Client from "@alicloud/dypnsapi20170525";
import { POST } from "../src/app/api/internal/sms/route";

const secret = "t".repeat(40);
function request(action: string, key = secret, purpose: string | null = "register", receipt?: string, phoneNumber = "13800000000") {
  return POST(new Request("http://localhost/api/internal/sms", {
    method: "POST", headers: { "x-lemo-internal-key": key },
    body: JSON.stringify({ action, purpose: purpose ?? undefined, templateCode: "100003", phoneNumber, receipt, verifyCode: "123456", outId: "A".repeat(32) }),
  }));
}

describe("短信认证内部接口", () => {
  beforeEach(() => {
    // 保留实际 SDK 校验和序列化，只在最后的传输边界拦截，任何用例都不能联网。
    vi.spyOn(Client.prototype, "callApi").mockRejectedValue(new Error("未设置模拟响应"));
    vi.stubEnv("LEMO_INTERNAL_SECRET", secret);
    vi.stubEnv("LEMO_SMS_ENABLED", "1");
    vi.stubEnv("LEMO_SMS_KEY", "a".repeat(64));
    for (const name of ["ID", "SECRET", "SCHEME"]) vi.stubEnv("LEMO_SMS_" + name, "test");
    vi.stubEnv("LEMO_SMS_SIGN", "恒创联众科技");
    vi.stubEnv("LEMO_SMS_TEMPLATE", "100001");
    vi.stubEnv("LEMO_SMS_BIND_TEMPLATE", "100004");
    vi.stubEnv("LEMO_SMS_RESET_TEMPLATE", "100003");
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

  it.each([
    [undefined, undefined], ["", undefined], ["  ", undefined], ["  乐模测试  ", "乐模测试"],
  ])("SDK 发送和校验一致使用方案 %j", async (configured, expected) => {
    vi.stubEnv("LEMO_SMS_SCHEME", configured);
    const transport = vi.mocked(Client.prototype.callApi);
    transport.mockResolvedValue({ body: { Code: "OK", Success: true, Model: { VerifyResult: "PASS" } } });
    expect((await request("send")).status).toBe(200);
    expect((await request("check")).status).toBe(200);
    expect(transport.mock.calls.map(([params]) => params.action)).toEqual(["SendSmsVerifyCode", "CheckSmsVerifyCode"]);
    for (const [, req] of transport.mock.calls) {
      expect(req.query).toMatchObject({ CountryCode: "86", OutId: "A".repeat(32) });
      if (expected) expect(req.query).toHaveProperty("SchemeName", expected);
      else expect(req.query).not.toHaveProperty("SchemeName");
    }
    expect(transport.mock.calls[0][1].query).toMatchObject({
      SignName: "恒创联众科技", TemplateCode: "100001", TemplateParam: JSON.stringify({ code: "##code##", min: "5" }),
      ValidTime: "300", Interval: "60", CodeLength: "6", DuplicatePolicy: "1", ReturnVerifyCode: "false",
    });
    expect(transport.mock.calls[1][1].query).toHaveProperty("VerifyCode", "123456");
  });

  it("仅手机号登录校验返回独立、稳定的内部索引", async () => {
    vi.mocked(Client.prototype.callApi).mockResolvedValue({ body: { Code: "OK", Success: true, Model: { VerifyResult: "PASS" } } });
    const login = async (phone?: string) => (await request("check", secret, "phone-login", undefined, phone)).json();
    const first = await login();
    const second = await login();
    expect(first.phoneKey).toMatch(/^[a-f0-9]{64}$/);
    expect(second.phoneKey).toBe(first.phoneKey);
    expect(second.receipt).not.toBe(first.receipt);
    expect((await login("13900000000")).phoneKey).not.toBe(first.phoneKey);
    expect(await (await request("check")).json()).not.toHaveProperty("phoneKey");
  });

  it("绑定模板独立，客户端模板无效，拒绝缺失用途或无绑定凭据的重置", async () => {
    const transport = vi.mocked(Client.prototype.callApi);
    transport.mockResolvedValue({ body: { Code: "OK", Success: true } });
    expect((await request("send", secret, "bind")).status).toBe(200);
    expect(transport.mock.calls[0][1].query).toMatchObject({ SignName: "恒创联众科技", TemplateCode: "100004" });
    for (const purpose of [null, "reset", "other"]) expect((await request("send", secret, purpose)).status).toBe(400);
    vi.stubEnv("LEMO_SMS_BIND_TEMPLATE", "100001");
    expect((await request("send", secret, "bind")).status).toBe(503);
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("只有既有加密凭据匹配时才能使用 100003，匹配不访问供应商", async () => {
    const transport = vi.mocked(Client.prototype.callApi);
    transport.mockResolvedValue({ body: { Code: "OK", Success: true, Model: { VerifyResult: "PASS" } } });
    const { receipt } = await (await request("check")).json();
    transport.mockClear();
    expect(await (await request("match", secret, "reset", receipt)).json()).toEqual({
      ok: true, matched: true, signName: "恒创联众科技",
    });
    const corrupt = receipt.slice(0, 10) + (receipt[10] === "A" ? "B" : "A") + receipt.slice(11);
    for (const [value, number] of [[corrupt, undefined], ["", undefined], [receipt, "13900000000"]]) {
      expect((await (await request("match", secret, "reset", value, number)).json()).matched).toBe(false);
      expect((await request("send", secret, "reset", value, number)).status).toBe(400);
    }
    expect((await request("send", secret, "reset", receipt)).status).toBe(200);
    expect(transport.mock.calls[0][1].query).toMatchObject({ TemplateCode: "100003", SignName: "恒创联众科技" });
    for (const wrong of ["100004", undefined]) {
      vi.stubEnv("LEMO_SMS_RESET_TEMPLATE", wrong);
      expect((await request("send", secret, "reset", receipt)).status).toBe(503);
    }
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("停用、未知开关、无效方案和缺少必填配置时不发出请求", async () => {
    for (const flag of [undefined, "0", "true"]) {
      vi.stubEnv("LEMO_SMS_ENABLED", flag);
      expect((await request("send")).status).toBe(503);
    }
    vi.stubEnv("LEMO_SMS_ENABLED", "1");
    for (const invalid of ["x".repeat(21), "a\nb"]) {
      vi.stubEnv("LEMO_SMS_SCHEME", invalid);
      expect((await request("send")).status).toBe(503);
      expect((await request("check")).status).toBe(503);
    }
    vi.stubEnv("LEMO_SMS_SCHEME", "");
    for (const name of ["ID", "SECRET", "SIGN", "TEMPLATE", "BIND_TEMPLATE", "KEY"]) {
      const previous = process.env["LEMO_SMS_" + name];
      vi.stubEnv("LEMO_SMS_" + name, "");
      expect((await request("send")).status).toBe(503);
      vi.stubEnv("LEMO_SMS_" + name, previous);
    }
    expect(Client.prototype.callApi).not.toHaveBeenCalled();
  });

  it("拒绝外部请求和不完整配置", async () => {
    expect((await request("send", "wrong")).status).toBe(403);
    vi.stubEnv("LEMO_SMS_KEY", "");
    expect((await request("send")).status).toBe(503);
  });
  it("发送只返回成功标志和签名，不回显供应商内容", async () => {
    const send = vi.spyOn(Client.prototype, "sendSmsVerifyCode").mockResolvedValue({
      body: { success: true, code: "OK", model: { verifyCode: "123456" } },
    } as never);
    expect(await (await request("send")).json()).toEqual({ ok: true, signName: "恒创联众科技" });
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
