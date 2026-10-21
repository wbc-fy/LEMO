/// <reference path="../pb_data/types.d.ts" />
/**
 * 批次13①（问题4 展柜多图）：owned_models + virtual_collectibles 的 photo 字段
 *   原位放宽 maxSelect 1 → 9（单藏品最多 9 张图，用户拍板 Q3）。
 *
 * 范围（刻意收窄）：
 *   - **posts.photo 保持 maxSelect=1 不动**——帖子「多封面」是 covers 预设渐变语义
 *     （CoverStyle[]，批次3 起），上传图仍单张；帖子多图上传不在批次13 范围；
 *   - virtual_collectibles 与 owned_models 同批（用户拍板 Q2：实体+虚拟语义统一，
 *     避免「实体多图、虚拟单图」分裂）。
 *
 * 上限 9 的两处同步纪律（config.ts L162-165 同款约定）：迁移 maxSelect=9 为服务端
 *   守底，前端 MultiPhotoPicker/AddItemSheet 同数字先拦（第 10 张 toast）；
 *   改上限 = 两处同步 + 追加新迁移（迁移只增不改）。
 *
 * 原位修改范本 = 1792787200 L48-54；幂等 = 重复赋值恒等。
 * down：还原 maxSelect=1——存量 >1 文件的行不受影响（maxSelect 只校验新写入，
 *   批次12 迁移 1792960002 postId.required 放宽同款语义，留痕）。
 *
 * 多文件字段 PATCH 语义（P-I3 系列探针 2026-10-21 本地实证，v0.40.5）：
 *   - multipart 不含 photo 键 = 文件集不变（P-I3.a）；
 *   - `photo=`文件 = **整体替换**文件集（P-I3.b/P-I4.2：9 张行补传 1 张 → n=1；
 *     非 append！maxSelect=1 时代的「替换语义」在多文件字段上依旧成立）；
 *   - `photo-` = **纯文本值（filename）**删除指定文件、其余保留（P-I3c3）；
 *     ⚠️ 文件形态（0 字节 Blob+name）会被静默忽略（P-I3c2）——FormData 必须
 *     fd.append("photo-", filename字符串)；
 *   - JSON PATCH {photo:null} = 清空全部（P-I3.d，posts.ts clearPhoto 先例同款）；
 *   - 超 maxSelect 不报错：posts.photo(maxSelect=1) 传 2 文件 → 200 静默截断留 1（P-I4.3b）。
 *   → cabinet.ts saveOwnedModel 实现分支（P-I3e 实证）：有新增图 = kept 逐张
 *     fetch-blob 重传 + new 合并单 PATCH（替换语义下唯一可靠加法）；纯删除 =
 *     photo- 文本值轻量路径；未动图 = 不含 photo 键。
 */

const TARGETS = ["owned_models", "virtual_collectibles"];

migrate((app) => {
  for (const name of TARGETS) {
    let col;
    try {
      col = app.findCollectionByNameOrId(name);
    } catch (e) {
      continue; // 集合不存在：跳过
    }
    let photo = null;
    try { photo = col.fields.getByName("photo"); } catch (e) { photo = null; }
    if (!photo) continue;
    photo.maxSelect = 9;
    app.save(col);
    console.log("[migrate photo_multiselect] " + name + ".photo maxSelect=9 就绪");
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
    photo.maxSelect = 1; // 存量 >1 文件行不受影响（只校验新写入）
    app.save(col);
  }
});
