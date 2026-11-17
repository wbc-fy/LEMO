/**
 * formSchemas.ts 契约测试 —— 表单出口校验（zod + react-hook-form resolver 消费）
 * 断言物：§3.1 红线机器化（禁 z.preprocess）、price NaN 放行（submit 侧归一化
 * 的前提）、handle 正则与密码交叉校验、各字段边界与错误文案。
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ADD_ITEM_DEFAULT,
  addItemFormSchema,
  collectionSetFormSchema,
  loginFormSchema,
  profileFormSchema,
  publishFormSchema,
  PUBLISH_DEFAULT,
  registerFormSchema,
} from "../../src/lib/formSchemas";

describe("红线§3.1 机器闸门：formSchemas.ts 禁用 z.preprocess", () => {
  it("源码不出现 preprocess（会炸 useForm 泛型，宽容输入用 union + NaN）", () => {
    const src = readFileSync(join(process.cwd(), "src/lib/formSchemas.ts"), "utf8");
    expect(src).not.toMatch(/\.preprocess\s*\(/);
  });
});

describe("藏品录入 addItemFormSchema", () => {
  const ok = { ...ADD_ITEM_DEFAULT, name: "新藏品" };

  it("price 为 NaN → 放行（提交侧归一化为未填的前提契约）", () => {
    expect(addItemFormSchema.safeParse({ ...ok, price: NaN }).success).toBe(true);
  });
  it("price 缺省 / 合法 → 放行；负数 → 拒", () => {
    expect(addItemFormSchema.safeParse({ ...ok, price: undefined }).success).toBe(true);
    expect(addItemFormSchema.safeParse({ ...ok, price: 129.9 }).success).toBe(true);
    const bad = addItemFormSchema.safeParse({ ...ok, price: -1 });
    expect(bad.success).toBe(false);
  });
  it("boxes NaN → 报「盒数需为数字」；0/100 → 拒在边界", () => {
    const nan = addItemFormSchema.safeParse({ ...ok, boxes: NaN });
    expect(nan.success).toBe(false);
    expect(!nan.success && nan.error.issues[0].message).toBe("盒数需为数字");
    expect(addItemFormSchema.safeParse({ ...ok, boxes: 0 }).success).toBe(false);
    expect(addItemFormSchema.safeParse({ ...ok, boxes: 100 }).success).toBe(false);
    expect(addItemFormSchema.safeParse({ ...ok, boxes: 1 }).success).toBe(true);
  });
  it("空名 → 「请填写藏品名称」；61 字 → 拒", () => {
    const empty = addItemFormSchema.safeParse({ ...ok, name: "" });
    expect(empty.success).toBe(false);
    expect(!empty.success && empty.error.issues[0].message).toBe("请填写藏品名称");
    expect(addItemFormSchema.safeParse({ ...ok, name: "乐".repeat(61) }).success).toBe(false);
  });
});

describe("发布 publishFormSchema", () => {
  const ok = { ...PUBLISH_DEFAULT };

  it("默认形状可增量补齐；标题 41 字拒、正文 1001 字拒", () => {
    expect(publishFormSchema.safeParse({ ...ok, title: "标题" }).success).toBe(true);
    expect(publishFormSchema.safeParse({ ...ok, title: "长".repeat(41) }).success).toBe(false);
    expect(publishFormSchema.safeParse({ ...ok, title: "t", content: "字".repeat(1001) }).success).toBe(false);
  });
});

describe("收藏集 collectionSetFormSchema", () => {
  it("blocks 结构化输入（标题/段落/藏品组等六种 kind）", () => {
    const ok = {
      title: "我的收藏",
      subtitle: "",
      coverIndex: 0,
      blocks: [
        { id: "b1", kind: "title", text: "章节" },
        { id: "b2", kind: "divider" },
        { id: "b3", kind: "models", modelIds: ["m1", "m2"] },
      ],
    };
    expect(collectionSetFormSchema.safeParse(ok).success).toBe(true);
    expect(collectionSetFormSchema.safeParse({ ...ok, blocks: [{ id: "x", kind: "unknown" }] }).success).toBe(false);
    expect(collectionSetFormSchema.safeParse({ ...ok, title: "" }).success).toBe(false);
  });
});

describe("登录 loginFormSchema", () => {
  it("邮箱或用户名双通道 + 密码必填（11-17 推广期）", () => {
    expect(loginFormSchema.safeParse({ identity: "a@b.co", password: "x" }).success).toBe(true);
    expect(loginFormSchema.safeParse({ identity: "good_handle1", password: "x" }).success).toBe(true);
    expect(loginFormSchema.safeParse({ identity: "不是邮箱也不是句柄", password: "x" }).success).toBe(false);
    expect(loginFormSchema.safeParse({ identity: "a@b.co", password: "" }).success).toBe(false);
  });
});

describe("注册 registerFormSchema", () => {
  const ok = {
    email: "a@b.co",
    handle: "good_handle1",
    name: "昵称",
    password: "12345678",
    passwordConfirm: "12345678",
  };

  it("handle：3-20 位小写字母/数字/下划线（PB 偏唯一索引的前置把关）", () => {
    for (const bad of ["ab", "ABC", "有中文", "bad-hyphen", "x".repeat(21)]) {
      expect(registerFormSchema.safeParse({ ...ok, handle: bad }).success).toBe(false);
    }
    expect(registerFormSchema.safeParse({ ...ok, handle: "a_1" }).success).toBe(true);
  });
  it("密码 <8 拒；两次不一致 → 错误落在 passwordConfirm", () => {
    expect(registerFormSchema.safeParse({ ...ok, password: "1234567", passwordConfirm: "1234567" }).success).toBe(false);
    const mismatch = registerFormSchema.safeParse({ ...ok, passwordConfirm: "different" });
    expect(mismatch.success).toBe(false);
    expect(!mismatch.success && mismatch.error.issues.some((i) => i.path[0] === "passwordConfirm" && i.message === "两次输入的密码不一致")).toBe(true);
  });
  it("邮箱选填：空串放行、非空必须有效（11-17 推广期）", () => {
    expect(registerFormSchema.safeParse({ ...ok, email: "" }).success).toBe(true);
    expect(registerFormSchema.safeParse({ ...ok, email: "坏邮箱" }).success).toBe(false);
  });
});

describe("资料编辑 profileFormSchema", () => {
  const ok = { name: "我", bio: "", gender: "保密", region: "", coverIndex: 0 };

  it("bio ≤100、gender 三值枚举、region ≤30", () => {
    expect(profileFormSchema.safeParse({ ...ok, bio: "签".repeat(100) }).success).toBe(true);
    expect(profileFormSchema.safeParse({ ...ok, bio: "签".repeat(101) }).success).toBe(false);
    expect(profileFormSchema.safeParse({ ...ok, gender: "男" }).success).toBe(true);
    expect(profileFormSchema.safeParse({ ...ok, gender: "其他" }).success).toBe(false);
    expect(profileFormSchema.safeParse({ ...ok, region: "地".repeat(31) }).success).toBe(false);
  });
  it("name 必填（与注册同款上限 30）", () => {
    expect(profileFormSchema.safeParse({ ...ok, name: "" }).success).toBe(false);
    expect(profileFormSchema.safeParse({ ...ok, name: "名".repeat(31) }).success).toBe(false);
  });
});
