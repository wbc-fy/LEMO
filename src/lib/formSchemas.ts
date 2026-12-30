import { kitReference, partCountOf } from "@lemo/cabinet/links";
/**
 * ============================================================
 * 乐模 LEMO —— 表单校验契约（M4：react-hook-form + zod）
 * ============================================================
 * 与 schemas.ts 的分工：
 *   - schemas.ts：远程行 → 前端类型（数据入口校验）；
 *   - formSchemas.ts：用户输入 → 提交结构（表单出口校验），
 *     错误文案即此处定义，紧贴字段展示（规范 §04.2）。
 * react-hook-form 通过 zodResolver 消费本文件，组件内不再手写 if 校验。
 */
import { z } from "zod";
import { collectionPartLimit } from "./config";

/* ---------- 藏品录入（AddItemSheet，规范 §05.3 最短任务流） ---------- */

export const addItemFormSchema = z.object({
  productLine: z.string().max(120).optional(),
  marketPartIds: z.array(z.string().max(128)).max(collectionPartLimit).optional(),
  kitId: z.string().max(64).optional(),
  name: z
    .string()
    .trim()
    .min(1, "请填写藏品名称")
    .max(60, "名称不超过 60 字"),
  brand: z.string().trim().max(30, "品牌不超过 30 字"),
  /** 搭配 register("boxes", { valueAsNumber: true })：输入清空时为 NaN → 报"需为数字" */
  boxes: z
    .number({ error: "盒数需为数字" })
    .int("盒数需为整数")
    .min(1, "至少 1 盒")
    .max(99, "单次最多 99 盒"),
  /** 入手价格（元，选填）：valueAsNumber 下清空输入为 NaN，放行后由提交侧归一为未填。
   *  不用 preprocess —— 输入类型会变 unknown 与 useForm 泛型不匹配
   *  （同下方 collectionSetFormSchema 的裁决注释） */
  price: z
    .union([
      z.number().min(0, "价格不能为负数").max(9999999, "价格超出合理范围"),
      z.nan(),
    ])
    .optional(),
  status: z.enum(["display", "reserved", "stash", "done"]),
  /** 预设渐变索引（无图态的封面选择）。批次13④：图片不进 RHF——多图 File 数组
   *  由 usePhotoEditState 状态机管（旧 customCoverDataUrl 单 dataURL 键退役；
   *  旧草稿携带该键会被 zod strip 无害），z.preprocess 红线自然规避。 */
  coverIndex: z.number().int().min(0),
  /** 仅表单和本地草稿使用。服务器继续按 note 与 craftNote 隔离可见性。 */
  isPublic: z.boolean().optional(),
  privateThought: z.boolean().optional(),
  note: z.string().trim().max(500, "心得不超过 500 字"),
  /** 指南 11 公开心得（公开展品页展示） */
  craftNote: z.string().trim().max(500, "心得不超过 500 字"),
  /** M2-b 改件标签（D4）：关联已收录改件 id 列表 + 自由文本兜底（未收录改件记一句）。
   *  标签不落 owned_models 行，提交后由 syncOwnedModTags 对账写关系表。 */
  modPartIds: z.array(z.string()).max(collectionPartLimit + 1, "最多关联 20 件改件"),
  modNote: z.string().trim().max(200, "改件备注不超过 200 字"),
}).refine(data => data.modPartIds.filter(kitReference).length + (data.kitId ? 1 : 0) <= 1,
  { path: ["modPartIds"], message: "只能选择一个具体型号" })
  .refine(data => partCountOf(data.modPartIds) + (data.marketPartIds?.length ?? 0) <= collectionPartLimit,
  { path: ["modPartIds"], message: "最多关联 20 件改件" });
export type AddItemFormValues = z.infer<typeof addItemFormSchema>;

export const ADD_ITEM_DEFAULT: AddItemFormValues = {
  productLine: "",
  marketPartIds: [],
  name: "",
  brand: "",
  boxes: 1,
  price: undefined,
  status: "done",
  coverIndex: 0,
  privateThought: false,
  note: "",
  craftNote: "",
  modPartIds: [],
  modNote: "",
};

/* ---------- 发布笔记（/publish） ---------- */

