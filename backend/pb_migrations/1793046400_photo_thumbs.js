/// <reference path="../pb_data/types.d.ts" />
/**
 * 批次13①（问题3 图片数据流）：三集合 photo 字段原位补缩略图档位。
 *
 * 为什么现在加：1792355200 建 photo 字段时 thumbs=[] 且 L36 注释原文即本待办
 *   （「演示期原图直出；正式版按卡片尺寸加缩略图档位」）——上线后一张 5MB 原图
 *   喂 64px 论坛缩略图/瀑布流小卡，弱网加载慢且流量浪费（用户主诉「图片加载慢」）。
 *
 * 档位选择（types.d.ts L11012-11025 FileField.thumbs 六种格式）：
 *   - "640x0" = 定宽 640 等比缩（Wx0 语义），列表小图档：NoteCard 瀑布流
 *     （移动 3-4/4-5 哈希比例、桌面 feed-desktop.css 强制 16-9）、PostItem 64px、
 *     展柜卡 1-1、收藏集 compact 格全部消费——**定宽等比 + 客户端 objectFit:cover
 *     裁切比中心方裁（WxH）稳**：同一张图在不同消费点裁切形态不同，方裁会二次裁；
 *   - "1080x0" = 定宽 1080 等比缩，详情大图档（藏品详情抽屉主图）；
 *   - 原图直链继续可用（灯箱「查看原图」= files.getURL 不带 thumb 参数）。
 *
 * 生成时机（types.d.ts L9849-9862 + P-I1 探针 2026-10-21 本地实证）：
 *   **下载请求期按需生成 + 生成失败回落原图**——存量旧图（迁移前上传）首次请求
 *   ?thumb= 即 200（P-I1.3 实证），无需回填脚本；生成后落盘缓存
 *   pb_data/storage/<集合id pbc_*>/<记录id>/thumbs_<文件名>/<size>_<文件名>（+.attrs，
 *   目录命名实证）。
 *   尺寸实证（P-I1b）：1600x1200 原图 → 640x0=640x480、1080x0=1080x810，
 *   定宽等比精确成立；原图直链不受影响（灯箱「查看原图」前提）。
 *   ⚠️ 体积注意：thumb 是重编码 PNG（合成测试图上 640 thumb 反而大于高压缩原图）
 *   ——真实照片（JPEG 输入）thumb 输出为 jpeg/webp 重编码、体积必然小于原图，
 *   「列表省流」收益以 CDP T9 真实照片 Network 面板实证为准。
 *
 * 原位修改范本 = 1792787200 L48-54（getByName → 属性赋值 → app.save，不 remove+add
 *   防字段 id 抖动）；幂等 = 重复赋值恒等。
 * down：thumbs 还原 []（已生成的 thumb 文件不回收，无害孤儿——1792787200 L27 先例）。
 */

const THUMBS = ["640x0", "1080x0"];
const TARGETS = ["owned_models", "virtual_collectibles", "posts"]; // 1792355200 同清单

migrate((app) => {
  for (const name of TARGETS) {
    let col;
    try {
      col = app.findCollectionByNameOrId(name);
    } catch (e) {
      continue; // 集合不存在：跳过（不阻断其余目标，1792355200 同款防御）
    }
    let photo = null;
    try { photo = col.fields.getByName("photo"); } catch (e) { photo = null; }
    if (!photo) continue; // 无 photo 字段：跳过（防御）
    photo.thumbs = THUMBS;
    app.save(col);
    console.log("[migrate photo_thumbs] " + name + ".photo thumbs=640x0/1080x0 就绪");
  }
}, (app) => {
  for (const name of TARGETS) {
    let col;
    try {
      col = app.findCollectionByNameOrId(name);
    } catch (e) {
      continue;
    }
    let photo = null;
    try { photo = col.fields.getByName("photo"); } catch (e) { photo = null; }
    if (!photo) continue;
    photo.thumbs = []; // 已生成的 thumb 文件不回收（无害孤儿）
    app.save(col);
  }
});
