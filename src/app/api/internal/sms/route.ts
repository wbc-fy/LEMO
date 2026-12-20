import { createCipheriv, randomBytes, timingSafeEqual } from "node:crypto";
import Client, { CheckSmsVerifyCodeRequest, SendSmsVerifyCodeRequest } from "@alicloud/dypnsapi20170525";
import { $OpenApiUtil } from "@alicloud/openapi-core";

export const runtime = "nodejs";

// 仅 PB 后端调用。凭据、手机号和验证码不可进入异常日志或客户端响应。
export async function POST(req: Request) {
  const env = process.env;
  const expected = Buffer.from(env.LEMO_INTERNAL_SECRET || "");
  const given = Buffer.from(req.headers.get("x-lemo-internal-key") || "");
  const fail = (status: number) => Response.json({ ok: false }, { status });
  if (expected.toString().trim().length < 32 || expected.length !== given.length || !timingSafeEqual(expected, given)) return fail(403);
  const key = env.LEMO_SMS_KEY || "";
  const signName = env.LEMO_SMS_SIGN;
  const templateCode = env.LEMO_SMS_TEMPLATE;
  // SDK 只会省略 null/undefined，不能把空串当成默认方案下发。
  const schemeName = env.LEMO_SMS_SCHEME?.trim();
  if (env.LEMO_SMS_ENABLED !== "1" || !/^[a-f0-9]{64}$/i.test(key) ||
      !env.LEMO_SMS_ID?.trim() || !env.LEMO_SMS_SECRET?.trim() || !signName?.trim() || !templateCode?.trim() ||
      (schemeName && (Array.from(schemeName).length > 20 || /[\x00-\x1f\x7f]/.test(schemeName)))) return fail(503);
  try {
    const { action, phoneNumber, verifyCode, outId } = await req.json();
    if (typeof phoneNumber !== "string" || !/^1[3-9]\d{9}$/.test(phoneNumber) ||
        typeof outId !== "string" || !/^[a-zA-Z0-9]{32}$/.test(outId)) return fail(400);
    const client = new Client(new $OpenApiUtil.Config({
      accessKeyId: env.LEMO_SMS_ID, accessKeySecret: env.LEMO_SMS_SECRET,
      endpoint: "dypnsapi.aliyuncs.com", connectTimeout: 3000, readTimeout: 5000,
    }));
    const common = { phoneNumber, countryCode: "86", outId, ...(schemeName ? { schemeName } : {}) };
    if (action === "send") {
      const { body } = await client.sendSmsVerifyCode(new SendSmsVerifyCodeRequest({
        ...common, signName: signName.trim(), templateCode: templateCode.trim(), templateParam: JSON.stringify({ code: "##code##", min: "5" }),
        validTime: 300, interval: 60, autoRetry: 0, codeLength: 6, codeType: 1,
        duplicatePolicy: 1, returnVerifyCode: false,
      }));
      if (body?.code !== "OK" || !body.success) return fail(503);
      return Response.json({ ok: true });
    }
    if (action !== "check" || typeof verifyCode !== "string" || !/^\d{6}$/.test(verifyCode)) return fail(400);
    const { body } = await client.checkSmsVerifyCode(new CheckSmsVerifyCodeRequest({ ...common, verifyCode }));
    if (body?.code !== "OK" || !body.success || body.model?.verifyResult !== "PASS") return fail(400);
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", Buffer.from(key, "hex"), iv);
    const data = Buffer.concat([cipher.update(JSON.stringify({ phoneNumber, at: Date.now() })), cipher.final()]);
    return Response.json({ ok: true, receipt: "v1." + Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64url") });
  } catch {
    return fail(503);
  }
}