export const publishFormSchema = z.object({
  siteTags: z.array(z.string().max(160)).max(collectionPartLimit + 2).optional(),
  kitId: z.string().max(64).optional(),
  title: z
    .string()
    .trim()
    .min(1, "请填写标题后再发布")
    .max(40, "标题不超过 40 字"),
  content: z.string().max(1000, "正文不超过 1000 字"),
  /** 发布目标：发现（广场）或论坛板块名 */
  dest: z.string().min(1, "请选择发布目标"),
  coverIdx: z.number().int().min(0),
  /* 批次14（帖子多图）：`customCoverDataUrl` 键退役——图片不进 RHF，File 数组与
     封面选中键由 usePhotoEditState 状态机管（AddItemSheet 批次13④ 同款收口），
     zod 契约只管文本字段。旧草稿里残留的该键被 zod 解析 strip，无害。 */
});
export type PublishFormValues = z.infer<typeof publishFormSchema>;

export const PUBLISH_DEFAULT: PublishFormValues = {
  title: "",
  content: "",
  dest: "发现",
  coverIdx: 0,
};

/* ---------- 收藏集编辑器（CollectionEditor） ---------- */

/* blocks 与 schemas.collectionBlockSchema（远程契约）字段同构，但此处用纯类型定义：
   远程契约带 json()/textOpt 预处理（容忍行内 JSON 字符串/脏值），输入类型为 unknown，
   与 useForm 泛型不匹配；表单输入本就是结构化 JS 数据，无需容忍。 */
const formCoverSchema = z.object({
  gradient: z.tuple([z.string(), z.string()]),
  emoji: z.string().optional(),
});
const formWishSchema = z.object({
  id: z.string(),
  modelName: z.string(),
  brand: z.string().optional(),
  cover: formCoverSchema,
  note: z.string().optional(),
});
const formBlockSchema = z.object({
  id: z.string(),
  kind: z.enum(["title", "paragraph", "models", "wishlist", "banner", "divider"]),
  text: z.string().optional(),
  modelIds: z.array(z.string()).optional(),
  wishes: z.array(formWishSchema).optional(),
  cover: formCoverSchema.optional(),
});

export const collectionSetFormSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "请填写收藏集标题")
    .max(30, "标题不超过 30 字"),
  subtitle: z.string().trim().max(50, "副标题不超过 50 字"),
  coverIndex: z.number().int().min(0),
  /** 内容模块（章节/段落/藏品组/心愿单/横幅/分隔线），结构同远程契约 */
  blocks: z.array(formBlockSchema),
});
export type CollectionSetFormValues = z.infer<typeof collectionSetFormSchema>;

export const SET_FORM_DEFAULT: CollectionSetFormValues = {
  title: "",
  subtitle: "",
  coverIndex: 0,
  blocks: [],
};

/* ---------- 登录 / 注册（/login，批次2 真实账号体系） ---------- */

export const loginFormSchema = z.object({
  identity: z
    .string()
    .trim()
    .min(1, "请填写邮箱或用户名")
    .refine(
      (v) => z.string().email().safeParse(v).success || /^[a-z0-9_]{3,20}$/.test(v),
      "请输入有效邮箱，或 3-20 位小写字母/数字/下划线的用户名",
    ),
  password: z.string().min(1, "请输入密码"),
});
export type LoginFormValues = z.infer<typeof loginFormSchema>;

export const LOGIN_DEFAULT: LoginFormValues = { identity: "", password: "" };

/**
 * 注册契约（11-17 推广期形态：邮箱选填、用户名+密码即可注册）：
 * handle=用户名，受 PB 偏唯一索引约束（重复 → validation_not_unique，UI 展示"已被占用"）；
 * 格式（3-20 位小写字母/数字/下划线）在此把关，与 users 迁移注释约定一致。
 * email 选填：空串放行，非空必须是有效邮箱（填了才能走密码找回）。
 * passwordConfirm 用 refine 交叉校验（不用 preprocess，避免输入类型变 unknown 炸 useForm 泛型，§3.1）。
 */
