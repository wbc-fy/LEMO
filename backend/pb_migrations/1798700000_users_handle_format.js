/// <reference path="../pb_data/types.d.ts" />
/**
 * 安全整改 R-24：users.handle 服务端格式约束（与 guard.pb.js 注册校验双保险）。
 *
 * 背景：handle 是公开主页路由键（/u/[handle]）、登录 identity 与 authorHandle
 * 快照来源；此前只有前端注册表单 zod 把关，API 直写可注册任意字符/长度。
 * 本迁移在 schema 层补：
 *   min = 3 / max = 20 / pattern = "^[a-z0-9_]{3,20}$"
 *
 * 刻意 **不设 required**：历史账号存在空 handle（邮箱注册期），空值必须能继续
 * 保存其他资料；PB 的 TextField 对非 required 空串跳过 min/pattern 校验。
 *
 * 迁移后回读字段并断言三项约束确实落库，缺一即抛错——不吞异常，避免
 * 「迁移成功但闸门没上」（1798600000 同款 fail-closed 教义）。
 */
migrate((app) => {
  const collection = app.findCollectionByNameOrId("users");
  const field = collection.fields.getByName("handle");
  field.min = 3;
  field.max = 20;
  field.pattern = "^[a-z0-9_]{3,20}$";
  app.save(collection);

  /* 回读验证：内存对象改过不等于落库成功（PB 字段是活视图，仍以读回为准） */
  const fresh = app.findCollectionByNameOrId("users").fields.getByName("handle");
  const ok =
    Number(fresh.min) === 3 &&
    Number(fresh.max) === 20 &&
    String(fresh.pattern) === "^[a-z0-9_]{3,20}$" &&
    fresh.required !== true;
  if (!ok) {
    throw new Error(
      "users.handle 格式约束未落库: min=" + fresh.min + " max=" + fresh.max +
      " pattern=" + fresh.pattern + " required=" + fresh.required
    );
  }
}, (app) => {
  /* down：只回滚本迁移加的三项约束，不动 required/索引/数据 */
  const collection = app.findCollectionByNameOrId("users");
  const field = collection.fields.getByName("handle");
  field.min = 0;
  field.max = 0;
  field.pattern = "";
  app.save(collection);

  const fresh = app.findCollectionByNameOrId("users").fields.getByName("handle");
  if (Number(fresh.min) !== 0 || Number(fresh.max) !== 0 || String(fresh.pattern) !== "") {
    throw new Error("users.handle 格式约束回滚失败（读回与预期不符）");
  }
});
