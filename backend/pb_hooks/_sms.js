// 手机号、验证码只在本次请求中使用。挑战绑定手机号、用途和对应账号状态。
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

function verifyHuman(e, ctx) {
  const rate = require(__hooks + "/_ratecounters.js");
  rate.enforce(e, [bucket("pre:" + ctx.ip, 60, 10)]);
  const token = ctx.body.turnstileToken;
  if (typeof token !== "string" || !token || token.length > 2048 ||
      post(ctx.url, ctx.secret, { token }).verified !== true)
    throw new BadRequestError("请重新完成人机验证");
}

function send(e) {
  const binding = e.requestInfo().body.bindAccount === true;
  if(!binding)require(__hooks+"/_youth.js").registration(e.requestInfo().body,$os.getenv("LEMO_SECURITY_STRICT")==="1");
  if (binding && (!e.auth || e.auth.collection().name !== "users")) throw new UnauthorizedError();
  if (binding && e.auth.getString("smsReceipt")) throw new BadRequestError("此账号已绑定手机号");
  const owner = binding ? "bind:" + e.auth.id : "register";
  const ctx = input(e, owner);
  verifyHuman(e, ctx);
  limitSend(e, ctx);
  return e.json(200, issue(e, ctx, binding ? "bind" : "register"));
}

function limitSend(e, { phone, ip }) {
  require(__hooks + "/_ratecounters.js").enforce(e, [
    bucket("minute:" + phone, 60, 1), bucket("phone:" + phone, 86400, 5),
    bucket("ip:" + ip, 3600, 15), bucket("global", 86400, 100, "LEMO_SMS_DAILY_LIMIT")]);
}

function issue(e, { phone, digest, endpoint, secret, phoneNumber }, purpose, receipt) {
  const outId = $security.randomString(32);
  const now = Date.now();
  e.app.db().newQuery("DELETE FROM lemo_sms WHERE expires <= {:now}").bind({ now }).execute();
  // 同号不同用途也只保留最近一次挑战。供应商确认前不可校验，失败仍占额度。
  e.app.db().newQuery("INSERT OR REPLACE INTO lemo_sms(phone,digest,nonce,expires,tries) VALUES({:phone},{:digest},{:outId},{:expires},5)")
    .bind({ phone, digest, outId, expires: now + 300000 }).execute();
  const result = post(endpoint, secret, { action: "send", phoneNumber, outId, purpose, receipt });
  if (!result.ok || typeof result.signName !== "string" || !result.signName.trim())
    throw new ApiError(503, "短信发送失败，请稍后重试");
  const ready = e.app.db().newQuery("UPDATE lemo_sms SET tries=0 WHERE digest={:digest} AND nonce={:outId}")
    .bind({ digest, outId }).execute();
  if (ready.rowsAffected() !== 1) throw new BadRequestError("请使用最近发送的验证码");
  return { ok: true, signName: result.signName };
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
  const result = post(endpoint, secret, { action: "check", phoneNumber, outId, verifyCode,
    purpose: owner === "phone-login" ? owner : undefined });
  if (!result.ok || typeof result.receipt !== "string" || !/^v1\.[\w-]{60,240}$/.test(result.receipt)) throw invalid();
  const consumed = e.app.db().newQuery("DELETE FROM lemo_sms WHERE digest={:digest} AND nonce={:outId} AND expires>{:now}")
    .bind({ digest, outId, now: Date.now() }).execute();
  if (consumed.rowsAffected() !== 1) throw invalid();
  if (owner === "phone-login") {
    if (typeof result.phoneKey !== "string" || !/^[a-f0-9]{64}$/.test(result.phoneKey))
      throw new ApiError(503, "手机号登录暂不可用");
    return { receipt: result.receipt, phoneKey: result.phoneKey };
  }
  return result.receipt;
}

