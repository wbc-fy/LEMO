/// 1792355200_add_photo_file_fields.js
// 批次3④：为 owned_models / virtual_collectibles / posts 增加 photo 文件字段（真实图片上传）。
//
// 为什么现在加：此前照片只有 dataURL 前端预览（提交即丢弃，封面回落灰底占位）。
// photo 字段是图片的唯一真相源；前端 CoverStyle.url 由 files.getURL 读取时派生，
// 不写回 cover json 列（防服务器地址变化后留陈旧死链，见 core.serializeOwnedModel）。
//
// FileField 构造参数以 backend/pb_data/types.d.ts core.FileField 为准（红线5）：
//   maxSize=0 时默认即 5MB，此处显式写出与前端 uploadConfig.maxBytes 对齐；
//   maxSelect<=1 为单文件（替换语义：重新上传自动删旧图）；
//   mimeTypes 留空 = 不校验，故显式白名单（PB 不支持 image/* 通配符，前端
//   uploadConfig.mimeTypes 同列表先拦，服务端守底）；
//   protected=false（默认）：三集合 view 规则公开，文件同样公开可直链，
//   files.getURL 无需 ?token=。
//
// 幂等：目标集合缺 photo 才添加；集合不存在跳过（全新环境由建表迁移先行创建）。
// UI 现状：owned_models 已接（AddItemSheet 选图真实上传）；posts/virtual_collectibles
// 仅 schema 就绪（发布页封面仍是预设渐变，工作台产物无照片来源），UI 后接。

migrate((app) => {
  const TARGETS = ["owned_models", "virtual_collectibles", "posts"];
  for (const name of TARGETS) {
    let col;
    try {
      col = app.findCollectionByNameOrId(name);
    } catch (e) {
      continue; // 集合不存在：跳过（不阻断其余目标）
    }
    if (col.fields.fieldNames().indexOf("photo") !== -1) continue; // 已有：幂等跳过
    col.fields.add(
      new FileField({
        name: "photo",
        maxSize: 5 * 1024 * 1024, // 5MB，与 src/lib/config.ts uploadConfig.maxBytes 一致
        maxSelect: 1, // 单文件（替换语义）
        mimeTypes: ["image/jpeg", "image/png", "image/gif", "image/webp", "image/avif"],
        thumbs: [], // 演示期原图直出；正式版按卡片尺寸加缩略图档位
        protected: false,
      })
    );
    app.save(col);
  }
}, (app) => {
  for (const name of ["owned_models", "virtual_collectibles", "posts"]) {
    let col;
    try {
      col = app.findCollectionByNameOrId(name);
    } catch (e) {
      continue;
    }
    if (col.fields.fieldNames().indexOf("photo") === -1) continue;
    col.fields.removeByName("photo");
    app.save(col);
  }
});
