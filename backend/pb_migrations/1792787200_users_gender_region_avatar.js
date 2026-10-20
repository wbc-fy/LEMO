/// <reference path="../pb_data/types.d.ts" />
/**
 * 批次10①：users 资料补齐（贴吧对标 D3 拍板：+性别 +地区）
 *   + 内置 avatar 文件字段选项收紧（头像真图上传的服务端守底）。
 *
 * 语义（批次10 规格）：
 *   - gender：select ["保密","男","女"]——PB 字段**无默认值机制**（SelectField 无
 *     defaults 属性，types.d.ts L11972 实证），存量行/未设置行为空串；
 *     前端统一按「空 = 保密」展示（mapUserRow 归一化），编辑表单显式写三值之一；
 *   - region：text 自由文本（资料头「男 · 北京」式展示；前端 zod 限 ≤30 字）；
 *   - avatar：PB users 建库自带的内置 file 字段（此前完全闲置，全员 🦅 兜底）。
 *     本迁移**原位收紧选项**（1792315527 status.values 先例：getByName → 属性赋值
 *     → app.save，不 remove+add 防字段 id 抖动）：
 *       maxSize   = 5MB 显式写出（默认 0 也是 5MB，写明与 config.uploadConfig 对齐防漂移）；
 *       mimeTypes = jpeg/png/gif/webp/avif——**剔除内置白名单的 image/svg+xml**
 *                   （公开直链 SVG = 存储型 XSS 向量，与前端白名单必须同批上线）、
 *                   **补 image/avif**（否则前端 uploadConfig 放行 avif、服务端 400）；
 *       thumbs    = 96x96 / 192x192（中心方形裁剪，types.d.ts core.FileField WxH 语义）
 *                   ——列表/楼层小头像省流档位；v1 读取端统一用 192x192（≤96px CSS @2x），
 *                   GIF 缩略取首帧（imaging 库行为，动画仅原图保留——v1 可接受，头注释留痕）；
 *       protected = false（users viewRule 公开 → 头像直链无需 file token，同 photo 先例）。
 *   - handle 不可改（D4）**不在本迁移**：实库 updateRule 本人 PATCH 整行放行，
 *     约束落 guard.pb.js update 回滚集（注册首写走 create 不受影响）。
 *
 * 幂等：fieldNames 判重（1792700800 范式）；avatar 选项重复赋值为恒等操作。
 * down：删 gender/region 两列（已填资料随列丢弃）；avatar 选项还原 PB 内置默认
 *   （maxSize 0 / 内置五 mime 含 svg / 无 thumbs——已生成的 thumb 文件不回收，无害孤儿）。
 */

/** 与 src/lib/config.ts uploadConfig.mimeTypes 同列表（两处同步既有约定，config L160 注释） */
const AVATAR_MIMES = ["image/jpeg", "image/png", "image/gif", "image/webp", "image/avif"];

migrate((app) => {
  const col = app.findCollectionByNameOrId("users");

  // 1) gender（select 单选；空 = 保密由前端归一化）
  const names = col.fields.fieldNames();
  if (names.indexOf("gender") === -1) {
    col.fields.add(new SelectField({ name: "gender", values: ["保密", "男", "女"] }));
  }
  // 2) region（text 自由文本）
  if (names.indexOf("region") === -1) {
    col.fields.add(new TextField({ name: "region" }));
  }

  // 3) avatar 内置字段选项收紧（理论上必存在；防御：缺失则按同款选项补建）
  let avatar = null;
  try { avatar = col.fields.getByName("avatar"); } catch (e) { avatar = null; }
  if (avatar) {
    avatar.maxSize = 5 * 1024 * 1024;
    avatar.maxSelect = 1;
    avatar.mimeTypes = AVATAR_MIMES;
    avatar.thumbs = ["96x96", "192x192"];
    avatar.protected = false;
  } else {
    col.fields.add(new FileField({
      name: "avatar",
      maxSize: 5 * 1024 * 1024,
      maxSelect: 1,
      mimeTypes: AVATAR_MIMES,
      thumbs: ["96x96", "192x192"],
      protected: false,
    }));
  }

  app.save(col);
  console.log("[migrate users_profile] gender/region 就绪 + avatar 选项收紧（svg 剔除 / avif 补入 / thumbs 96+192）");
}, (app) => {
  const col = app.findCollectionByNameOrId("users");
  col.fields.removeByName("gender");
  col.fields.removeByName("region");
  let avatar = null;
  try { avatar = col.fields.getByName("avatar"); } catch (e) { avatar = null; }
  if (avatar) {
    avatar.maxSize = 0; // 0 = PB 默认（同为 5MB）
    avatar.mimeTypes = ["image/jpeg", "image/png", "image/svg+xml", "image/gif", "image/webp"];
    avatar.thumbs = [];
  }
  app.save(col);
});
