/// <reference path="../pb_data/types.d.ts" />
/**
 * 批次14（帖子多图）：posts.photo 原位放宽 maxSelect 1 → 9（单帖最多 9 张图，
 *   用户口述需求原话「发帖子时要求可以发多张照片(最多九张)，自己选择封面」）。
 *
 * 这一条是 1793046401 当初**刻意留下**的口子（该迁移 L7 原话："posts.photo 保持
 *   maxSelect=1 不动——帖子多图上传不在批次13 范围"），本迁移把范围补齐：
 *   posts 从此与 owned_models / virtual_collectibles 同构——
 *   photo 文件字段 = 图片唯一真相源，`covers[0].photo` = 选中封面的 filename（入库），
 *   `covers[0].url` / photos[].url 全部读取端派生（1793046400 的 thumbs
 *   ["640x0","1080x0"] 早已包含 posts，无需回填）。
 *
 * 上限 9 的两处同步纪律（1793046401 同款约定）：迁移 maxSelect=9 是服务端守底，
 *   前端 `uploadConfig.maxPhotos`（src/lib/config.ts）同数字先拦第 10 张；
 *   改上限 = 两处同步 + 追加新迁移（迁移只增不改）。
 *
 * 幂等：重复赋值恒等（范本 1793046401 / 1792787200 L48-54）。
 * down：还原 maxSelect=1。存量 >1 文件的行不会被改数据（maxSelect 只校验新写入），
 *   但它们**下一次带 photo 的写入就会被静默截断到 1 张**（P-I4.3b）——回滚不是无损的，
 *   要么先接受"多图行再编辑只留 1 张"，要么配套写清理迁移。
 *
 * ⚠️ 多文件字段 PATCH 语义在 posts 上同样成立（P-I3 系列探针实证，v0.40.5），
 *   posts.ts 的 publishPost/savePost 多图分支必须走 core.applyPhotoEdit，
 *   绝不能"再传一张"了事：`photo=`文件是**整体替换**文件集（P-I3.b），
 *   删除用 `photo-` 纯文本值（P-I3c3，文件形态被静默忽略），
 *   超 maxSelect 不报错只静默截断（P-I4.3b）。旧单图时代的
 *   PATCH {photo:null} 清空语义保留（改用预设封面的路径）。
 */

migrate(
  (app) => {
    let col;
    try {
      col = app.findCollectionByNameOrId("posts");
    } catch (e) {
      return; // 集合不存在：跳过（新库由建表迁移先行）
    }
    let photo = null;
    try {
      photo = col.fields.getByName("photo");
    } catch (e) {
      photo = null;
    }
    if (!photo) return; // 无 photo 字段：跳过（1792355200 未应用的极端库）
    photo.maxSelect = 9;
    app.save(col);
    console.log("[migrate posts_photo_multiselect] posts.photo maxSelect=9 就绪");
  },
  (app) => {
    let col;
    try {
      col = app.findCollectionByNameOrId("posts");
    } catch (e) {
      return;
    }
    let photo = null;
    try {
      photo = col.fields.getByName("photo");
    } catch (e) {
      return;
    }
    photo.maxSelect = 1; // 存量 >1 行不改数据；但这些行下次写入 photo 会被静默截断到 1 张
    app.save(col);
  }
);
