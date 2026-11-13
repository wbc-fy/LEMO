/// <reference path="../pb_data/types.d.ts" />
/**
 * M2-a 体验事件枚举扩展（2026-11-12）：kind 加 experience_open / experience 两值。
 *   口径（王睿 11-12 拍）：进改件体验浮层 = experience_open；停留 ≥3s 或有一次
 *   旋转/缩放交互 = experience（完成一次体验）。完成率 = experience 人次 /
 *   experience_open 人次（PLAN §6 消费面「体验完成率」的分子分母）。
 *   加性变更：只往 select values 追加，不动存量行（旧值仍在枚举内）。
 *   幂等：已含新值则跳过。
 */
migrate((app) => {
  const ADD = ["experience_open", "experience"];
  for (const name of ["mod_event_days", "mod_event_seen"]) {
    let col;
    try {
      col = app.findCollectionByNameOrId(name);
    } catch (e) {
      continue; // 集合不存在（本条只在 1794500000 之后应用）
    }
    const field = col.fields.getByName("kind");
    if (!field || !field.values) continue;
    const values = field.values.slice();
    let changed = false;
    for (const v of ADD) {
      if (values.indexOf(v) < 0) {
        values.push(v);
        changed = true;
      }
    }
    if (changed) {
      field.values = values;
      app.save(col);
    }
  }
});
