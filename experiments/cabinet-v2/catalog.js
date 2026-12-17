"use strict";
// 图鉴用资料库原始型号 ID，界面下标只用于当前页面的点击事件。
const kits = JSON.parse(document.getElementById("catalog").textContent);
const byKit = new Map(kits.map((k) => [k.id, k]));
const guides = [],
  catalogFilter = { mode: 0, text: "", brand: "", line: "", kind: "", grade: "", limit: 24 };
let selectedKit,
  kitOrigin = "",
  planSort = "priority",
  catalogReturn = 0;
const clean = (s) =>
  String(s)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s·-]+/g, "");
const kitMeta = (k) => [k.brand, k.grade, k.scale, k.type].filter(Boolean).join(" · ");
function picture(k) {
  return (
    k.image ||
    "data:image/svg+xml," +
      encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="100%" height="100%" fill="#f2f2f2"/><text x="200" y="208" text-anchor="middle" font-size="26" fill="#777">暂无图片</text></svg>',
      )
  );
}
function initCatalog() {
  cabinet.goals ??= {};
  cabinet.plans ??= {};
  const buckets = new Map();
  kits.forEach((k, i) => {
    k.n = i;
    k.terms = clean([k.name, k.brand, k.grade, k.scale, k.no, k.jan, k.alias, k.type, ...k.lines].join(" "));
    const lines = k.lines.filter((s) => s !== "其他系列");
    if (k.brand === "万代" && lines.includes("高达") && k.grade) lines.push(k.grade + " 高达");
    for (const line of new Set(lines)) {
      const key = k.brand + " / " + line;
      if (!buckets.has(key)) buckets.set(key, { name: line, brand: k.brand, key, slots: [] });
      buckets.get(key).slots.push(k.id);
    }
  });
  for (const a of buckets.values()) {
    a.description = a.brand + " · 乐模已收录 " + a.slots.length + " 款，按型号计算";
    a.slots.sort(
      (l, r) =>
        Number(!!byKit.get(r).date) - Number(!!byKit.get(l).date) ||
        byKit.get(l).name.localeCompare(byKit.get(r).name, "zh-CN", { numeric: true }),
    );
    a.cover = a.slots.find((id) => byKit.get(id).image) || a.slots[0];
    guides.push(a);
  }
  guides.sort((a, b) => b.slots.length - a.slots.length);
  cabinet.following ??= ["万代 / RG 高达", "摩动核 / 星甲魂将传"].filter((key) => buckets.has(key));
  syncGuides();
}
function syncGuides() {
  const selected = cabinet.following.map((key) => guides.find((a) => a.key === key)).filter(Boolean);
  atlas.splice(2, atlas.length - 2, ...selected);
}
function guidePhoto(a) {
  const chosen = targetSlots(a).find((id) => owned(id));
  const k = byKit.get(chosen || a.cover);
  return (
    '<div class="guidePhoto"><img loading="lazy" src="' +
    picture(chosen ? k : byKit.get(targetSlots(a)[0]) || k) +
    '" alt=""><div><small>' +
    esc(a.brand) +
    "</small><b>" +
    esc(a.name) +
    "</b></div></div>"
  );
}
function guideShelf(term) {
  const cards = atlas
    .slice(2)
    .map((a, i) => {
      if (
        term &&
        !clean(a.key).includes(clean(term)) &&
        !a.slots.some((id) => byKit.get(id).terms.includes(clean(term)))
      )
        return "";
      return button("series", guidePhoto(a) + progress(a), "", 'class="albumCard" data-id="' + (i + 2) + '"');
    })
    .join("");
  return (
    '<div class="atlasList">' +
    cards +
    "</div>" +
    (!cards ? '<p class="muted">暂无匹配图鉴</p>' : "") +
    (!guest
      ? '<div class="kitLinks">' +
        button("catalog", "模型资料库", "books") +
        button("allGuides", "订阅图鉴", "add") +
        '</div><p class="scope">已收录 ' +
        kits.length.toLocaleString("zh-CN") +
        " 款 · " +
        new Set(kits.map((k) => k.brand)).size +
        " 个厂商 · 进度按库内型号统计</p>"
      : "")
  );
}
function kitMatches(k) {
  const f = catalogFilter;
  return (
    (!f.brand || f.brand === k.brand) &&
    (!f.kind || f.kind === k.type) &&
    (!f.grade || f.grade === k.grade) &&
    (!f.line || k.lines.includes(f.line)) &&
    f.text
      .trim()
      .split(/\s+/)
      .every((v) => k.terms.includes(clean(v)))
  );
}
function chooseFilter(label, key, values) {
  const list = [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, "zh-CN"));
  return (
    '<select aria-label="' +
    label +
    '" data-facet="' +
    key +
    '"><option value="">' +
    label +
    "</option>" +
    list
      .map((v) => "<option " + (catalogFilter[key] === v ? "selected" : "") + ">" + esc(v) + "</option>")
      .join("") +
    "</select>"
  );
}
function openCatalog(mode = 0, resume = false) {
  if (guest) return;
  const f = catalogFilter;
  if (!resume) Object.assign(f, { mode, text: "", brand: "", line: "", kind: "", grade: "", limit: 24 });
  panel(
    "模型资料库",
    '<div class="row switch">' +
      ["全部型号", "系列图鉴"]
        .map((s, i) => button("kitMode", s, "", 'data-id="' + i + '" aria-pressed="' + (i === f.mode) + '"'))
        .join("") +
      '<span class="grow"></span>' +
      button("wishes", "心愿单", "heart") +
      "</div>" +
      '<div class="row"><input type="search" id="kitQuery" aria-label="搜索型号" placeholder="名称、系列、品番或条码" value="' +
      esc(f.text) +
      '">' +
      button("resetCatalog", "重置") +
      "</div>" +
      '<div id="facets"></div><p class="muted" id="kitCount"></p><div id="kitResults"></div>',
  );
  dialog.classList.add("kitDialog");
  drawFacets();
  drawKits();
  $("#kitQuery").oninput = (e) => {
    f.text = e.target.value;
    f.limit = 24;
    drawKits();
  };
  $("#facets").onchange = (e) => {
    const key = e.target.dataset.facet;
    f[key] = e.target.value;
    f.limit = 24;
    if (key === "brand") {
      f.line = f.grade = "";
      drawFacets();
    }
    drawKits();
  };
  if (resume) dialog.scrollTop = catalogReturn;
}
function drawFacets() {
  const f = catalogFilter,
    rows = kits.filter((k) => !f.brand || k.brand === f.brand);
  $("#facets").innerHTML =
    chooseFilter(
      "厂商",
      "brand",
      kits.map((k) => k.brand),
    ) +
    (!f.mode
      ? chooseFilter(
          "产品线",
          "line",
          rows.flatMap((k) => k.lines),
        ) +
        chooseFilter("类型", "kind", ["拼装", "成品"]) +
        chooseFilter(
          "等级",
          "grade",
          rows.map((k) => k.grade),
        )
      : "");
}
function drawKits() {
  const f = catalogFilter;
  const rows = f.mode
    ? guides
        .filter(
          (a) =>
            (!f.brand || a.brand === f.brand) &&
            (!f.text ||
              clean(a.key).includes(clean(f.text)) ||
              a.slots.some((id) => kitMatches(byKit.get(id)))),
        )
        .sort(
          (a, b) => Number(clean(b.key).includes(clean(f.text))) - Number(clean(a.key).includes(clean(f.text))),
        )
    : kits.filter(kitMatches);
  $("#kitCount").textContent =
    rows.length + (f.mode ? " 个系列 · 订阅后显示在收藏集" : " 款 · 按资料库型号区分版本");
  $("#kitResults").innerHTML =
    rows
      .slice(0, f.limit)
      .map((r) => {
        if (f.mode) {
          const following = cabinet.following.includes(r.key);
          return (
            '<div class="line guideChoice"><img loading="lazy" src="' +
            picture(byKit.get(r.cover)) +
            '" alt=""><span class="grow">' +
            esc(r.name) +
            "<small>" +
            esc(r.brand) +
            " · " +
            r.slots.length +
            " 款</small></span>" +
            button(
              "follow",
              following ? "已订阅" : "订阅",
              following ? "check" : "add",
              'data-id="' + guides.indexOf(r) + '"',
            ) +
            "</div>"
          );
        }
        const state = owned(r.id)
          ? "已拥有"
          : cabinet.plans[r.id]
            ? "心愿单"
            : cabinet.items.some((m) => m.virtual && m.kitId === r.id)
              ? "虚拟收藏"
              : "";
        return button(
          "kitInfo",
          '<img loading="lazy" src="' +
            picture(r) +
            '" alt=""><span class="grow">' +
            esc(r.name) +
            "<small>" +
            esc(kitMeta(r)) +
            "</small></span><small>" +
            state +
            "</small>" +
            icon("right"),
          "",
          'class="line kitRow" data-id="' + r.n + '"',
        );
      })
      .join("") +
    (rows.length > f.limit ? button("moreKits", "加载更多", "down", "class=loadKits") : "") +
    (rows.length ? "" : '<p class="empty">没有匹配的型号，请换个关键词或重置筛选。</p>');
}
function source(url, text) {
  return url
    ? '<a rel="noreferrer noopener" target="_blank" href="' + esc(url) + '">' + esc(text) + " ↗</a>"
    : "";
}
function info(i, from = "") {
  selectedKit = kits[i];
  kitOrigin = from;
  const k = selectedKit,
    m = owned(k.id),
    virtual = cabinet.items.some((v) => v.virtual && v.kitId === k.id);
  const plan = cabinet.plans[k.id];
  const meta = [
    kitMeta(k),
    k.lines.join(" / "),
    k.no ? "品番 " + k.no : "",
    k.jan ? "JAN " + k.jan : "",
    k.date ? "发售 " + k.date : "",
  ].filter(Boolean);
  panel(
    "型号资料",
    '<img class="kitImage" alt="" src="' +
      picture(k) +
      '"><h3>' +
      esc(k.name) +
      '</h3><p class="muted">' +
      meta.map(esc).join("<br>") +
      "</p>" +
      '<div class="sources">' +
      source(k.source, "商品资料") +
      source(k.page, "图源 · " + k.site) +
      "</div>" +
      (guest
        ? ""
        : '<div class="kitOps">' +
          button("takeKit", m ? "已拥有 · " + (m.boxes || 1) + " 盒" : "已拥有", m ? "check" : "add") +
          (!m ? button("planKit", plan ? "编辑心愿" : "想要", "heart") : "") +
          button(
            "virtualKit",
            virtual ? "已虚拟收藏" : "虚拟收藏",
            virtual ? "check" : "books",
            virtual ? "disabled" : "",
          ) +
          "</div>" +
          (!m
            ? '<p class="muted">「已拥有」直接入柜，虚拟收藏不计入图鉴进度。</p>'
            : button("openOwned", "查看藏品", "right", 'data-id="' + m.id + '"')) +
          (plan && plan.pre ? button("arrive", "到货入柜", "check", 'class="line"') : "")),
    "",
    from ? "kitBack" : "close",
  );
}
function planEditor() {
  const k = selectedKit,
    p = cabinet.plans[k.id] || { rank: 2 };
  panel(
    "编辑心愿",
    "<h3>" +
      esc(k.name) +
      '</h3><p class="muted">' +
      esc(k.date ? "发售日期 " + k.date : "资料库暂无发售日期") +
      "</p>" +
      '<label>想要程度<select id="rank">' +
      ["优先购入", "很想要", "再看看"]
        .map(
          (v, i) =>
            '<option value="' + (i + 1) + '" ' + (p.rank === i + 1 ? "selected" : "") + ">" + v + "</option>",
        )
        .join("") +
      "</select></label>" +
      '<label>预计购入价（人民币）<input type="number" id="budget" min="0" max="99999999" step=".01" placeholder="选填，按一盒计" value="' +
      (p.budget ?? "") +
      '"></label>' +
      '<label class="pre"><input type="checkbox" id="pre" ' +
      (p.pre ? "checked" : "") +
      "> 已预订</label>" +
      (cabinet.plans[k.id] ? button("dropPlan", "移出心愿单", "", "class=accent") : ""),
    button("savePlan", "保存", "check"),
    "backInfo",
  );
}
function plans() {
  const list = Object.entries(cabinet.plans).filter(([id]) => byKit.has(id));
  const sum = list.reduce((n, [, p]) => n + Math.round((p.budget || 0) * 100), 0) / 100;
  list.sort(([a, p], [b, q]) =>
    planSort === "priority"
      ? p.rank - q.rank
      : planSort === "date"
        ? (byKit.get(a).date || "9999").localeCompare(byKit.get(b).date || "9999")
        : Number(q.pre) - Number(p.pre),
  );
  panel(
    "心愿单",
    '<div class="planSummary"><small>预计总预算 · ' +
      list.length +
      " 款</small><h2>¥ " +
      sum.toLocaleString("zh-CN", { minimumFractionDigits: 2 }) +
      "</h2><p>已预订 " +
      list.filter(([, p]) => p.pre).length +
      " 款 · 未填预算 " +
      list.filter(([, p]) => p.budget == null).length +
      " 款</p></div>" +
      '<div class="row switch">' +
      ["想要程度", "发售日期", "预订优先"]
        .map((v, i) =>
          button(
            "planSort",
            v,
            "",
            'data-id="' + i + '" aria-pressed="' + (["priority", "date", "pre"][i] === planSort) + '"',
          ),
        )
        .join("") +
      "</div>" +
      list
        .map(([id, p]) => {
          const k = byKit.get(id);
          return button(
            "planInfo",
            '<img alt="" src="' +
              picture(k) +
              '"><span class="grow">' +
              esc(k.name) +
              "<small>" +
              ["", "优先购入", "很想要", "再看看"][p.rank] +
              (p.pre ? " · 已预订" : "") +
              " · " +
              esc(k.date || "发售日待补") +
              "</small></span><b>" +
              (p.budget == null ? "—" : "¥" + p.budget) +
              "</b>",
            "",
            'class="line kitRow" data-id="' + k.n + '"',
          );
        })
        .join("") +
      (!list.length ? '<p class="muted">还没有心愿。在型号详情点「想要」，设定预算和优先级。</p>' : "") +
      button("catalog", "浏览模型资料库", "books", 'class="line"') +
      (cabinet.wishes.length
        ? button("demoWishes", "演示系列心愿 · " + cabinet.wishes.length, "heart", 'class="line"')
        : ""),
  );
}
function addKit(virtual) {
  const k = selectedKit;
  const existing = cabinet.items.find((m) => m.kitId === k.id && m.virtual === virtual);
  if (existing) {
    if (virtual) return;
    panel(
      "拥有数量",
      "<h3>" +
        esc(k.name) +
        '</h3><p class="muted">同款多盒只点亮一个图鉴位置。</p><label>盒数<input type="number" id="boxes" min="1" max="999" value="' +
        (existing.boxes || 1) +
        '"></label>',
      button("saveBoxes", "保存", "check"),
      "backInfo",
    );
    return;
  }
  insertKit(k, virtual);
  commit(virtual ? "已加入虚拟收藏，图鉴进度不变" : "已加入实体收藏", index);
}
function insertKit(k, virtual) {
  const id = Math.max(...cabinet.items.map((m) => m.id)) + 1;
  const m = {
    id,
    kitId: k.id,
    name: k.name,
    meta: kitMeta(k),
    photo: picture(k),
    virtual,
    tags: [...k.lines, k.grade, k.no, k.jan].filter(Boolean),
  };
  if (!virtual) {
    m.boxes = 1;
    m.status = statuses[0];
    delete cabinet.plans[k.id];
  }
  cabinet.items.unshift(m);
  if (!virtual && !atlas.some((a) => a.slots.includes(k.id))) {
    const a =
      guides.find((g) => g.slots.includes(k.id) && g.name === k.grade + " 高达") ||
      guides.find((g) => g.slots.includes(k.id));
    if (a) {
      cabinet.following.push(a.key);
      syncGuides();
    }
  }
}
async function saveBrowse(msg) {
  library();
  try {
    await store("readwrite", cabinet);
    toast(msg);
  } catch {
    toast("当前浏览器无法保存，仅本次有效");
  }
}
function guestCatalog(doc, copy) {
  delete copy.plans;
  delete copy.goals;
  const visible = new Set([...atlas.slice(2).flatMap((a) => a.slots), ...copy.items.map((m) => m.kitId)]);
  doc.querySelector("#catalog").textContent = JSON.stringify(
    JSON.parse($("#catalog").textContent).filter((k) => visible.has(k.id)),
  ).replaceAll("<", "\\u003c");
}
const kitActions = {
  catalog: () => openCatalog(),
  allGuides: () => openCatalog(1),
  kitMode: (id) => openCatalog(id),
  resetCatalog: () => openCatalog(catalogFilter.mode),
  moreKits: () => {
    catalogFilter.limit += 24;
    drawKits();
  },
  kitInfo: (id) => {
    catalogReturn = dialog.scrollTop;
    info(id, "catalog");
  },
  kitPage: (id) => info(id),
  kitBack: () => (kitOrigin === "plans" ? plans() : openCatalog(0, true)),
  backInfo: () => info(selectedKit.n, kitOrigin),
  openOwned: (id) => detail(id),
  planInfo: (id) => info(id, "plans"),
  follow: (i) => {
    const a = guides[i],
      was = cabinet.following.includes(a.key);
    if (was) cabinet.following = cabinet.following.filter((s) => s !== a.key);
    else cabinet.following.push(a.key);
    const previous = atlas[series];
    syncGuides();
    if (previous) series = atlas.indexOf(previous);
    if (previous?.key) series = atlas.findIndex((x) => x.key === previous.key);
    drawKits();
    saveBrowse(was ? "已取消订阅，藏品仍保留" : "已订阅，可在收藏集查看");
  },
  plans,
  planKit: planEditor,
  planSort: (i) => {
    planSort = ["priority", "date", "pre"][i];
    plans();
  },
  savePlan: () => {
    const field = $("#budget");
    if (!field.reportValidity()) return;
    cabinet.plans[selectedKit.id] = {
      rank: +$("#rank").value,
      budget: field.value ? field.valueAsNumber : null,
      pre: $("#pre").checked,
    };
    plans();
    saveBrowse("心愿已保存");
  },
  dropPlan: () => {
    delete cabinet.plans[selectedKit.id];
    plans();
    saveBrowse("已移出心愿单");
  },
  takeKit: () => addKit(false),
  arrive: () => addKit(false),
  virtualKit: () => addKit(true),
  saveBoxes: () => {
    const input = $("#boxes");
    if (!input.value || !input.reportValidity()) return;
    const model = owned(selectedKit.id);
    if (model.copies) {
      if (input.valueAsNumber < model.copies.length) return toast("请在藏品档案里逐盒确认移除，避免丢失日志");
      while (model.copies.length < input.valueAsNumber) model.copies.push(newCopy(model));
      summarizeCopies(model);
    } else model.boxes = input.valueAsNumber;
    commit("盒数已更新，收集进度按款计算", index);
  },
};