function phoneInput(e) {
  const ctx = input(e, "phone-login");
  if (ctx.body.acceptedRevision !== require(__hooks + "/_youth.js").version)
    throw new BadRequestError("请刷新页面，重新阅读并同意最新隐私政策与用户协议");
  return ctx;
}

function phoneSend(e) {
  const ctx = phoneInput(e);
  verifyHuman(e, ctx);
  limitSend(e, ctx);
  return e.json(200, issue(e, ctx, "register"));
}

function phoneAuth(e) {
  const { ip, phone, body } = phoneInput(e);
  require(__hooks + "/_ratecounters.js").enforce(e, [
    bucket("login-ip:" + ip, 600, 30), bucket("login-phone:" + phone, 600, 10),
  ]);
  const { receipt, phoneKey } = check(e, "phone-login");
  let user;
  e.app.runInTransaction(tx => {
    const rows = arrayOf(new DynamicModel({ owner: "" }));
    tx.db().newQuery("SELECT owner FROM lemo_phone_login WHERE phoneKey={:phoneKey}").bind({ phoneKey }).all(rows);
    if (rows.length) {
      user = tx.findRecordById("users", rows[0].owner);
      if (!eligible(user) || !["", "unknown", "member"].includes(user.getString("accountClass")) || user.getBool("platformSample"))
        throw new ForbiddenError("此账号暂不支持手机号登录");
      return;
    }
    // 只使用服务端生成的普通账号字段，绝不合并请求中的身份、年龄或权限。
    user = new Record(tx.findCollectionByNameOrId("users"));
    user.set("handle", "lm_" + $security.randomString(12).toLowerCase());
    user.set("name", "乐模用户");
    user.setPassword($security.randomString(48));
    user.set("smsReceipt", receipt);
    user.set("youthBand", "pending");
    user.set("signupPolicy", body.acceptedRevision);
    tx.save(user);
    tx.db().newQuery("INSERT INTO lemo_phone_login(phoneKey,owner) VALUES({:phoneKey},{:owner})")
      .bind({ phoneKey, owner: user.id }).execute();
  });
  return $apis.recordAuthResponse(e, user, "otp");
}

// 找回专用入口。客户端不能指定账号 ID、绑定凭据或短信模板。
function recoveryInput(e) {
  const ctx = input(e, "");
  const handle = typeof ctx.body.handle === "string" ? ctx.body.handle.trim().toLowerCase() : "";
  if (!/^[a-z0-9_]{3,20}$/.test(handle)) throw new BadRequestError("请填写正确的乐模号");
  ctx.handle = handle;
  ctx.account = $security.hs256("handle:" + handle, ctx.secret);
  return ctx;
}

function eligible(user) {
  return user && user.getString("smsReceipt") && !user.getBool("isAdmin") &&
    !user.getBool("servicePaused") && !user.getBool("isBanned") && !user.getBool("official") &&
    user.getString("email").toLowerCase() !== "demo@lemo.local";
}

function lookup(app, handle) {
  const rows = app.findRecordsByFilter("users", "handle = {:handle}", "", 2, 0, { handle });
  return rows.length === 1 && eligible(rows[0]) ? rows[0] : null;
}

// 绑定记录、乐模号或密码发生变化时，旧挑战立即失效。
function recoveryOwner(user, secret) {
  return "reset:" + $security.hs256(JSON.stringify([user.id, user.getString("handle"),
    user.getString("smsReceipt"), user.getString("tokenKey")]), secret);
}

