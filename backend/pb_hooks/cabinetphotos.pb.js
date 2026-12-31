/// <reference path="../pb_data/types.d.ts" />
// 浏览器只能经 Next 签发或核验。内部密钥不能代替用户会话。
routerAdd(
  "POST",
  "/api/lemo/cabinet/photos",
  (e) => {
    return require(__hooks + "/_cabinetPhotos.js").upload(e);
  },
  $apis.requireAuth("users"),
);

// 与原有展柜公开读取规则一致。仅允许签发仍在原记录中的已绑定照片。
routerAdd("GET", "/api/lemo/cabinet/read/{id}", (e) => {
  return require(__hooks + "/_cabinetPhotos.js").read(e);
});

// 摘除后尽快删对象并刷新三个档位。保留墓碑，过了上传票据窗口再清一次，防止迟到写入。
cronAdd("cabinet_photo_gc", "* * * * *", () => {
  return require(__hooks + "/_cabinetPhotos.js").collect();
});
