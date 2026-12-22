/// <reference path="../pb_data/types.d.ts" />
/**
 * R-11 复审：媒体记录删除时回收账本额度（`media_usage`）。
 *
 * 为什么单开一个文件：四张媒体集合的 DeleteRequest × (posts/owned_models/
 * virtual_collectibles/mod_parts) 在改动前**全仓没有注册**（grep 实证：DeleteRequest
 * 只有 guard 的 users 与 modparts 的 mod_part_kits），按铁律②「同 (事件, 集合tag)
 * 全局仅一个注册」可以安全地合并成一条多 tag 注册。
 *
 * 语义：放行前按磁盘真实大小记下这批文件（删除后 pb 会同步删盘，必须提前 stat），
 * `e.next()` 成功后再冲减账本 bytes/files —— 删除即释放额度。删除失败则账本不动。
 * 超管删除同样记账（运营代删也要回收额度）。
 * 拒绝分支 throw 不 next（§八.20 例外同款）；放行恒 e.next()。
 *
 * ⚠️ 用 `e.app.delete()` 直删（cron/lifecycle 清回收站、运维脚本）**不经过** Request 链，
 *    这类删除由 `_mediaquota.js` 的 media_usage_recalc cron 按磁盘重算兜住（≤10 分钟）。
 */
onRecordDeleteRequest((e) => {
  require(__hooks + "/_mediaquota.js").commitDelete(e);
}, "posts", "owned_albums", "owned_models", "virtual_collectibles", "mod_parts");
