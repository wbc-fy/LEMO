/// <reference path="../pb_data/types.d.ts" />

// 实测字段由运营通过超管登记。核验后的关联不能由作者转移、删改或复用证据。
module.exports.guard = (e, action) => {
  if (!e.auth || e.auth.isSuperuser()) return;
  if (e.auth.getBool("isBanned")) {
    const until = e.auth.getString("bannedUntil");
    if (!until || until >= new Date().toISOString().replace("T", " ")) throw new BadRequestError("账号已被封禁");
  }
  const row = e.record;
  const proof = ["testedStatus", "testedEvidence", "verifiedBy", "verifiedOn"];
  if (proof.some((key) => row.getString(key) || (action === "update" && row.original().getString(key)))) {
    throw new BadRequestError("实测记录只能由运营维护");
  }
  if (action === "delete") return;
  try {
    if (!e.app.findRecordById("kits", row.getString("kitId"))) throw new Error();
  } catch (_) {
    throw new BadRequestError("请选择已收录机体");
  }
  const claim = row.getString("claim") || "unverified";
  if (!["unverified", "confirmed", "conditional", "incompatible"].includes(claim)) {
    throw new BadRequestError("未知适配声明");
  }
  if (claim !== "unverified" && !row.getString("evidence").trim()) throw new BadRequestError("请填写证据来源");
  if (claim === "conditional" && !row.getString("conditions").trim()) throw new BadRequestError("请填写安装条件");
};
