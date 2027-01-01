// 读取与审核必须按相同字段顺序计算版本，防止沿用旧版资料。
function key(kit) {
  return $security.sha256(JSON.stringify([kit.id,
    ...["name", "brand", "productNo", "version"].map(field => kit.getString(field)),
  ]));
}
function paired() {
  return $os.getenv("LEMO_SHARED_ACCOUNT") === "1" && $os.getenv("LEMO_EDITION") === "legacy";
}
// 每批只读这些可见型号的公开结论；历史版本不参与当前检索。
function forRows(tx, rows) {
  const params = {};
  const clauses = rows.map((row,i) => { params["k"+i] = row.id; return "kit={:k"+i+"}"; });
  const decisions = new Map();
  if (clauses.length) {
    for (const row of tx.findRecordsByFilter("kit_tag_decisions", clauses.join(" || "), "", 0, 0, params))
      decisions.set(row.getString("kit")+":"+row.getString("edition"), row);
  }
  return row => {
    const edition = key(row);
    const decision = decisions.get(row.id+":"+edition);
    return {edition, head:decision?.getString("head") || "", payload:decision?.getString("payload") || "[]"};
  };
}
module.exports = { key, paired, forRows };
