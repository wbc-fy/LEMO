/// <reference path="../pb_data/types.d.ts" />
/**
 * 主页封面（2026-12-03）：`users.cover` 文件字段——公开主页与公开展柜顶部的背景图。
 *
 * 为什么放 users：封面是账号级资料（一个人一张），跟 avatar 同级；不放 posts/柜子，
 * 否则改一次封面要动业务表。
 *
 * 选项与 avatar 对齐（同批守底）：
 *   maxSize 5MB、maxSelect 1、mime 白名单剔 SVG（公开直链 SVG 是存储型 XSS 向量）、
 *   protected=false（users viewRule 公开，封面直链要能被任何人取）。
 *   **不做缩略图**：封面的展示宽度是整屏，96x96 那档没用；读取端直接用原图（前台按
 *   容器 cover 裁切，弱网靠 Cover 组件的渐变兜底）。
 *
 * 回填：不需要（存量行空 = 无封面，前端按指南 09「无封面则纯白头部」渲染）。
 * 幂等：fieldNames 判重。down：删列（已上传的封面文件成为无害孤儿，不主动删）。
 */
const COVER_MIMES = ["image/jpeg", "image/png", "image/gif", "image/webp", "image/avif"];

migrate((app) => {
  const col = app.findCollectionByNameOrId("users");
  if (col.fields.fieldNames().indexOf("cover") === -1) {
    col.fields.add(
      new FileField({
        name: "cover",
        maxSize: 5 * 1024 * 1024,
        maxSelect: 1,
        mimeTypes: COVER_MIMES,
        protected: false,
      })
    );
    app.save(col);
  }
}, (app) => {
  const col = app.findCollectionByNameOrId("users");
  if (col.fields.fieldNames().indexOf("cover") !== -1) {
    col.fields.removeByName("cover");
    app.save(col);
  }
});