export const registerFormSchema = z
  .object({
    email: z.union([z.literal(""), z.string().trim().email("请输入有效的邮箱地址")]),
    handle: z
      .string()
      .trim()
      .regex(/^[a-z0-9_]{3,20}$/, "句柄为 3-20 位小写字母、数字或下划线")
      .refine((v) => !/(?:^|[^0-9])1[3-9][0-9]{9}(?![0-9])/.test(v), "乐模号会公开显示，请勿使用手机号"),
    name: z.string().trim().max(30, "昵称不超过 30 字"),
    password: z.string().min(8, "密码至少 8 位").max(72, "密码不超过 72 位"),
    passwordConfirm: z.string().min(1, "请再次输入密码"),
  })
  .refine((d) => d.password === d.passwordConfirm, {
    message: "两次输入的密码不一致",
    path: ["passwordConfirm"],
  });
export type RegisterFormValues = z.infer<typeof registerFormSchema>;

export const REGISTER_DEFAULT: RegisterFormValues = {
  email: "",
  handle: "",
  name: "",
  password: "",
  passwordConfirm: "",
};

/* ---------- 个人资料编辑（/me/edit，批次10） ---------- */

/**
 * 资料编辑契约：name 必填 1-30（与注册同款上限）；bio ≤100（贴吧签名档量级）；
 * gender 三值枚举（config.genderOptions 同列表）；region ≤30 自由文本。
 * 头像双轨（真图上传 / 预设渐变+emoji）不进 zod 值域——文件与预设索引走
 * coverIndex + customCoverDataUrl（addItem/publish 先例同款结构）；
 * handle 刻意**不在表单**（D4 不可改，guard 回滚集守底）。
 * 服务端还有一道：guard.pb.js 敏感词（name/bio 改值检查），400 message 由 UI toast 原样展示。
 */
export const profileFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "请填写昵称")
    .max(30, "昵称不超过 30 字"),
  bio: z.string().trim().max(100, "个人简介不超过 100 字"),
  gender: z.enum(["保密", "男", "女"]),
  region: z.string().trim().max(30, "地区不超过 30 字"),
  /** 预设头像索引（AVATAR_PRESETS 网格；真图上传时无效但不剔除——作图裂兜底渐变） */
  coverIndex: z.number().int().min(0),
  /** 头像预览：新选图 = FileReader dataURL；编辑预填 = 既有远程 url（img 直吃两种形态） */
  customCoverDataUrl: z.string().optional(),
});
export type ProfileFormValues = z.infer<typeof profileFormSchema>;

export const PROFILE_DEFAULT: ProfileFormValues = {
  name: "",
  bio: "",
  gender: "保密",
  region: "",
  coverIndex: 0,
  customCoverDataUrl: undefined,
};

import { validBarcode, kitCodes } from "./kitProduct";

/** 资料导入与管理员编辑共用同一套校验。 */
const optionalKitText = z.string().trim().max(160).optional();
const sourceLink = z.string().trim().max(500).refine(v => !v || v.startsWith("https://") && URL.canParse(v), "来源须为 HTTPS 地址").optional();
export const kitInputSchema = z.object({
  name: z.string().trim().min(1).max(60),
  brand: z.string().trim().max(40).optional(),
  grade: z.enum(["HG", "MG", "RG", "PG", "MGEX", "other"]).nullable().optional(),
  scale: z.string().trim().max(20).optional(),
  intro: z.string().trim().max(300).optional(),
  machineCode: optionalKitText, productNo: optionalKitText, version: optionalKitText,
  englishName: optionalKitText, aliases: optionalKitText,
  releaseDate: z.union([z.literal(""), z.iso.date()]).optional(),
  priceJpy: z.string().regex(/^\d{0,9}$/, "标价请输入整数日元").optional(),
  productType: z.enum(["","拼装","成品"]).optional(),
  pddGoodsId: z.string().trim().regex(/^(?:[1-9]\d{0,19})?$/, "请填拼多多商品数字 ID").optional(),
  jan: z.string().trim().refine(v => !v || validBarcode(v), "商品条码校验失败").optional(),
  extraBarcodes: optionalKitText.refine(v => !v || v.split(/\s+/).every(validBarcode), "其他条码校验失败"),
  photoCredit: z.string().trim().max(60).optional(),
  photoSourceUrl: sourceLink,
  sourceUrl: sourceLink, manualUrl: sourceLink, janUrl: sourceLink,
}).strict().refine(v => new Set(kitCodes(v)).size === kitCodes(v).length, "包装条码重复")
  .refine(v => !v.photoSourceUrl || !!v.photoCredit, "请同时填写图源名称")
  .refine(v => !v.productNo || !!v.brand, "填写品番时必须填写厂商");