function requestReset(e) {
  const ctx = recoveryInput(e);
  verifyHuman(e, ctx);
  const rate = require(__hooks + "/_ratecounters.js");
  rate.enforce(e, [bucket("reset-ip:" + ctx.ip, 3600, 10),
    bucket("reset-minute:" + ctx.phone, 60, 1), bucket("reset-phone:" + ctx.phone, 86400, 5),
    bucket("reset-account:" + ctx.account, 3600, 3)]);
  // 所有通过人机核验及找回限流的尝试均占共享额度，防止用注册或绑定入口探测匹配结果。
  limitSend(e, ctx);
  const start = Date.now();
  const user = lookup(e.app, ctx.handle);
  const receipt = user ? user.getString("smsReceipt") : "";
  const match = post(ctx.endpoint, ctx.secret, { action: "match", receipt,
    phoneNumber: ctx.phoneNumber, outId: $security.randomString(32) });
  if (!match.ok || !match.signName) throw new ApiError(503, "短信服务暂不可用");
  if (user && match.matched === true) {
    ctx.digest = $security.hs256(ctx.phone + ":" + recoveryOwner(user, ctx.secret), ctx.secret);
    try {
      issue(e, ctx, "reset", receipt);
    } catch {
      // 不能通过运营商错误判断号码归属。不得记录号码、验证码或凭据。
      console.log("[sms] reset delivery unavailable");
    }
  }
  padResponse(start);
  return e.json(200, { ok: true, signName: match.signName });
}

// 统一通常情况下匹配和未匹配的响应时间，调用前必须先限流。
function padResponse(start) {
  const remaining = 1500 - (Date.now() - start);
  if (remaining > 0) sleep(remaining);
}

function fitsPasswordLimit(value) {
  try { return encodeURIComponent(value).replace(/%../g, "_").length <= 72; }
  catch { return false; }
}

function reset(e) {
  const ctx = recoveryInput(e);
  const password = ctx.body.password;
  if (typeof password !== "string" || Array.from(password).length < 8 || password.length > 72 ||
      !password.trim() || password !== ctx.body.passwordConfirm ||
      !fitsPasswordLimit(password))
    throw new BadRequestError("请核对新密码和确认密码，长度至少 8 位，最多 72 字节");
  require(__hooks + "/_ratecounters.js").enforce(e, [
    bucket("reset-check-ip:" + ctx.ip, 600, 20), bucket("reset-check-phone:" + ctx.phone, 600, 10),
    bucket("reset-check-account:" + ctx.account, 600, 10)]);
  const start = Date.now();
  const invalid = () => new BadRequestError("乐模号、手机号或验证码不正确，或验证码已失效");
  const user = lookup(e.app, ctx.handle);
  const owner = user ? recoveryOwner(user, ctx.secret) : "";
  try {
    if (!user) throw invalid();
    check(e, owner);
  } catch {
    padResponse(start);
    throw invalid();
  }
  e.app.runInTransaction(tx => {
    const current = tx.findRecordById("users", user.id);
    if (!eligible(current) || recoveryOwner(current, ctx.secret) !== owner) throw invalid();
    current.setPassword(password);
    current.refreshTokenKey();
    tx.save(current);
  });
  return e.json(200, { ok: true });
}

function bind(e) {
  settings();
  const password = e.requestInfo().body.password;
  const ip = $security.hs256("ip:" + e.realIP(), $os.getenv("LEMO_INTERNAL_SECRET"));
  require(__hooks + "/_ratecounters.js").enforce(e, [
    bucket("bind-password:" + e.auth.id, 600, 5), bucket("bind-ip:" + ip, 600, 20)]);
  if (typeof password !== "string" || !password || password.length > 256 || !e.auth.validatePassword(password))
    throw new BadRequestError("当前密码不正确");
  const receipt = check(e, "bind:" + e.auth.id);
  e.app.runInTransaction(tx => {
    const current = tx.findRecordById("users", e.auth.id);
    if (current.getString("tokenKey") !== e.auth.getString("tokenKey")) throw new BadRequestError("请刷新账号状态");
    const saved = tx.db().newQuery("UPDATE users SET smsReceipt={:receipt} WHERE id={:id} AND smsReceipt=''")
      .bind({ receipt, id: e.auth.id }).execute();
    if (saved.rowsAffected() !== 1) throw new BadRequestError("请刷新账号状态");
  });
  return e.json(200, { ok: true });
}

module.exports = { send, phoneSend, phoneAuth, check, bind, requestReset, reset };
