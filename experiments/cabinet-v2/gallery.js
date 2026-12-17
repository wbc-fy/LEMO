"use strict";
const $ = (selector) => document.querySelector(selector);
const dialog = $("dialog");
const icons = {
  sliders: "M3 7h4m6 0h8M3 17h9m6 0h3M13 7a3 3 0 1 1-6 0 3 3 0 1 1 6 0m5 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  single: "M3 3h18v18H3Z",
  compact: Array.from(
    { length: 9 },
    (_, i) => "M" + (2 + (i % 3) * 7) + " " + (2 + Math.floor(i / 3) * 7) + "h5v5h-5z",
  ).join(""),

  share: "M12 15V2m-5 5 5-5 5 5M4 11v9a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-9",
  add: "M12 4v16M4 12h16",
  edit: "m15 5 4 4M4 16 17 3q1-1 2 0l2 2q1 1 0 2L8 20l-5 1Z",
  right: "m9 5 7 7-7 7",
  left: "m15 5-7 7 7 7",
  up: "m5 15 7-7 7 7",
  down: "m5 9 7 7 7-7",
  close: "m5 5 14 14M19 5 5 19",
  expand: "M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6",
  search: "M17 10a7 7 0 1 0-14 0 7 7 0 0 0 14 0Zm-2 5 6 6",
  grid: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  more: "M3 4h18M3 12h18M3 20h18M8 4v16m8-16v16",
  star: "m12 2 3 6.5 7 1-5 5 1 7-6-3.5L6 21.5l1-7-5-5 7-1Z",
  eye: "M2 12Q12-4 22 12 12 28 2 12ZM15 12a3 3 0 1 0-6 0 3 3 0 1 0 6 0",
  grip: "M5 8h14M5 12h14M5 16h14",
  check: "m4 12 5 5L20 6",
  sort: "M7 3v18m-4-4 4 4 4-4m6 4V3m-4 4 4-4 4 4",
  photo: "M3 4h18v16H3zM3 16l5-5 5 5 3-3 5 5M16 8h.1",
  crop: "M6 2v16h16M2 6h16v16",
  download: "M12 2v13m-5-5 5 5 5-5M3 16v5h18v-5",
  back: "M20 12H4m7 7-7-7 7-7",
};
function icon(key) {
  return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + icons[key] + '"/></svg>';
}
function esc(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
const button = (action, label, key = "", attrs = "") =>
  '<button type="button" data-act="' +
  action +
  '" ' +
  attrs +
  ">" +
  (key ? icon(key) : "") +
  label +
  "</button>";
const square = (action, key, label, attrs = "") =>
  button(action, "", key, 'class="square" aria-label="' + label + '" ' + attrs);
const seed = {
  name: "朱雀的格纳库",
  intro: "入坑第七年，偏爱机械感与重涂。",
  order: [3, 1, 0, 2],
  items: [
    ["苍蓝之翼", "机甲工坊 · 1/100", "../../public/cabinet/blue.webp"],
    ["白昼 GT", "车迷坊 · 1/64", "../../public/cabinet/gt.webp"],
    ["和风武士姬", "樱工房 · 1/7", "../../public/cabinet/samurai.webp"],
    ["赤红彗星 高速型", "机甲工坊 · 1/100", "../../public/cabinet/comet.webp"],
    ["金色独角兽", "万代 · 1/144", "../../public/toolbox/lm01-preview.webp"],
    ["深空巡检机", "机械设计 · 胸像", "../../public/note-covers/mecha.webp"],
    ["风洞测试车", "车迷坊 · 1/43", "../../public/note-covers/racer.webp"],
    ["月面探测车", "太空计划 · 1/35", "../../public/note-covers/rover.webp"],
    ["海岸灯塔", "微缩场景", "../../public/note-covers/lighthouse.webp"],
    ["春日露营", "微缩场景", "../../public/note-covers/camper.webp"],
    ["水上飞机", "微缩场景", "../../public/note-covers/seaplane.webp"],
    ["滨海列车", "微缩场景", "../../public/note-covers/train.webp"],
  ].map(([name, meta, photo], id) => ({ id, name, meta, photo, virtual: id >= 8 })),
};
const avatar = "../../public/note-covers/scout.webp";
const stamp = JSON.parse($("#snapshot").textContent);
const key = "lemo.experiment.cabinet2";
let cabinet = stamp || structuredClone(seed),
  guest = !!stamp,
  index = 0,
  tab = 2,
  layout = 0,
  sort = 0;
let query = "",
  group = -1,
  draft,
  current,
  crop,
  screenMode,
  backTo,
  alarm,
  swipe,
  held;
let sets = [
  ["机甲档案", [3, 0, 4, 5]],
  ["极速收藏", [1, 6]],
  ["海岸线", [8, 10, 11]],
];
const item = (id) => cabinet.items.find((m) => m.id === id);
const stagePhoto = (m) => m.banner || m.photo;
const active = () =>
  cabinet.order.length
    ? cabinet.order
    : cabinet.items
        .filter((m) => !m.virtual)
        .slice(0, 5)
        .map((m) => m.id);
const pad = (n) => String(n).padStart(2, "0");
const desktop = () => matchMedia("(min-width:960px)").matches;
const original = () => ({ mobile: [0.5, 0.5, 1], wide: [0.5, 0.5, 1] });
const settings = (m) => m.view || (m.id === 3 ? { mobile: [0.71, 0.5, 1], wide: [0.5, 0.47, 1] } : original());
function toast(msg) {
  const el = $("#notice");
  (dialog.open ? dialog : document.body).append(el);
  el.textContent = msg;
  clearTimeout(alarm);
  alarm = setTimeout(() => (el.textContent = ""), 2600);
}
// 单文件副本只使用本地数据库。访客导出件不读取或写入柜主的数据。
let db;
async function store(mode, value, row = "cabinet24") {
  if (!db)
    db = await new Promise((resolve, reject) => {
      const req = indexedDB.open(key, 1);
      req.onupgradeneeded = () => req.result.createObjectStore("cabinet");
      req.onerror = () => reject(req.error);
      req.onsuccess = () => resolve(req.result);
    });
  return new Promise((resolve, reject) => {
    const tx = db.transaction("cabinet", mode);
    const table = tx.objectStore("cabinet");
    const req = value ? table.put(value, row) : table.get(row);
    tx.oncomplete = () => resolve(req.result);
    tx.onabort = () => reject(tx.error);
  });
}
async function commit(msg, focus = 0) {
  if (guest) return;
  index = focus;
  closeDialog();
  render();
  try {
    await store("readwrite", cabinet);
    toast(msg);
  } catch {
    toast("浏览器未允许保存，本次预览有效");
  }
}
function closeDialog() {
  document.body.append($("#notice"));
  $("#notice").textContent = "";
  dialog.close();
  dialog.innerHTML = "";
  dialog.className = "";
}
function panel(name, content, action = "", back = "close") {
  document.body.append($("#notice"));
  $("#notice").textContent = "";
  dialog.className = "";
  dialog.setAttribute("aria-label", name);
  dialog.innerHTML =
    '<div class="bar"><h2 class="grow">' +
    name +
    "</h2>" +
    action +
    square(back, back === "close" ? "close" : "back", back === "close" ? "关闭" : "返回") +
    '</div><div class="pad">' +
    content +
    "</div>";
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}
function rail() {
  const order = active();
  return (
    '<div class="rail">' +
    (order.length > 1 ? square("prev", "left", "上一件") : "") +
    order
      .map((id, i) =>
        button(
          "jump",
          '<img alt="" src="' + stagePhoto(item(id)) + '">',
          "",
          'class="thumb" aria-label="第' +
            (i + 1) +
            '件" data-id="' +
            i +
            '" aria-pressed="' +
            (i === index) +
            '"',
        ),
      )
      .join("") +
    '<span class="num">' +
    pad(index + 1) +
    " <i>/ " +
    pad(order.length) +
    "</i></span>" +
    (order.length > 1 ? square("next", "right", "下一件") : "") +
    "</div>"
  );
}
function hero() {
  const m = item(active()[index]);
  $("#hero").innerHTML =
    '<button class="surface" data-act="view" aria-label="沉浸欣赏"><img class="art" alt="' +
    esc(m.name) +
    '" src="' +
    stagePhoto(m) +
    '"></button>' +
    '<div class="identity"><img alt="" src="' +
    avatar +
    '"><div>' +
    button(guest ? "about" : "settings", esc(cabinet.name) + (guest ? "" : icon("edit"))) +
    "<p>" +
    esc(cabinet.intro) +
    "</p></div></div>" +
    button("view", icon("expand"), "", 'class="expand square" aria-label="全屏欣赏"') +
    '<div class="heroFoot"><div class="eyebrow">展台精选</div>' +
    button(
      "detail",
      "<span>" + esc(m.name) + "</span>" + icon("right"),
      "",
      'class="title" data-id="' + m.id + '"',
    ) +
    '<p class="sub cut">' +
    esc(m.meta) +
    "</p></div>" +
    rail();
  fitHero();
}
// 用可移动余量的百分比记录坐标，避免窗口宽度变化时构图偏移。
function place(img, [x, y, z]) {
  if (!img) return;
  if (!img.naturalWidth) {
    img.onload = () => place(img, [x, y, z]);
    return;
  }
  const box = img.parentElement,
    w = box.clientWidth,
    h = box.clientHeight;
  const ratio = Math.max(w / img.naturalWidth, h / img.naturalHeight) * z;
  const width = img.naturalWidth * ratio,
    height = img.naturalHeight * ratio;
  Object.assign(img.style, {
    width: width + "px",
    height: height + "px",
    left: (w - width) * x + "px",
    top: (h - height) * y + "px",
  });
}
function fitHero() {
  place($("#hero .art"), settings(item(active()[index]))[desktop() ? "wide" : "mobile"]);
}
function render() {
  $("header").innerHTML =
    '<div class="brand"><img src="../../public/brand/lemo-m15.svg" alt=""><strong>LEMO</strong><span>乐模</span></div><div class="grow"></div>' +
    (stamp
      ? button("poster", "海报", "download")
      : guest
        ? button("leave", "返回我的展柜", "back")
        : button("preview", "预览", "eye") + button("share", "分享", "share") + button("add", "入柜", "add"));
  $("footer").textContent = guest ? "LEMO　/　公开展柜" : "LEMO　/　个人收藏馆 2.4　·　体验副本";
  hero();
  drawTreasures();
  library();
}
// 与正式展柜共用的浏览规则：同组多选取并集，不同组取交集。
const statuses = ["收藏展示", "预定中", "堆积中", "已完成"];
const sortNames = ["最新入柜", "最早入柜", "价格从高到低", "价格从低到高", "名称排序"];
const layouts = ["画廊", "紧凑陈列", "单列大图"];
let filters = [],
  pending = [],
  options = [],
  searching = false;
function enrich() {
  const demo = [
    [3, "机甲 重涂", 368],
    [2, "车模 跑车", 89],
    [1, "手办", 599],
    [0, "机甲 重涂", 459],
    [3, "机甲 高达", 298],
    [2, "机甲 胸像", 120],
    [0, "车模 跑车", 166],
    [2, "车模 太空", 95],
  ];
  for (const m of cabinet.items) {
    if (m.virtual) continue;
    const [s, t, p] = demo[m.id] || [0, "", null];
    if (!stamp) m.status ??= statuses[s];
    m.tags ??= t.split(" ").filter(Boolean);
    if (!stamp && !m.copies) m.price ??= p;
  }
}
const brand = (m) => m.meta.split("·")[0].trim();
function matches(m, chosen) {
  const tags = m.tags || [];
  if (tab === 0) {
    const fields = [m.copies?.map((b) => b.status) || [m.status], [brand(m)], tags];
    if (
      fields.some((values, i) => {
        const group = chosen.filter((v) => v.group === i);
        return group.length && !group.some((f) => values.includes(f.value));
      })
    )
      return false;
  }
  return [m.name, m.meta, ...tags, guest ? "" : boxLabel(m)]
    .join(" ")
    .toLowerCase()
    .includes(query.trim().toLowerCase());
}
function filterPanel() {
  const models = cabinet.items.filter((m) => !m.virtual);
  const groups = [
    guest ? [] : statuses,
    [...new Set(models.map(brand))],
    [...new Set(models.flatMap((m) => m.tags))],
  ];
  pending = filters.slice();
  options = [];
  const html = groups
    .map((values, group) =>
      !values.length
        ? ""
        : "<fieldset><legend>" +
          ["收藏状态", "品牌", "标签"][group] +
          '</legend><div class="facets">' +
          values
            .map((value) => {
              const id = options.push({ group, value }) - 1;
              return button("pickFilter", esc(value), "", 'data-id="' + id + '"');
            })
            .join("") +
          "</div></fieldset>",
    )
    .join("");
  panel(
    "筛选藏品",
    html +
      '<div class="foot filterFoot">' +
      button("resetFilters", "重置") +
      button("applyFilters", "查看结果") +
      "</div>",
  );
  updateChoices();
}
function updateChoices() {
  for (const btn of dialog.querySelectorAll("[data-act=pickFilter]")) {
    const f = options[btn.dataset.id];
    btn.setAttribute(
      "aria-pressed",
      pending.some((v) => v.group === f.group && v.value === f.value),
    );
  }
  const count = cabinet.items.filter((m) => !m.virtual && matches(m, pending)).length;
  dialog.querySelector("[data-act=applyFilters]").textContent = "查看 " + count + " 件藏品";
}
function sorts() {
  return guest || tab !== 0 ? [0, 1, 4] : [0, 1, 2, 3, 4];
}
function sortLabel(i) {
  return tab === 2 && i < 2 ? ["最新创建", "最早创建"][i] : sortNames[i];
}
function sortPanel() {
  panel(
    tab === 2 ? "收藏集排序" : "藏品排序",
    sorts()
      .map((i) =>
        button(
          "chooseSort",
          '<span class="grow">' + sortLabel(i) + "</span>" + (sort === i ? icon("check") : ""),
          "",
          'class="line" data-id="' + i + '" aria-pressed="' + (i === sort) + '"',
        ),
      )
      .join(""),
  );
}
function preferences() {
  try {
    const saved = JSON.parse(localStorage.getItem(key + ".cabinet24.browse." + guest) || "{}");
    layout = layouts[saved.layout] ? saved.layout : 0;
    sort = sorts().includes(saved.sort) ? saved.sort : 0;
  } catch {
    sort = layout = 0;
  }
}
function remember() {
  try {
    localStorage.setItem(key + ".cabinet24.browse." + guest, JSON.stringify({ sort, layout }));
  } catch {}
}
function toolbar() {
  const count = tab === 0 ? filters.length : 0;
  $("#filters").innerHTML = searching
    ? '<div class="row grow live">' +
      icon("search") +
      '<input type="search" id="query" aria-label="搜索藏品" placeholder="搜索藏品、品牌或标签" value="' +
      esc(query) +
      '"></div>' +
      button("cancelSearch", "取消")
    : (tab === 0
        ? button(
            "filter",
            "筛选" + (count ? " " + count : ""),
            "sliders",
            'aria-haspopup="dialog" aria-pressed="' + !!count + '"',
          )
        : "") +
      (group >= 0
        ? button("sets", sets[group][0], "left")
        : button("sort", sortNames[sort] + icon("down"), "", 'aria-haspopup="dialog"')) +
      '<div class="grow"></div>' +
      square("search", "search", "搜索藏品") +
      square(
        "density",
        ["grid", "compact", "single"][layout],
        "当前" + layouts[layout] + "，切换到" + layouts[(layout + 1) % 3],
      );
  if (tab === 2) collectionTools();
  $("#applied").innerHTML =
    tab === 0
      ? filters
          .map(({ value }, i) =>
            button(
              "removeFilter",
              esc(value) + " ×",
              "",
              'aria-label="移除筛选：' + esc(value) + '" data-id="' + i + '"',
            ),
          )
          .join("")
      : "";
  if (!guest && tab === 0 && filters.some((f) => f.group === 0 && f.value === statuses[2]))
    $("#applied").insertAdjacentHTML("beforeend", button("drawBuild", "今天拼什么", "grid"));
  if (searching) {
    const input = $("#query");
    input.oninput = () => {
      query = input.value;
      drawList();
    };
    input.onkeydown = (e) => {
      if (e.key === "Escape" && !e.isComposing) {
        e.preventDefault();
        actions.cancelSearch();
      }
    };
  }
}
function metadata(m) {
  if (guest || !m.status) return esc(m.meta);
  const price = !guest && [2, 3].includes(sort) && m.price != null ? " · ¥" + m.price : "";
  return (
    esc(m.meta) +
    (m.boxes > 1 ? " · " + m.boxes + " 盒" : "") +
    ' <span class="status">' +
    esc(boxLabel(m)) +
    "</span>" +
    price
  );
}
function library() {
  const nums = [
    cabinet.items.reduce((n, m) => n + (m.virtual ? 0 : m.boxes || 1), 0),
    cabinet.items.filter((m) => m.virtual).length,
    sets.length + atlas.length,
  ];
  $("nav").innerHTML = ["实体收藏", "虚拟收藏", "收藏集"]
    .map((n, i) =>
      button(
        "tab",
        n + " <small>" + nums[i] + "</small>",
        "",
        'data-id="' + i + '" aria-pressed="' + (i === tab) + '"',
      ),
    )
    .join("");
  toolbar();
  drawList();
}
function drawList() {
  $("#grid").className = ["", "dense", "single"][layout];
  if (tab === 2 && series >= 0) return drawSeries();
  if (tab === 2 && group < 0) return drawAlbums();
  const list = group >= 0 ? sets[group][1].map(item) : cabinet.items.filter((m) => +m.virtual === tab);
  if (group < 0) {
    if (sort === 1) list.reverse();
    if (sort === 4) list.sort((a, b) => a.name.localeCompare(b.name, "zh-CN", { numeric: true }));
    if (!guest && tab === 0 && (sort === 2 || sort === 3))
      list.sort((a, b) =>
        a.price == null
          ? Number(b.price != null)
          : b.price == null
            ? -1
            : (a.price - b.price) * (sort === 2 ? -1 : 1),
      );
  }
  const html =
    list
      .filter((m) => matches(m, filters))
      .map((m) =>
        button(
          "detail",
          '<div class="tile"><img alt="" src="' +
            m.photo +
            '">' +
            (!guest && cabinet.order.includes(m.id)
              ? '<span class="mark" aria-label="已上展台">' + icon("star") + "</span>"
              : "") +
            '</div><b class="cut">' +
            esc(m.name) +
            '</b><small class="cut">' +
            metadata(m) +
            "</small>",
          "",
          'class="card" data-id="' + m.id + '"',
        ),
      )
      .join("") ||
    '<p class="empty">没有匹配的收藏　' + button("clear", tab === 0 ? "清除搜索和筛选" : "清除搜索") + "</p>";
  $("#grid").innerHTML =
    (group >= 0
      ? '<div class="collectionHeading"><h2>' +
        esc(sets[group][0]) +
        "</h2><p>" +
        sets[group][1].length +
        " 件藏品 " +
        esc(sets[group][2] || "") +
        "</p></div>"
      : "") + html;
}
function showViewer() {
  const m = item(active()[index]);
  dialog.className = "viewer";
  dialog.setAttribute("aria-label", "沉浸欣赏");
  dialog.innerHTML =
    '<div class="surface"><img src="' +
    stagePhoto(m) +
    '" alt="' +
    esc(m.name) +
    '"></div><div class="bar"><b class="grow cut">' +
    esc(cabinet.name) +
    "</b>" +
    square("close", "close", "退出欣赏") +
    '</div><div class="caption"><h3 class="cut">' +
    esc(m.name) +
    '</h3><p class="sub cut">' +
    esc(m.meta) +
    "</p></div>" +
    rail();
  if (!dialog.open) dialog.showModal();
}
function step(i) {
  index = (i + active().length) % active().length;
  hero();
  if (dialog.className === "viewer") showViewer();
}
function detail(id) {
  current = id;
  const m = item(id),
    pinned = cabinet.order.includes(id);
  const tools = !guest && !m.virtual;
  panel(
    "藏品详情",
    '<img class="detail" src="' +
      m.photo +
      '" alt=""><br><h3>' +
      esc(m.name) +
      '</h3><p class="muted">' +
      esc(m.meta) +
      (!guest && m.status ? " · " + esc(boxLabel(m)) : "") +
      (m.boxes > 1 ? " · " + m.boxes + " 盒" : "") +
      (tools && m.price != null ? (m.boxes > 1 ? " · 已录合计 ¥" : " · 入手价 ¥") + m.price : "") +
      (m.tags?.length ? "<br>" + esc(m.tags.join(" · ")) : "") +
      "</p>" +
      archiveBlock(m) +
      storyBlock(m) +
      (m.kitId && byKit.has(m.kitId)
        ? button(
            "kitPage",
            '<span class="grow">型号资料与图源</span>' + icon("right"),
            "books",
            'class="line" data-id="' + byKit.get(m.kitId).n + '"',
          )
        : "") +
      (tools
        ? button(
            "crop",
            '<span class="grow">展台照片与构图</span><img alt="" src="' + stagePhoto(m) + '">' + icon("right"),
            "crop",
            'class="line"',
          ) + '<p class="muted">单独设置展台照片，不改变收藏列表封面。</p>'
        : "") +
      (!guest
        ? button("addToAlbum", '<span class="grow">加入收藏集</span>' + icon("right"), "books", 'class="line"')
        : "") +
      (m.banner && (!guest || pinned) ? '<img class="detail" alt="展台照片" src="' + m.banner + '">' : ""),
    tools ? button("pin", pinned ? "从展台撤下" : "放上展台", "star") : "",
  );
}
function settingsPanel() {
  draft = structuredClone(cabinet.order);
  panel(
    "展柜设置",
    '<label>展柜名称<input id="name" maxlength="18" value="' +
      esc(cabinet.name) +
      '"></label>' +
      '<label>展柜介绍<textarea id="intro" maxlength="60" rows="2">' +
      esc(cabinet.intro) +
      "</textarea></label>" +
      '<div class="row"><b class="grow">展台精选</b><span class="muted">拖动排序 · 最多 5 件</span></div><div id="order"></div>' +
      '<p class="muted">在藏品详情选择「放上展台」。未指定时，自动展示最近入柜的五件作品。</p>',
    button("save", "保存", "check"),
  );
  drawOrder();
}
function drawOrder() {
  $("#order").innerHTML =
    draft
      .map(
        (id, i) =>
          '<div class="line" data-pos="' +
          i +
          '"><span class="grip">' +
          icon("grip") +
          '</span><img alt="" src="' +
          stagePhoto(item(id)) +
          '"><b class="grow cut">' +
          esc(item(id).name) +
          "</b>" +
          square("up", "up", "上移", 'data-id="' + i + '" ' + (!i ? "disabled" : "")) +
          square("down", "down", "下移", 'data-id="' + i + '" ' + (i === draft.length - 1 ? "disabled" : "")) +
          "</div>",
      )
      .join("") || "<p>自动展示</p>";
}
function move(from, to) {
  draft.splice(to, 0, draft.splice(from, 1)[0]);
  drawOrder();
}
function pin() {
  let ids = cabinet.order;
  if (ids.includes(current)) {
    cabinet.order = ids.filter((i) => i !== current);
    commit(cabinet.order.length ? "已从展台撤下" : "已恢复自动展示");
    return;
  }
  if (ids.length === 5 && !confirm("展台已满，要替换最后一件「" + item(ids[4]).name + "」吗？")) return;
  cabinet.order = [current, ...ids].slice(0, 5);
  commit("已放在展台首位");
}
function cropPanel() {
  const m = item(current);
  screenMode = desktop() ? "wide" : "mobile";
  crop = { banner: m.banner, view: structuredClone(settings(m)) };
  panel(
    "展台照片与构图",
    '<div class="row switch">' +
      button("mobile", "手机") +
      button("wide", "桌面") +
      '<span class="grow"></span>' +
      button("pick", "换照片", "photo") +
      '</div><div class="crop" tabindex="0" aria-label="拖动或按方向键调整构图"><img alt="" class="art"></div><div class="row"><b class="grow">缩放</b><span id="scale"></span>' +
      button("reset", "重置") +
      '</div><input type="range" aria-label="缩放" min="1" max="3" step=".01"><p class="muted">拖动照片调整位置。手机与桌面分别保留构图。</p>' +
      '<div class="foot">' +
      button("cover", "使用列表封面") +
      button("apply", cabinet.order.includes(current) ? "保存构图" : "保存并上台", "check") +
      "</div>",
    "",
    "return",
  );
  showCrop();
  $("input[type=range]").oninput = (e) => {
    crop.view[screenMode][2] = +e.target.value;
    fitCrop();
  };
}
function showCrop() {
  for (const btn of dialog.querySelectorAll(".switch button:not([data-act=pick])"))
    btn.setAttribute("aria-pressed", btn.dataset.act === screenMode);
  $(".crop").classList.toggle("wide", screenMode === "wide");
  $(".crop img").src = crop.banner || item(current).photo;
  fitCrop();
}
function fitCrop() {
  const model = crop.view[screenMode];
  $("input[type=range]").value = model[2];
  $("#scale").textContent = Math.round(model[2] * 100) + "%";
  place($(".crop img"), model);
}
function upload(done) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/jpeg,image/png,image/webp";
  const content = dialog.querySelector(".pad");
  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 20000000)
      return toast("请选择小于 20 MB 的 JPG、PNG 或 WebP 照片");
    try {
      const image = await createImageBitmap(file),
        canvas = document.createElement("canvas");
      const k = Math.min(1, 2400 / Math.max(image.width, image.height));
      canvas.width = Math.round(image.width * k);
      canvas.height = Math.round(image.height * k);
      canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
      image.close();
      if (content.isConnected) done(canvas.toDataURL("image/webp", 0.92));
    } catch {
      toast("无法读取照片，请换一张");
    }
  };
  input.click();
}
function add() {
  entrySlot = undefined;
  draft = null;
  panel(
    "新藏品",
    (kits.length
      ? button("bulkAdd", '<span class="grow">批量入柜</span>' + icon("right"), "grid", 'class="line"') +
        button("catalog", "从模型资料库选择", "books", 'class="line"')
      : "") +
      '<label>名称<input id="name" maxlength="30" placeholder="藏品名称"></label><label>品牌与比例<input id="meta" maxlength="30" placeholder="如 万代 · 1/100"></label>' +
      '<label>收藏状态<select id="status">' +
      statuses.map((s) => "<option>" + s + "</option>").join("") +
      '</select></label><label>标签<input id="tags" maxlength="50" placeholder="如 机甲 重涂，用空格分隔"></label><label>入手价（仅自己可见）<input id="price" type="number" min="0" inputmode="decimal" placeholder="选填"></label>' +
      button("upload", "选择照片", "photo", 'class="line"') +
      '<img id="newPhoto" style="max-height:28dvh;max-width:100%;margin:auto" alt="">',
    button("create", "确认入柜", "check"),
  );
}
function nameValue() {
  const name = $("#name").value.trim();
  if (!name) {
    $("#name").focus();
    toast("请先填写名称");
  }
  return name;
}
function share() {
  panel(
    "分享展柜",
    "<h3>" +
      esc(cabinet.name) +
      '</h3><p class="muted">' +
      active().length +
      " 件展台藏品 · " +
      cabinet.items.length +
      " 件收藏</p>" +
      [
        ["preview", "预览访客视角", "eye"],
        ["poster", "保存当前作品海报", "photo"],
        ["export", "导出只读展柜", "download"],
      ]
        .map(([act, text, key]) =>
          button(act, '<span class="grow">' + text + "</span>" + icon("right"), key, 'class="line"'),
        )
        .join("") +
      '<p class="muted">离线副本不会生成线上链接。只读文件包含全部列表照片、上台作品的展示图和已公开的故事、配图和制作日志。私密日志、入手价、渠道、备注与心愿单不会导出。</p>',
  );
}
function download(blob, ext, name = cabinet.name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name.replace(/[^a-zA-Z0-9一-龥]/g, "_") + "." + ext;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
// 只序列化公开展示内容，排除编辑框、未保存草稿及已撤下的独立照片。
function exportViewer() {
  const doc = document.documentElement.cloneNode(true);
  for (const el of doc.querySelectorAll("header,main>*,dialog,#notice")) el.replaceChildren();
  doc.querySelector("dialog").removeAttribute("open");
  doc.querySelector("title").textContent = cabinet.name + " · 乐模展柜";
  const copy = structuredClone(cabinet);
  delete copy.wishes;
  guestCatalog(doc, copy);
  for (const m of copy.items) {
    const shared = publicBuilds(m);
    if (shared.length) m.sharedBuilds = shared;
    delete m.copies;
    delete m.status;
    delete m.price;
    if (!m.published) {
      delete m.story;
      delete m.storyPhotos;
    }
    if (!active().includes(m.id)) {
      delete m.banner;
      delete m.view;
    }
  }
  doc.querySelector("#snapshot").textContent = JSON.stringify(copy).replaceAll("<", "\\u003c");
  download(new Blob(["<!doctype html>\n", doc.outerHTML], { type: "text/html;charset=utf-8" }), "html");
}
async function poster() {
  const m = item(active()[index]),
    img = new Image();
  img.src = stagePhoto(m);
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1440;
  const c = canvas.getContext("2d");
  c.fillStyle = "#111216";
  c.fillRect(0, 0, 1080, 1440);
  const [x, y, z] = settings(m).mobile;
  const ratio = Math.max(1080 / img.width, 924 / img.height) * z;
  const w = img.width * ratio,
    h = img.height * ratio;
  c.save();
  c.beginPath();
  c.rect(0, 0, 1080, 924);
  c.clip();
  c.drawImage(img, (1080 - w) * x, (924 - h) * y, w, h);
  c.restore();
  function text(value, size, pos, color = "#fff") {
    c.fillStyle = color;
    c.font = "600 " + size + "px sans-serif";
    c.fillText(value, 66, pos, 948);
  }
  text("镇 柜 之 作    /    " + pad(index + 1), 30, 1010, "#ff5670");
  text(m.name, 68, 1118);
  text(m.meta, 34, 1186, "#c5c6cb");
  c.fillStyle = "#47474a";
  c.fillRect(66, 1254, 948, 2);
  text(cabinet.name, 40, 1354);
  c.textAlign = "right";
  c.font = "bold 40px Arial";
  c.fillText("LEMO", 1014, 1354);
  canvas.toBlob((b) => (b ? download(b, "png") : toast("海报导出失败")));
}
function resetList() {
  series = -1;
  query = "";
  group = -1;
  searching = false;
  preferences();
  library();
}
const actions = {
  ...workshopActions,
  ...batchActions,
  ...museumActions,
  ...albumActions,
  ...kitActions,
  settings: settingsPanel,
  detail,
  share,
  add,
  view: showViewer,
  close: closeDialog,
  prev: () => step(index - 1),
  next: () => step(index + 1),
  jump: step,
  about: () => panel("关于展柜", "<h3>" + esc(cabinet.name) + "</h3><p>" + esc(cabinet.intro) + "</p>"),
  tab: (id) => {
    tab = id;
    resetList();
  },
  set: (id) => {
    group = id;
    series = -1;
    searching = false;
    query = "";
    library();
    jumpToShelf();
  },
  sets: resetList,
  density: () => {
    layout = (layout + 1) % 3;
    remember();
    library();
  },
  filter: filterPanel,
  pickFilter: (id) => {
    const f = options[id],
      pos = pending.findIndex((v) => v.group === f.group && v.value === f.value);
    if (pos >= 0) pending.splice(pos, 1);
    else pending.push(f);
    updateChoices();
  },
  resetFilters: () => {
    pending = [];
    updateChoices();
  },
  applyFilters: () => {
    filters = pending;
    closeDialog();
    library();
  },
  removeFilter: (id) => {
    filters.splice(id, 1);
    library();
  },
  sort: sortPanel,
  chooseSort: (id) => {
    sort = id;
    remember();
    closeDialog();
    library();
  },
  search: () => {
    searching = true;
    toolbar();
    $("#query").focus();
  },
  cancelSearch: () => {
    searching = false;
    query = "";
    library();
  },
  clear: () => {
    if (!tab) filters = [];
    actions.cancelSearch();
  },
  up: (id) => move(id, id - 1),
  down: (id) => move(id, id + 1),
  save: () => {
    const name = nameValue();
    if (!name) return;
    cabinet.name = name;
    cabinet.intro = $("#intro").value.trim();
    cabinet.order = draft;
    commit("展柜已保存");
  },
  pin,
  crop: cropPanel,
  return: () => detail(current),
  mobile: () => {
    screenMode = "mobile";
    showCrop();
  },
  wide: () => {
    screenMode = "wide";
    showCrop();
  },
  reset: () => {
    crop.view[screenMode] = [0.5, 0.5, 1];
    fitCrop();
  },
  pick: () =>
    upload((photo) => {
      crop.banner = photo;
      crop.view = original();
      showCrop();
    }),
  cover: () => {
    crop.banner = undefined;
    crop.view = original();
    showCrop();
  },
  apply: () => {
    const pos = cabinet.order.indexOf(current);
    if (
      pos < 0 &&
      cabinet.order.length === 5 &&
      !confirm("替换展台最后一件「" + item(cabinet.order[4]).name + "」吗？")
    )
      return;
    Object.assign(item(current), crop);
    if (pos < 0) cabinet.order = [current, ...cabinet.order].slice(0, 5);
    commit("展台已更新", Math.max(pos, 0));
  },
  upload: () =>
    upload((photo) => {
      draft = photo;
      $("#newPhoto").src = photo;
    }),
  create: () => {
    const name = nameValue();
    if (!name) return;
    if (!draft) return toast("请先选择照片");
    const model = {
      name,
      meta: $("#meta").value.trim() || "个人收藏",
      id: cabinet.items.length,
      status: $("#status").value,
      tags: $("#tags")
        .value.trim()
        .split(/[\s,，]+/)
        .filter(Boolean),
      price: $("#price").value ? Math.max(0, $("#price").valueAsNumber) : null,
      photo: draft,
      virtual: false,
    };
    const updated = assignSlot(model);
    cabinet.items.unshift(model);
    if (entrySlot != null) {
      series = atlas.findIndex((a) => a.slots.includes(entrySlot));
      group = -1;
      showOnly = "all";
      tab = 2;
      query = "";
      searching = false;
    } else {
      tab = 0;
      filters = [];
      resetList();
    }
    const msg = updated
      ? updated.name + " · 已收集 " + albumStats(updated).count + "/" + updated.slots.length
      : "已加入实体收藏";
    commit(msg, index);
    if (tab === 2) jumpToShelf();
  },
  preview: () => {
    backTo = {
      scroll: window.scrollY,
      index,
      tab,
      group,
      query,
      sort,
      layout,
      filters,
      searching,
      series,
      showOnly,
    };
    filters = [];
    guest = true;
    if (showOnly === "wish") showOnly = "all";
    closeDialog();
    index = 0;
    if (tab !== 2) {
      tab = 0;
      resetList();
    } else {
      searching = false;
      query = "";
      preferences();
    }
    render();
    window.scrollTo(0, 0);
  },
  leave: () => {
    guest = false;
    ({ index, tab, group, query, sort, layout, filters, searching, series, showOnly } = backTo);
    render();
    window.scrollTo(0, backTo.scroll);
  },
  poster: () => poster().catch(() => toast("海报生成失败，请重试")),
  export: exportViewer,
};
document.addEventListener("click", (e) => {
  if (e.target === dialog && e.target.closest(".viewer") === null) {
    const r = dialog.getBoundingClientRect();
    if (e.clientY < r.top || e.clientX < r.left || e.clientX > r.right || e.clientY > r.bottom) closeDialog();
  }
  const btn = e.target.closest("button[data-act]");
  if (!btn || btn.disabled) return;
  if (btn.dataset.act === "view" && swipe) {
    swipe = false;
    return;
  }
  actions[btn.dataset.act](Number(btn.dataset.id));
});
document.addEventListener("pointerdown", (e) => {
  if (e.button !== 0 || !e.isPrimary) return;
  swipe = false;
  const el = e.target.closest(".surface,.crop,.grip");
  if (!el) return;
  held = { el, x: e.clientX, y: e.clientY };
  if (el.matches(".crop")) held.view = [...crop.view[screenMode]];
  if (el.matches(".grip")) {
    held.pos = +el.parentElement.dataset.pos;
    el.parentElement.classList.add("drag");
  }
  el.setPointerCapture(e.pointerId);
});
document.addEventListener("pointermove", (e) => {
  if (!held || !e.isPrimary) return;
  const { el, x, y, view } = held;
  if (view) {
    const img = el.querySelector("img");
    const delta = (v, m, d) => (m > 0 ? Math.max(0, Math.min(1, v - d / m)) : v);
    crop.view[screenMode] = [
      delta(view[0], img.width - el.clientWidth, e.clientX - x),
      delta(view[1], img.height - el.clientHeight, e.clientY - y),
      view[2],
    ];
    fitCrop();
  }
  if (held.pos !== undefined) {
    const target = document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-pos]");
    if (target && target !== el.parentElement) {
      const to = +target.dataset.pos;
      const clone = el.parentElement;
      target[to > held.pos ? "after" : "before"](clone);
      draft.splice(to, 0, draft.splice(held.pos, 1)[0]);
      held.pos = to;
      [...$("#order").children].forEach((row, i) => (row.dataset.pos = i));
    }
  }
});
document.addEventListener("pointerup", (e) => {
  if (!held || !e.isPrimary) return;
  if (held.el.matches(".surface") && Math.abs(e.clientX - held.x) > 45) {
    swipe = true;
    step(index + (e.clientX < held.x ? 1 : -1));
  }
  if (held.pos !== undefined) drawOrder();
  held = null;
});
document.addEventListener("pointercancel", () => {
  if (held?.pos !== undefined) drawOrder();
  held = null;
});
document.addEventListener("keydown", (e) => {
  if (e.target.matches(".crop") && e.key.startsWith("Arrow")) {
    e.preventDefault();
    const v = crop.view[screenMode],
      axis = ["ArrowLeft", "ArrowRight"].includes(e.key) ? 0 : 1;
    v[axis] = Math.min(1, Math.max(0, v[axis] + (["ArrowLeft", "ArrowUp"].includes(e.key) ? 0.04 : -0.04)));
    fitCrop();
    return;
  }
  if (e.target.matches("input,textarea,select") || (dialog.open && dialog.className !== "viewer")) return;
  if (e.key === "ArrowLeft") step(index - 1);
  if (e.key === "ArrowRight") step(index + 1);
});
dialog.addEventListener("cancel", (e) => {
  e.preventDefault();
  if (dialog.querySelector(".zoomShot")) return dialog.querySelector(".zoomShot").click();
  closeDialog();
});
window.addEventListener("resize", () => {
  fitHero();
  if ($(".crop")) fitCrop();
});
(async () => {
  if (!stamp)
    try {
      cabinet =
        (await store("readonly")) ||
        (await store("readonly", undefined, "cabinet23")) ||
        (await store("readonly", undefined, "museum22-polish")) ||
        (await store("readonly", undefined, "museum22")) ||
        (await store("readonly", undefined, "catalog-preview")) ||
        (await store("readonly", undefined, "albums-preview")) ||
        (await store("readonly", undefined, "preview")) ||
        cabinet;
    } catch {
      toast("仅本次预览有效");
    }
  initMuseum();
  loadAlbums();
  initCatalog();
  enrich();
  preferences();
  render();
})();
