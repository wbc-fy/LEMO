// 所有选择按资料库 ID 保存。个人目标和心愿单不进入访客文件。
let batchDraft,
  releaseSort = 0;
function targetSlots(a) {
  const goal = a.key && !guest && cabinet.goals?.[a.key];
  if (!goal) return a.slots;
  const chosen = new Set(goal),
    valid = a.slots.filter((id) => chosen.has(id));
  return valid.length ? valid : a.slots;
}
function hasGoal(a) {
  return !!a.key && targetSlots(a).length < a.slots.length;
}
function orderedSlots(a) {
  const rows = targetSlots(a);
  if (!releaseSort || !a.key) return rows;
  return [...rows].sort((x, y) => {
    const l = byKit.get(x).date || "",
      r = byKit.get(y).date || "";
    return Number(!l) - Number(!r) || (releaseSort === 1 ? r.localeCompare(l) : l.localeCompare(r));
  });
}
function seriesTools(a, count, total) {
  if (!a.key) return "";
  const missing = total - count;
  return (
    '<div class="seriesTools">' +
    button("byRelease", ["发售排序", "最新发售", "最早发售"][releaseSort], "sort") +
    (guest
      ? ""
      : missing
        ? button("fillGuide", "批量入柜", "add") + button("wishGaps", "缺款加心愿", "heart")
        : "<strong>" + icon("check") + (hasGoal(a) ? "目标已完成" : "系列已集齐") + "</strong>") +
    "</div>"
  );
}
function startBatch(kind) {
  if (guest) return;
  const a = kind === "catalog" ? null : atlas[series],
    goal = kind === "goal";
  const rows = a ? (goal ? a.slots : orderedSlots(a)).map((id) => byKit.get(id)) : kits;
  const pool =
    goal || !a ? rows : rows.filter((k) => !owned(k.id) && (kind !== "wish" || !cabinet.plans[k.id]));
  const chosen = new Set(goal ? targetSlots(a) : []);
  batchDraft = { a, kind, goal, pool, chosen, limit: 36, text: "", filters: {}, review: false };
  if (kind === "wish") for (const k of pool) if (!cabinet.plans[k.id]) chosen.add(k.id);
  if (kind === "wish" && !chosen.size) return toast("缺少的型号都已在心愿单");
  if (a && !goal && kind !== "wish" && query) batchDraft.text = query;
  batchPanel();
}
function batchPanel() {
  const d = batchDraft,
    wish = d.kind === "wish";
  panel(
    d.review ? "核对入柜清单" : d.goal ? "自定义收藏目标" : wish ? "缺款加入心愿单" : "批量入柜",
    '<div class="batchIntro"><b>' +
      esc(d.a?.name || "模型资料库") +
      "</b><span>" +
      (d.goal
        ? "只统计勾选的型号，不影响已入柜藏品"
        : wish
          ? "默认勾选全部新缺款，原有预算和预订状态不变"
          : d.review
            ? "每款入柜一盒，对应的心愿将自动完成"
            : "按型号去重，已拥有的型号不会重复入柜") +
      "</span></div>" +
      (d.review
        ? ""
        : '<div class="row"><input id="batchQuery" type="search" aria-label="查找型号" placeholder="名称、品番、条码或关键词" value="' +
          esc(d.text) +
          '">' +
          button("batchReset", "重置") +
          "</div>" +
          (d.a ? "" : '<div id="facets"></div>')) +
      '<div class="batchCount"></div><div id="batchGrid"></div><div id="batchFoot"></div>',
    d.goal ? button("allGoal", "全系列") : "",
    d.review ? "batchBack" : "close",
  );
  dialog.classList.add("batchDialog");
  if (!d.review) {
    if (!d.a) batchFacets();
    $("#batchQuery").oninput = (e) => {
      d.text = e.target.value;
      $("#batchGrid").scrollTop = 0;
      d.limit = 36;
      batchGrid();
    };
  }
  batchGrid();
}
function batchFacets() {
  const d = batchDraft,
    f = d.filters,
    list = kits.filter((k) => !f.brand || k.brand === f.brand);
  $("#facets").innerHTML =
    chooseFilter(
      "厂商",
      "brand",
      kits.map((k) => k.brand),
    ) +
    chooseFilter(
      "产品线",
      "line",
      list.flatMap((k) => k.lines),
    ) +
    chooseFilter("类型", "kind", ["拼装", "成品"]) +
    chooseFilter(
      "等级",
      "grade",
      list.map((k) => k.grade),
    );
  for (const el of $("#facets").children) el.value = f[el.dataset.facet] || "";
  $("#facets").onchange = (e) => {
    const key = e.target.dataset.facet;
    f[key] = e.target.value;
    if (key === "brand") {
      delete f.grade;
      delete f.line;
      batchFacets();
    }
    d.limit = 36;
    $("#batchGrid").scrollTop = 0;
    batchGrid();
  };
}
function batchGrid() {
  const d = batchDraft,
    f = d.filters,
    terms = d.text.trim().split(/\s+/).map(clean);
  const rows = d.pool.filter((k) =>
    d.review
      ? d.chosen.has(k.id)
      : (!f.brand || k.brand === f.brand) &&
        (!f.grade || k.grade === f.grade) &&
        (!f.line || k.lines.includes(f.line)) &&
        (!f.kind || k.type === f.kind) &&
        terms.every((t) => k.terms.includes(t)),
  );
  d.visible = rows.slice(0, d.limit);
  d.available = (d.a ? rows : d.visible).filter(
    (k) => d.goal || (!owned(k.id) && !(d.kind === "wish" && cabinet.plans[k.id])),
  );
  $("#batchGrid").innerHTML =
    d.visible
      .map((k) => {
        const locked = !d.available.includes(k),
          status = owned(k.id) ? "已拥有" : cabinet.plans[k.id] ? "已在心愿单" : k.no || k.date || k.brand;
        return button(
          "pickBatch",
          '<div><img loading="lazy" alt="" src="' +
            picture(k) +
            '"><i>' +
            icon("check") +
            "</i></div><b>" +
            esc(k.name) +
            "</b><small>" +
            esc(status) +
            "</small>",
          "",
          'data-id="' + k.n + '" aria-pressed="' + d.chosen.has(k.id) + '"' + (locked ? " disabled" : ""),
        );
      })
      .join("") +
    (rows.length > d.limit
      ? button("moreBatch", "再看 " + Math.min(36, rows.length - d.limit) + " 款", "down", 'class="batchMore"')
      : "") +
    (rows.length ? "" : '<p class="batchMore">没有匹配的型号</p>');
  d.total = rows.length;
  batchSummary();
}
function batchSummary() {
  const d = batchDraft,
    n = d.chosen.size;
  const all = d.available.length && d.available.every((k) => d.chosen.has(k.id));
  $(".batchCount").innerHTML =
    "<span>" +
    d.visible.length +
    " / " +
    d.total +
    " 款</span>" +
    (d.review
      ? ""
      : button(
          "pickPage",
          d.a ? (all ? "取消匹配" : "全选匹配") : all ? "取消本页" : "全选本页",
          "",
          d.available.length ? "" : "disabled",
        )) +
    button("clearBatch", "清空已选", "", n ? "" : "disabled");
  $("#batchFoot").innerHTML =
    "<b>已选 " +
    n +
    " 款</b>" +
    button(
      "applyBatch",
      d.goal
        ? "保存目标"
        : d.kind === "wish"
          ? "加入心愿单"
          : d.review
            ? "确认入柜"
            : "核对清单" + icon("right"),
      d.review || d.goal ? "check" : "",
      n ? "" : "disabled",
    );
}
const batchActions = {
  bulkAdd: () => startBatch("catalog"),
  editGoal: () => startBatch("goal"),
  fillGuide: () => startBatch("guide"),
  wishGaps: () => startBatch("wish"),
  byRelease() {
    releaseSort = (releaseSort + 1) % 3;
    drawSeries();
  },
  batchReset() {
    Object.assign(batchDraft, { filters: {}, text: "", limit: 36 });
    batchPanel();
  },
  allGoal() {
    const d = batchDraft;
    d.chosen = new Set(d.a.slots);
    batchActions.batchReset();
  },
  pickBatch(i) {
    const d = batchDraft,
      k = kits[i];
    if (!d.available.includes(k)) return;
    if (d.chosen.has(k.id)) d.chosen.delete(k.id);
    else d.chosen.add(k.id);
    if (d.review) {
      if (!d.chosen.size) return batchActions.batchBack();
      return batchGrid();
    }
    $('#batchGrid [data-id="' + i + '"]').setAttribute("aria-pressed", String(d.chosen.has(k.id)));
    batchSummary();
  },
  pickPage() {
    const d = batchDraft,
      all = d.available.every((k) => d.chosen.has(k.id));
    for (const k of d.available)
      if (all) d.chosen.delete(k.id);
      else d.chosen.add(k.id);
    batchGrid();
  },
  clearBatch() {
    batchDraft.chosen.clear();
    if (batchDraft.review) return batchActions.batchBack();
    batchGrid();
  },
  moreBatch() {
    batchDraft.limit += 36;
    batchGrid();
  },
  batchBack() {
    batchDraft.review = false;
    batchPanel();
  },
  applyBatch() {
    const d = batchDraft;
    if (guest || !d.chosen.size) return;
    if (d.goal) {
      if (d.chosen.size === d.a.slots.length) delete cabinet.goals[d.a.key];
      else cabinet.goals[d.a.key] = [...d.chosen];
      showOnly = "all";
      query = "";
      searching = false;
      return commit("收藏目标已保存", index);
    }
    const todo = [...d.chosen].filter((id) => !owned(id));
    if (d.kind === "wish") {
      for (const id of todo) cabinet.plans[id] ??= { rank: 2, budget: null, pre: false };
      return commit("已加入心愿单 " + todo.length + " 款", index);
    }
    if (!d.review) {
      d.review = true;
      return batchPanel();
    }
    for (const id of todo.reverse()) insertKit(byKit.get(id), false);
    if (!d.a) {
      tab = 0;
      filters = [];
      resetList();
      sort = 0;
    } else {
      showOnly = "got";
      query = "";
      searching = false;
    }
    commit("已入柜 " + todo.length + " 款", index);
    if (!d.a) jumpToShelf();
  },
};
