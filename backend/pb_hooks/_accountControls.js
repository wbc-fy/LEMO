// 只提供复核线索，不写分类或授权。展示与登录均以人工确认的当前状态为准。
function summary(tx, r, meta) {
  const handle = r.getString("handle");
  meta.category = r.getString("accountClass") || "unknown";
  meta.paused = r.getBool("servicePaused");
  meta.protectedRole = r.getBool("isAdmin") || r.getBool("official");
  meta.classRevision = r.getInt("classRevision");
  const row = new DynamicModel({ seeds: 0 });
  tx.db()
    .newQuery(
      "SELECT count(*) seeds FROM posts WHERE authorId={:id} AND status='published' AND legacyId GLOB 'seedcast-[0-9][0-9][0-9]'",
    )
    .bind({ id: r.id })
    .one(row);
  const seed = /^castseed(0[1-9]|1[0-9]|2[0-4])$/.test(handle);
  meta.hint = meta.protectedRole
    ? "已具备管理员或官方标记，请核对运营归属"
    : seed &&
        r.getString("name").startsWith("演示·") &&
        r.getString("bio").includes("非真实用户") &&
        row.seeds &&
        row.seeds === meta.posts
      ? "疑似平台示例，符合脚本名单、资料声明及 " + row.seeds + " 篇示例编号"
      : handle === "suzaku" && meta.banned
        ? "与已封禁的演示账号名称一致，请核对来源"
        : /^probesmtp[0-9]+$/i.test(handle) && r.getString("name").includes("测试")
          ? "疑似邮件测试，名称和昵称符合测试特征，请核对来源"
          : meta.posts || meta.comments || meta.parts
            ? "有公开创作或互动，按普通用户保护，待核实"
            : "依据不足，保留原有使用权限";
}
function apply(tx, b, item, actor) {
  const change = ["disable", "resume"].includes(b.decision);
  const r = tx.findRecordById("users", item.id);
  if (change) {
    if (
      !["sample", "test"].includes(item.category) ||
      item.protectedRole ||
      item.id === actor ||
      item.paused !== (b.decision === "resume") ||
      b.confirmAccess !== true ||
      b.targetHandle !== item.handle
    )
      throw new BadRequestError("请核对账号和访问状态");
    r.set("servicePaused", !item.paused);
    r.refreshTokenKey();
  } else {
    if (
      item.paused ||
      (b.decision === "official" && !item.protectedRole) ||
      (item.protectedRole && b.decision !== "official") ||
      (item.id === actor && ["sample", "test"].includes(b.decision))
    )
      throw new ForbiddenError("当前账号无法这样分类");
    if (b.decision === item.category && r.getString("accountClass")) return;
    r.set("accountClass", b.decision);
    r.set("platformSample", b.decision === "sample");
  }
  r.set("classRevision", item.classRevision + 1);
  tx.save(r);
}
function stats(tx) {
  const data = arrayOf(new DynamicModel({ category: "", accounts: 0, paused: 0, posts: 0, contributors: 0 }));
  tx.db()
    .newQuery(
      `SELECT COALESCE(NULLIF(u.accountClass,''),'unknown') category,count(*) accounts,sum(u.servicePaused) paused,
 coalesce(sum(p.n),0) posts,count(p.n) contributors FROM users u
 LEFT JOIN (SELECT authorId,count(*) n FROM posts WHERE status='published' GROUP BY authorId) p ON p.authorId=u.id
 GROUP BY category`,
    )
    .all(data);
  return Array.from(data);
}
module.exports = { summary, apply, stats };
