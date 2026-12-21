// 手机号、验证码只在本次请求中使用。持久化挑战绑定手机号及注册/补验主体。
function settings() {
  const secret = $os.getenv("LEMO_INTERNAL_SECRET") || "";
  const url = $os.getenv("LEMO_VERIFY_URL") || "";
  if ($os.getenv("LEMO_SMS_ENABLED") !== "1" || secret.trim().length < 32 ||
      !url.endsWith("/api/turnstile/verify") || !/^[^<]/.test($os.getenv("TURNSTILE_SECRET") || "")) {
    throw new ApiError(503, "短信服务尚未配置");
  }
  return { secret, url };
}

function post(url, secret, body) {
  let res;
  try {
    res = $http.send({ url, method: "POST", timeout: 12,
      headers: { "Content-Type": "application/json", "X-Lemo-Internal-Key": secret },
      body: JSON.stringify(body) });
  } catch { throw new ApiError(503, "短信服务暂不可用"); }
  if (res.statusCode >= 500 || !res.json) throw new ApiError(503, "短信服务暂不可用");
  return res.statusCode === 200 && res.json.ok === true ? res.json : {};
}

function input(e, owner) {
  const { secret, url } = settings();
  const body = e.requestInfo().body || {};
  const phoneNumber = body.smsPhone;
  if (typeof phoneNumber !== "string" || !/^1[3-9]\d{9}$/.test(phoneNumber))
    throw new BadRequestError("请填写中国大陆手机号");
  const phone = $security.hs256("sms:" + phoneNumber, secret);
  const digest = $security.hs256(phone + ":" + owner, secret);
  const ip = $security.hs256("ip:" + e.realIP(), secret);
  return { secret, url, endpoint: url.replace(/turnstile\/verify$/, "internal/sms"), body, phoneNumber, phone, digest, ip };
}

function bucket(name, seconds, limit, env) {
  return { bucket: "sms:" + name, windowSeconds: seconds, limitEnv: env || "LEMO_SMS_FIXED_LIMIT",
    fallback: limit, message: "短信请求过多，请稍后重试" };
}

function send(e) {
  const binding = e.requestInfo().body.bindAccount === true;
  if (binding && (!e.auth || e.auth.collection().name !== "users")) throw new UnauthorizedError();
  if (binding && e.auth.getString("smsReceipt")) throw new BadRequestError("此账号已绑定手机号");
  const owner = binding ? "bind:" + e.auth.id : "register";
  const { secret, url, endpoint, body, phoneNumber, phone, digest, ip } = input(e, owner);
  const rate = require(__hooks + "/_ratecounters.js");
  rate.enforce(e, [bucket("pre:" + ip, 60, 10)]);
  const token = body.turnstileToken;
  if (typeof token !== "string" || !token || token.length > 2048 || post(url, secret, { token }).verified !== true)
    throw new BadRequestError("请重新完成人机验证");
  rate.enforce(e, [bucket("minute:" + phone, 60, 1), bucket("phone:" + phone, 86400, 5),
    bucket("ip:" + ip, 3600, 15), bucket("global", 86400, 100, "LEMO_SMS_DAILY_LIMIT")]);
  const outId = $security.randomString(32);
  const now = Date.now();
  e.app.db().newQuery("DELETE FROM lemo_sms WHERE expires <= {:now}").bind({ now }).execute();
  // 同号不同用途也只保留最近一次挑战。供应商确认前不可校验，失败仍占额度。
  e.app.db().newQuery("INSERT OR REPLACE INTO lemo_sms(phone,digest,nonce,expires,tries) VALUES({:phone},{:digest},{:outId},{:expires},5)")
    .bind({ phone, digest, outId, expires: now + 300000 }).execute();
  const purpose = binding ? "bind" : "register";
  const result = post(endpoint, secret, { action: "send", phoneNumber, outId, purpose });
  if (!result.ok || typeof result.signName !== "string" || !result.signName.trim())
    throw new ApiError(503, "短信发送失败，请稍后重试");
  const ready = e.app.db().newQuery("UPDATE lemo_sms SET tries=0 WHERE digest={:digest} AND nonce={:outId}")
    .bind({ digest, outId }).execute();
  if (ready.rowsAffected() !== 1) throw new BadRequestError("请使用最近发送的验证码");
  return e.json(200, { ok: true, signName: result.signName });
}

function check(e, owner) {
  const { secret, endpoint, body, phoneNumber, digest } = input(e, owner);
  const verifyCode = body.smsCode;
  const invalid = () => new BadRequestError("短信验证码错误、已失效或尝试次数过多");
  if (typeof verifyCode !== "string" || !/^\d{6}$/.test(verifyCode)) throw invalid();
  const state = new DynamicModel({ nonce: "" });
  const rows = arrayOf(state);
  e.app.db().newQuery("UPDATE lemo_sms SET tries=tries+1 WHERE digest={:digest} AND expires>{:now} AND tries<5 RETURNING nonce")
    .bind({ digest, now: Date.now() }).all(rows);
  if (!rows.length) throw invalid();
  const outId = rows[0].nonce;
  const result = post(endpoint, secret, { action: "check", phoneNumber, outId, verifyCode });
  if (!result.ok || typeof result.receipt !== "string" || !/^v1\.[\w-]{60,240}$/.test(result.receipt)) throw invalid();
  const consumed = e.app.db().newQuery("DELETE FROM lemo_sms WHERE digest={:digest} AND nonce={:outId} AND expires>{:now}")
    .bind({ digest, outId, now: Date.now() }).execute();
  if (consumed.rowsAffected() !== 1) throw invalid();
  return result.receipt;
}

module.exports = { send, check };
