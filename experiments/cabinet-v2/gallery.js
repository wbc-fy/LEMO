"use strict";
const $ = (selector) => document.querySelector(selector);
const dialog = $("dialog");
const icons = {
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
  tab = 0,
  dense = false,
  reverse = false;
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
const sets = [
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
async function store(mode, value) {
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
    const req = value ? table.put(value, "preview") : table.get("preview");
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
    '<div class="heroFoot"><div class="eyebrow">镇柜之作</div>' +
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
  $("footer").textContent = guest ? "LEMO　/　公开展柜" : "LEMO　/　展柜 2.0　·　离线副本";
  hero();
  library();
}
function library() {
  const nums = [
    cabinet.items.filter((m) => !m.virtual).length,
    cabinet.items.filter((m) => m.virtual).length,
    sets.length,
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
  $("#filters").innerHTML =
    (group >= 0
      ? button("sets", sets[group][0], "left")
      : button("sort", reverse ? "最早入柜" : "最新入柜", "sort")) +
    '<div class="grow"></div>' +
    button("search", query ? esc(query.slice(0, 8)) : "搜索", "search") +
    square("density", dense ? "grid" : "more", "切换布局");
  const list =
    tab === 2 && group < 0
      ? sets.map(([name, ids], id) => ({
          name,
          meta: ids.length + " 件藏品",
          id,
          photo: item(ids[0]).photo,
          set: true,
        }))
      : group >= 0
        ? sets[group][1].map(item)
        : cabinet.items.filter((m) => +m.virtual === tab);
  if (reverse && group < 0) list.reverse();
  $("#grid").className = dense ? "dense" : "";
  $("#grid").innerHTML =
    list
      .filter((m) => (m.name + " " + m.meta).toLowerCase().includes(query.toLowerCase()))
      .map((m) =>
        button(
          m.set ? "set" : "detail",
          '<div class="tile"><img alt="" src="' +
            m.photo +
            '">' +
            (!guest && !m.set && cabinet.order.includes(m.id)
              ? '<span class="mark" aria-label="已上展台">' + icon("star") + "</span>"
              : "") +
            '</div><b class="cut">' +
            esc(m.name) +
            '</b><small class="cut">' +
            esc(m.meta) +
            "</small>",
          "",
          'class="card" data-id="' + m.id + '"',
        ),
      )
      .join("") || '<p class="empty">没有匹配的收藏　' + button("clear", "清除搜索") + "</p>";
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
      "</p>" +
      (tools
        ? button(
            "crop",
            '<span class="grow">展台照片与构图</span><img alt="" src="' + stagePhoto(m) + '">' + icon("right"),
            "crop",
            'class="line"',
          ) + '<p class="muted">单独设置展台照片，不改变收藏列表封面。</p>'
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
      '<div class="row"><b class="grow">镇柜之作</b><span class="muted">拖动排序 · 最多 5 件</span></div><div id="order"></div>' +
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
  draft = null;
  panel(
    "新藏品",
    '<label>名称<input id="name" maxlength="30" placeholder="藏品名称"></label><label>品牌与比例<input id="meta" maxlength="30" placeholder="如 万代 · 1/100"></label>' +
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
      " 件镇柜之作 · " +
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
      '<p class="muted">离线副本不会生成线上链接。只读文件包含全部列表照片和上台作品的展示图，接收者用浏览器打开即可欣赏。</p>',
  );
}
function download(blob, ext) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = cabinet.name.replace(/[^a-zA-Z0-9一-龥]/g, "_") + "." + ext;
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
  for (const m of copy.items)
    if (!active().includes(m.id)) {
      delete m.banner;
      delete m.view;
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
  query = "";
  group = -1;
  reverse = false;
  library();
}
const actions = {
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
    query = "";
    library();
  },
  sets: resetList,
  density: () => {
    dense = !dense;
    library();
  },
  sort: () => {
    reverse = !reverse;
    library();
  },
  search: () => {
    panel(
      "搜索收藏",
      '<input type="search" aria-label="关键词" id="query" placeholder="名称、品牌或比例" value="' +
        esc(query) +
        '"><div class="foot">' +
        button("clear", "清除") +
        button("find", "搜索", "search") +
        "</div>",
    );
    $("#query").focus();
    $("#query").onkeydown = (e) => {
      if (e.key === "Enter") actions.find();
    };
  },
  find: () => {
    query = $("#query").value.trim();
    closeDialog();
    library();
  },
  clear: () => {
    query = "";
    closeDialog();
    library();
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
    cabinet.items.unshift({
      name,
      meta: $("#meta").value.trim() || "个人收藏",
      id: cabinet.items.length,
      photo: draft,
      virtual: false,
    });
    tab = 0;
    resetList();
    commit("已加入实体收藏");
  },
  preview: () => {
    backTo = { index, tab, group, query, reverse };
    guest = true;
    closeDialog();
    tab = index = 0;
    resetList();
    render();
    window.scrollTo(0, 0);
  },
  leave: () => {
    guest = false;
    ({ index, tab, group, query, reverse } = backTo);
    render();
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
  if (dialog.open && dialog.className !== "viewer") return;
  if (e.key === "ArrowLeft") step(index - 1);
  if (e.key === "ArrowRight") step(index + 1);
});
dialog.addEventListener("cancel", (e) => {
  e.preventDefault();
  closeDialog();
});
window.addEventListener("resize", () => {
  fitHero();
  if ($(".crop")) fitCrop();
});
(async () => {
  if (!stamp)
    try {
      cabinet = (await store("readonly")) || cabinet;
    } catch {
      toast("仅本次预览有效");
    }
  render();
})();
