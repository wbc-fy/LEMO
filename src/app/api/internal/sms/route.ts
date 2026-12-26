import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import Client, { CheckSmsVerifyCodeRequest, SendSmsVerifyCodeRequest } from "@alicloud/dypnsapi20170525";
import { $OpenApiUtil } from "@alicloud/openapi-core";

export const runtime = "nodejs";

// v1 为既有 AES-GCM 绑定凭据。只有完整性验证通过后才比较号码，不对外返回明文。
function matchesReceipt(receipt: unknown, phone: string, key: string) {
  if (typeof receipt !== "string" || !/^v1\.[\w-]{60,240}$/.test(receipt)) return false;
  try {
    const raw = Buffer.from(receipt.slice(3), "base64url");
    if (raw.toString("base64url") !== receipt.slice(3)) return false;
    const cipher = createDecipheriv("aes-256-gcm", Buffer.from(key, "hex"), raw.subarray(0, 12));
    cipher.setAuthTag(raw.subarray(12, 28));
    const data = JSON.parse(Buffer.concat([cipher.update(raw.subarray(28)), cipher.final()]).toString());
    return data.phoneNumber === phone && Number.isSafeInteger(data.at) && data.at > 0;
  } catch { return false; }
}

// 仅 PB 后端调用。凭据、手机号和验证码不可进入异常日志或客户端响应。
export async function POST(req: Request) {
  const env = process.env;
  const expected = Buffer.from(env.LEMO_INTERNAL_SECRET || "");
  const given = Buffer.from(req.headers.get("x-lemo-internal-key") || "");
  const fail = (status: number) => Response.json({ ok: false }, { status });
  if (expected.toString().trim().length < 32 || expected.length !== given.length || !timingSafeEqual(expected, given)) return fail(403);
  const key = env.LEMO_SMS_KEY || "";
  const signName = env.LEMO_SMS_SIGN;
  const registerTemplate = env.LEMO_SMS_TEMPLATE?.trim();
  const resetTemplate = env.LEMO_SMS_RESET_TEMPLATE?.trim();
  const bindTemplate = env.LEMO_SMS_BIND_TEMPLATE?.trim();
  // SDK 只会省略 null/undefined，不能把空串当成默认方案下发。
  const schemeName = env.LEMO_SMS_SCHEME?.trim();
  if (env.LEMO_SMS_ENABLED !== "1" || !/^[a-f0-9]{64}$/i.test(key) ||
      !env.LEMO_SMS_ID?.trim() || !env.LEMO_SMS_SECRET?.trim() || !signName?.trim() || registerTemplate !== "100001" || bindTemplate !== "100004" ||
      (schemeName && (Array.from(schemeName).length > 20 || /[\x00-\x1f\x7f]/.test(schemeName)))) return fail(503);
  try {
    const { action, purpose, receipt, phoneNumber, verifyCode, outId } = await req.json();
    if (typeof phoneNumber !== "string" || !/^1[3-9]\d{9}$/.test(phoneNumber) ||
        typeof outId !== "string" || !/^[a-zA-Z0-9]{32}$/.test(outId)) return fail(400);
    if (action === "match" || (action === "send" && purpose === "reset")) {
      if (resetTemplate !== "100003") return fail(503);
      const matched = matchesReceipt(receipt, phoneNumber, key);
      if (action === "match") return Response.json({ ok: true, matched, signName: signName.trim() });
      if (!matched) return fail(400);
    }
    const client = new Client(new $OpenApiUtil.Config({
      accessKeyId: env.LEMO_SMS_ID, accessKeySecret: env.LEMO_SMS_SECRET,
      endpoint: "dypnsapi.aliyuncs.com", connectTimeout: 3000, readTimeout: 5000,
    }));
    const common = { phoneNumber, countryCode: "86", outId, ...(schemeName ? { schemeName } : {}) };
    if (action === "send") {
      // 模板只由服务端按白名单选择。
      if (purpose !== "register" && purpose !== "bind" && purpose !== "reset") return fail(400);
      const templateCode = purpose === "reset" ? resetTemplate : purpose === "bind" ? bindTemplate : registerTemplate;
      const { body } = await client.sendSmsVerifyCode(new SendSmsVerifyCodeRequest({
        ...common, signName: signName.trim(), templateCode, templateParam: JSON.stringify({ code: "##code##", min: "5" }),
        validTime: 300, interval: 60, autoRetry: 0, codeLength: 6, codeType: 1,
        duplicatePolicy: 1, returnVerifyCode: false,
      }));
      if (body?.code !== "OK" || !body.success) return fail(503);
      return Response.json({ ok: true, signName: signName.trim() });
    }
    if (action !== "check" || typeof verifyCode !== "string" || !/^\d{6}$/.test(verifyCode)) return fail(400);
    const { body } = await client.checkSmsVerifyCode(new CheckSmsVerifyCodeRequest({ ...common, verifyCode }));
    if (body?.code !== "OK" || !body.success || body.model?.verifyResult !== "PASS") return fail(400);
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", Buffer.from(key, "hex"), iv);
    const data = Buffer.concat([cipher.update(JSON.stringify({ phoneNumber, at: Date.now() })), cipher.final()]);
    const binding = "v1." + Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64url");
    if (purpose === "phone-login") {
      const phoneKey = createHmac("sha256", Buffer.from(key, "hex")).update("lemo-phone-login:" + phoneNumber).digest("hex");
      return Response.json({ ok: true, receipt: binding, phoneKey });
    }
    return Response.json({ ok: true, receipt: binding });
  } catch {
    return fail(503);
  }
}
