/// <reference path="../pb_data/types.d.ts" />
/**
 * M1-a 上传任务表（docs/planning/PLAN.md §3-2 上传管线 / §5 M1）——worker 的队列与进度真相源。
 *
 * 为什么单开一张表而不是在 mod_parts 上加状态位：
 *   - 一行改件可能对应多次重传/重跑（失败重试、以后换加工参数再跑一遍），
 *     加工事实属于「一次处理」而不属于「一个改件」；
 *   - PLAN §6 的供给指标「上传→发布转化率」要能区分「传了没发」和「传了但没跑成」，
 *     只有任务级记录才给得出分母。
 *
 * 字段口径：
 *   - status = 队列状态机（pending → running → succeeded / failed），**驱动 worker 的领取查询**；
 *   - stage  = 处理到哪一步（download/optimize/upload/verify），**只给用户看进度**，不参与领取；
 *     两者分开是为了让 worker 的扫描索引不被展示层改动牵着走；
 *   - inputKey/outputKey 是 **OSS 对象键（text），不是文件字段**——大文件不进 pb_data
 *     的硬约束（CLAUDE 红线13 / OPERATIONS 整卷 rclone 推 OSS；同 mod_parts.glbKey）；
 *   - originalBytes/optimizedBytes 是加工前后字节，M1 过闸项「rclone 备份体积不变」的
 *     日常取证靠它，不用再去容器里 du；
 *   - 不建 RelationField：本仓约定 text-ID + SQL 索引（同 mod_part_kits）。
 *
 * 规则：写 = null（仅超管）——worker 用专用管理员身份领取与回写；设计师侧只读本人行
 *   （list/view 走 ownerId），因此「我的投稿在跑到第几步」可查，但没人能自己把
 *   failed 改成 succeeded。超管不受规则约束，worker 通道无需豁免语法。
 */

migrate((app) => {
  try {
    app.findCollectionByNameOrId("upload_jobs");
  } catch (e) {
    const jobs = new Collection({
      type: "base",
      name: "upload_jobs",
      listRule: "ownerId = @request.auth.id || @request.auth.isAdmin = true",
      viewRule: "ownerId = @request.auth.id || @request.auth.isAdmin = true",
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        { name: "partId", type: "text", required: true },
        { name: "ownerId", type: "text", required: true },
        { name: "status", type: "select", maxSelect: 1, values: ["pending", "running", "succeeded", "failed"], required: true },
        { name: "stage", type: "select", maxSelect: 1, values: ["download", "optimize", "upload", "verify"] },
        { name: "inputKey", type: "text", required: true },
        { name: "outputKey", type: "text" },
        { name: "originalBytes", type: "number" },
        { name: "optimizedBytes", type: "number" },
        { name: "attempts", type: "number" },
        { name: "error", type: "text" },
      ],
      indexes: [
        // worker 每轮只扫待处理行——status 是主查询路径，必须是覆盖索引的第一列
        "CREATE INDEX `idx_upload_jobs_status` ON `upload_jobs` (`status`, `created`)",
        "CREATE INDEX `idx_upload_jobs_partId` ON `upload_jobs` (`partId`)",
        "CREATE INDEX `idx_upload_jobs_ownerId` ON `upload_jobs` (`ownerId`)",
      ],
    });
    // 建表铁律（LESSONS §八.11）：类实例不进 new Collection 的 fields 字面量
    jobs.fields.add(new AutodateField({ name: "created", onCreate: true, onUpdate: false }));
    jobs.fields.add(new AutodateField({ name: "updated", onCreate: true, onUpdate: true }));
    app.save(jobs);
  }
}, (app) => {
  try {
    app.delete(app.findCollectionByNameOrId("upload_jobs"));
  } catch (e) {
    /* 集合不存在：幂等回滚 */
  }
});
