/// <reference path="../pb_data/types.d.ts" />
/**
 * 批次6①：users 开启邮箱验证（注册门槛，用户拍板）。
 *
 * 机制（types.d.ts:8704-8720 collectionAuthOptions 查证）：本版本 PB **没有**
 *   requireEmailVerification/onlyVerified 布尔开关，"仅验证用户可登录"的正确姿势是
 *   auth 集合顶层属性 `authRule = "verified = true"`（官方注释原文即此例）。
 *   authRule 在密码校验通过后、返回 token 前生效 → 未验证用户 authWithPassword
 *   得 **403** "The request doesn't satisfy the collection requirements to
 *   authenticate."（隔离探针实证；与密码错的 400 "Failed to authenticate." 形状
 *   可区分 → 登录页可精确识别"邮箱未验证"并引导重发验证邮件）。
 *
 * 同步改验证邮件模板 verificationTemplate（EmailTemplate={subject,body}，平铺在
 *   集合顶层）：PB 默认模板链接指向**管理后台**（{APP_URL}/_/#/auth/confirm-verification/
 *   {TOKEN}，data.db 原文实证）——普通用户点开会被要求超管登录，等于流程死路。
 *   改为指向前端 /verify?token={TOKEN} 路由（src/app/verify，confirmVerification 确认后
 *   引导登录）。{APP_URL} 占位符发信时解析自 settings.meta.appURL——由 setup.mjs 按
 *   env APP_URL 写入（本机默认 http://localhost:3000，生产 = 前端公网地址）。
 *
 * ⚠️ 连带影响（前端已配套改造）：
 *   - register() 不再"创建后自动登录"（authRule 拒发 token）→ create + requestVerification，
 *     注册成功进入"待验证"态（pocketbase.ts / login 页）；
 *   - demo 账号 setup.mjs 显式 verified:true（L107 实证）→ 自动演示登录不受影响；
 *   - 本机无 SMTP：requestVerification 发信失败不阻断注册（账号已建成），由超管在
 *     /_/ 后台手动勾 verified 兜底（DEPLOY.md 记录）。
 * 范式：改集合级属性照抄 1792343522（findCollectionByNameOrId → 赋值 → app.save）。
 * down：只还原 authRule=""（关验证门槛）；verificationTemplate 不还原——官方默认模板
 *   精确文案无从考证，且前端 /verify 路由常驻，自定义模板留着无害（真实留痕优先）。
 */
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");

  users.authRule = "verified = true";
  // ⚠️ EmailTemplate 在 JSVM 无构造器绑定（隔离探针实证：typeof === "undefined"，
  // new 会 ReferenceError 炸迁移）——EmailTemplate 是 {subject,body} 结构体
  // （types.d.ts:8767-8770），对结构体属性赋普通对象即可（goja 自动转换）。
  users.verificationTemplate = {
    subject: "【乐模 LEMO】验证你的邮箱",
    body:
      '<p>你好，</p>' +
      '<p>欢迎加入乐模 LEMO（拼装模型社区）！点击下方按钮验证邮箱，完成注册：</p>' +
      '<p><a class="btn" href="{APP_URL}/verify?token={TOKEN}" rel="noopener">验证邮箱地址</a></p>' +
      '<p>若按钮无法点击，请复制链接到浏览器打开：<br/>{APP_URL}/verify?token={TOKEN}</p>' +
      '<p>如果这不是你本人的操作，请忽略本邮件。</p>',
  };

  return app.save(users);
}, (app) => {
  const users = app.findCollectionByNameOrId("users");
  users.authRule = "";
  return app.save(users);
});
