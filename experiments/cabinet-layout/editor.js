"use strict";
const $ = (id) => document.getElementById(id);
const W = 390,
  key = "lemo.cabinet.layout.v1";
const art = $("art"),
  paper = $("paper"),
  scroller = $("scroll");
const esc = (v) =>
  String(v)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const clamp = (v, a, b) => Math.max(a, Math.min(v, b));
const groups = ["展柜与主图", "作品信息", "分区导航", "藏品卡片 · 同步排版", "自定义文字"];
const icons = {
  globe: "M12 2a10 10 0 1 0 .01 0M2 12h20M12 2c-6 5-6 15 0 20 6-5 6-15 0-20",
  share: "M12 15V3m-5 5 5-5 5 5M4 13v8h16v-8",
  plus: "M12 4v16M4 12h16",
  prev: "m15 6-6 6 6 6",
  next: "m9 6 6 6-6 6",
  gallery: "M3 4H21V20H3ZM3 17l5-5 4 4 5-7 4 5M9 9a1 1 0 1 1-2 0 1 1 0 1 1 2 0",
  cabinet: "M3 4H21V20H3ZM3 12h18M10 8h4m-4 8h4",
  arrange: "M2 7h5m4 0h11M2 17h11m4 0h5M9 5a2 2 0 1 0 .01 0M15 15a2 2 0 1 0 .01 0",
};
const data = [
  [1, "和风武士姬 预订版", "樱工房 · 1/7", "预定中", "2026.10", "#dc9523"],
  [2, "民用跑车 珠光白", "车迷坊 · 1/64", "堆积中", "2026.10", "#8494ab"],
  [3, "苍蓝猎手 可动机甲", "星河重工", "堆积中  ×2", "2026.09", "#8494ab"],
  [4, "星空侦察机甲 LM-01", "星河重工", "已完成", "2026.08", "#19a780"],
  [0, "赤红彗星 高速型", "星河重工", "已完成", "2026.05", "#19a780"],
  [-1, "沙漠巡逻坦克 Type-7", "军模厂", "堆积中", "2026.04", "#8494ab"],
];
const dark = "#1d2027",
  gray = "#656972",
  white = "#ffffff",
  red = "#ff2442";
function initial() {
  const items = [];
  function add(group, id, name, x, y, w, h, text = "", font = 13, color = white, icon = "") {
    items.push({ group, id, name, x, y, w, h, text, font, color, icon, scale: 100, hidden: false });
  }
  add(0, "logo", "品牌", 16, 9, 112, 38, "LEMO", 21, red);
  add(0, "avatar", "头像", 16, 74, 38, 38);
  add(0, "owner", "展柜名", 62, 72, 130, 21, "朱雀流的展柜", 14);
  add(0, "fans", "粉丝与账号", 62, 95, 122, 18, "0 粉丝　 @suzaku", 11);
  add(0, "globe", "公开版", 243, 73, 40, 40, "", 18, white, "globe");
  add(0, "share", "分享", 283, 73, 40, 40, "", 19, white, "share");
  add(0, "manage", "管理", 323, 73, 51, 40, "管理");
  add(1, "label", "展品标识", 16, 324, 104, 30, "镇柜之作", 13);
  add(1, "fit", "取景", 205, 320, 42, 38, "全图", 12);
  add(1, "prev", "上一件", 248, 320, 36, 38, "", 17, white, "prev");
  add(1, "counter", "页码", 285, 320, 53, 38, "01  /  05", 12);
  add(1, "next", "下一件", 338, 320, 36, 38, "", 17, white, "next");
  add(1, "title", "作品标题", 16, 357, 286, 44, "赤红彗星 高速型", 30);
  add(1, "desc", "厂商与状态", 16, 404, 160, 22, "星河重工　 /　 已完成", 13);
  add(1, "add", "入柜", 16, 442, 85, 44, "入柜", 14, white, "plus");
  add(1, "detail", "查看藏品", 109, 442, 104, 44, "查看藏品", 13, white, "cabinet");
  add(1, "studio", "海报工坊", 214, 442, 108, 44, "海报工坊", 13, white, "gallery");
  add(2, "physical", "实体收藏", 16, 510, 93, 52, "实体收藏  12", 13, dark);
  add(2, "virtual", "虚拟收藏", 117, 510, 90, 52, "虚拟收藏  2", 13, gray);
  add(2, "sets", "收藏集", 215, 510, 86, 52, "收藏集  2", 13, gray);
  add(2, "arrange", "布展", 309, 510, 65, 52, "布展", 13, dark, "arrange");
  add(3, "photo", "藏品图片", 0, 0, 173, 173);
  add(3, "name", "藏品名称", 0, 180, 173, 21, "", 14, dark);
  add(3, "brand", "品牌与比例", 0, 204, 160, 18, "", 12, gray);
  add(3, "status", "状态与数量", 0, 226, 96, 18, "", 12, gray);
  add(3, "date", "入柜日期", 111, 226, 62, 18, "", 11, gray);
  return { items, focus: 70, height: 454, gap: 23, radius: 12 };
}
let state = initial(),
  selected = "",
  copy = 0,
  zoom = 1,
  drag = null,
  historyStack = [],
  future = [],
  timer;
const item = () => state.items.find((t) => t.id === selected);
const snapshot = () => JSON.stringify(state);
try {
  const stored = localStorage.getItem(key);
  if (stored) state = { ...initial(), ...JSON.parse(stored) };
} catch {}
function message(t) {
  $("toast").hidden = false;
  $("toast").textContent = t;
  clearTimeout(timer);
  timer = setTimeout(() => ($("toast").hidden = true), 2300);
}
function save() {
  try {
    localStorage.setItem(key, snapshot());
    $("saved").textContent = "已保存到本机";
  } catch {
    $("saved").textContent = "保存失败";
    message("无法自动保存，请先导出图片");
  }
}
function commit(old) {
  if (old === snapshot()) return;
  historyStack.push(old);
  if (historyStack.length > 80) historyStack.shift();
  future = [];
  save();
  render();
}
function change(fn) {
  const old = snapshot();
  fn();
  commit(old);
}
function restore(from, to) {
  if (!from.length) return;
  to.push(snapshot());
  state = JSON.parse(from.pop());
  save();
  render();
}
function geometry(t, n = 0) {
  const card = t.group === 3;
  const dx = card ? 16 + (n % 2) * 185 : 0;
  const dy = card ? 576 + Math.floor(n / 2) * (244 + state.gap) : 0;
  const shift = t.group === 1 || t.group === 2 || card ? state.height - 454 : 0;
  return { x: t.x + dx, y: t.y + dy + shift, w: (t.w * t.scale) / 100, h: (t.h * t.scale) / 100 };
}
function height() {
  let bottom = state.height + 130;
  for (const t of state.items)
    if (!t.hidden) {
      const r = geometry(t, t.group === 3 ? 5 : 0);
      bottom = Math.max(bottom, r.y + r.h);
    }
  return Math.ceil(bottom) + 24;
}
function txt(x, y, text, size, color, weight = 500, anchor = "start") {
  return (
    '<text x="' +
    x +
    '" y="' +
    y +
    '" fill="' +
    color +
    '" font-weight="' +
    weight +
    '" font-size="' +
    size +
    '" text-anchor="' +
    anchor +
    '" dominant-baseline="central">' +
    esc(text) +
    "</text>"
  );
}
function rect(x, y, w, h, fill, r = 0) {
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`;
}
function icon(id, x, y, size, color) {
  return `<g transform="translate(${x} ${y}) scale(${size / 24})"><path fill="none" stroke="${color}" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round" d="${icons[id]}"/></g>`;
}
function photo(i, x, y, w, h, fit = "xMidYMid slice") {
  return `<image href="${pictures[i]}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="${fit}"/>`;
}
function comet(w, h, focus) {
  const scaled = (h * 1800) / 767;
  return photo(0, ((w - scaled) * focus) / 100, 0, scaled, h);
}
function paint(t, n) {
  const { id, w, h, color, font, text } = t,
    mid = h / 2;
  const label = (value = text, x = 0, y = mid, bold = 500, align = "start") =>
    txt(x, y, value, font, color, bold, align);
  const card = data[n];
  switch (id) {
    case "avatar":
      return '<circle cx="19" cy="19" r="19" fill="#dce7fc"/><path d="M10 16q5 4 10-2l7-4m-14 9q4 8 13 2m-7 2-3 5m5-5 3 4" stroke="#2365d7" stroke-width="2" stroke-linecap="round" fill="none"/>';
    case "logo":
      return label(text, 0, mid, 800) + txt(72, mid, "乐模", 12, gray);
    case "label":
      return rect(0, mid - 1, 21, 2, red) + label(text, 30, mid, 650);
    case "owner":
    case "title":
      return label(text, 0, mid, 700);
    case "add":
    case "studio":
    case "detail":
    case "arrange": {
      const start = Math.max(3, (w - text.length * font - 22) / 2);
      return (
        (id === "add" ? rect(0, 0, w, h, red, 10) : "") +
        icon(t.icon, start, mid - 8, 16, color) +
        label(text, start + 22, mid, 600)
      );
    }
    case "physical":
      return rect(12, h - 2, w - 24, 2, red, 1) + label(text, w / 2, mid, 700, "middle");
    case "virtual":
    case "sets":
    case "counter":
    case "fit":
    case "manage":
      return label(text, w / 2, mid, 500, "middle");
    case "photo": {
      const i = card[0];
      let content = rect(0, 0, w, h, "url(#light)");
      if (i === 0) content += comet(w, h, 80);
      else if (i > 0)
        content += i === 4 ? photo(i, 10, 10, w - 20, h - 20, "xMidYMid meet") : photo(i, 0, 0, w, h);
      else
        content +=
          icon("gallery", 67, 43, 39, "#8291a9") + txt(86, 117, "＋ 补充照片", 12, gray, 500, "middle");
      return '<g clip-path="url(#crop)">' + content + "</g>";
    }
    case "name":
      return label(card[1], 0, mid, 650);
    case "brand":
      return label(card[2]);
    case "status":
      return rect(0, mid - 3, 6, 6, card[5], 3) + label(card[3], 11);
    case "date":
      return label(card[4], w, mid, 400, "end");
    default:
      return t.icon ? icon(t.icon, (w - font) / 2, (h - font) / 2, font, color) : label();
  }
}
function position(t, n) {
  const r = geometry(t, n);
  return `translate(${r.x} ${r.y}) scale(${t.scale / 100})`;
}
function draw() {
  const H = height();
  art.setAttribute("viewBox", "0 0 390 " + H);
  let html = `<defs>
 <linearGradient id="shade" x2="0" y2="1"><stop stop-color="#050408" stop-opacity=".82"/><stop offset=".29" stop-color="#050408" stop-opacity="0"/><stop offset=".42" stop-color="#050408" stop-opacity="0"/><stop offset=".72" stop-color="#050408" stop-opacity=".6"/><stop offset="1" stop-color="#050408" stop-opacity=".96"/></linearGradient>
 <radialGradient id="light"><stop stop-color="#fff"/><stop offset="1" stop-color="#e8ecf1"/></radialGradient>
 <clipPath id="crop">${rect(0, 0, 173, 173, white, state.radius)}</clipPath>
 </defs>`;
  const start = 56 + state.height;
  html +=
    rect(0, 0, W, H, "#fafafa") +
    rect(0, 0, W, 56, white) +
    '<g transform="translate(0 56)">' +
    comet(W, state.height, state.focus) +
    "</g>" +
    rect(0, 56, W, state.height, "url(#shade)") +
    rect(16, start + 51, 358, 1, "#e6e6e6");
  // 图片始终在文字后面，移动标题到封面上也不会被遮挡。
  const ordered = [...state.items].sort((a, b) => Number(b.id === "photo") - Number(a.id === "photo"));
  for (const t of ordered) {
    if (t.hidden) continue;
    for (let n = 0; n < (t.group === 3 ? data.length : 1); n++)
      html += `<g data-id="${t.id}" data-copy="${n}" transform="${position(t, n)}">${rect(0, 0, t.w, t.h, "transparent")}${paint(t, n)}</g>`;
  }
  art.innerHTML = html;
  fit();
}
function fit() {
  const available =
    (scroller.clientWidth - (document.body.classList.contains("view") && innerWidth <= 700 ? 0 : 36)) / W;
  const choice = Number($("zoom").value);
  zoom =
    choice === -1
      ? Math.min(available, Math.max(0.12, (scroller.clientHeight - 52) / height()))
      : choice || Math.min(1.25, available);
  paper.style.width = W * zoom + "px";
  paper.style.height = height() * zoom + "px";
  outline();
}
function outline() {
  const t = item();
  $("box").hidden = !t || t.hidden;
  if ($("box").hidden) return;
  const r = geometry(t, copy);
  Object.assign($("box").style, {
    left: r.x * zoom + "px",
    top: r.y * zoom + "px",
    width: r.w * zoom + "px",
    height: r.h * zoom + "px",
  });
  $("tag").textContent = t.name + " · " + t.scale + "%";
}
function layerList() {
  document.querySelector("nav").innerHTML = groups
    .map((name, i) => {
      const items = state.items.filter((t) => t.group === i);
      return !items.length
        ? ""
        : "<h3>" +
            name +
            "</h3>" +
            items
              .map(
                (t) =>
                  `<div class="row ${selected === t.id ? "active" : ""} ${t.hidden ? "off" : ""}"><button data-select="${t.id}">${esc(t.name)}</button><button aria-label="${t.hidden ? "显示" : "隐藏"}${esc(t.name)}" data-toggle="${t.id}"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/>${t.hidden ? '<path d="M2 2L22 22"/>' : ""}</svg></button></div>`,
              )
              .join("");
    })
    .join("");
}
function inspect() {
  const t = item();
  $("selection").textContent = t ? t.name : "排版设置";
  $("hide").hidden = !t;
  $("hide").textContent = t?.hidden ? "显示" : "隐藏";
  $("controls").hidden = !t;
  $("help").textContent =
    t?.group === 3
      ? "位置相对每张卡片的左上角，六张卡片同步调整。"
      : "点选并拖动元素，拖右下角缩放。方向键微调，按住 Shift 每次移动 10 像素。";
  if (!t) return;
  function field(label, k, type = "number") {
    return `<label class="${type === "text" ? "wide" : ""}">${label}<input data-prop="${k}" type="${type}" value="${esc(t[k])}" ${type === "text" ? 'maxlength="28"' : ""}></label>`;
  }
  $("controls").innerHTML =
    field("横向 X", "x") +
    field("纵向 Y", "y") +
    field("缩放 %", "scale") +
    (t.id !== "photo" && t.id !== "avatar" ? field("颜色", "color", "color") : "") +
    (t.text ? field("文字", "text", "text") : "") +
    '<div class="row wide"><button data-align="0">靠左</button><button data-align=".5">居中</button><button data-align="1">靠右</button></div><button class="wide" id="revert">' +
    (t.group === 4 ? "删除文字" : "还原此元素") +
    "</button>";
}
function render() {
  if (!item()) selected = "";
  draw();
  layerList();
  inspect();
  $("focus").value = state.focus;
  $("focusValue").value = state.focus + "%";
  $("height").value = state.height;
  $("size").value = state.height + " px";
  $("gap").value = state.gap;
  $("spacing").value = state.gap + " px";
  $("radius").value = state.radius;
  $("radiusValue").value = state.radius + " px";
  $("undo").disabled = !historyStack.length;
  $("redo").disabled = !future.length;
}
function panel(name = "") {
  document.body.dataset.panel = document.body.dataset.panel === name ? "" : name;
  for (const [id, n] of [
    ["elements", "layers"],
    ["props", "props"],
    ["page", "page"],
  ])
    $(id).setAttribute("aria-pressed", String(document.body.dataset.panel === n));
}
function select(id, n = 0) {
  selected = id;
  copy = n;
  outline();
  layerList();
  inspect();
}
function pan(v) {
  document.body.classList.toggle("pan", v);
  $("hand").setAttribute("aria-pressed", String(v));
  $("hand").textContent = v ? "继续编辑" : "滚动画布";
}
function limit(t) {
  const r = geometry(t, copy);
  const left = t.x - r.x,
    top = t.y - r.y;
  t.x = Math.round(clamp(t.x, left, left + Math.max(0, W - r.w)));
  t.y = Math.round(clamp(t.y, top, top + state.height + 1150 - r.h));
}
function resize(t, value) {
  t.scale = clamp(Math.round(value), 35, Math.min(260, Math.floor((W / t.w) * 100)));
  limit(t);
}
function toggle(t) {
  change(() => {
    t.hidden = !t.hidden;
  });
}
function addText() {
  panel();
  pan(false);
  const y = Math.round((scroller.scrollTop + scroller.clientHeight * 0.34) / zoom);
  const id = "custom" + Date.now();
  change(() => {
    state.items.push({
      id,
      group: 4,
      name: "新文字",
      text: "新文字",
      x: 40,
      y,
      w: 100,
      h: 30,
      scale: 100,
      font: 16,
      color: y > state.height + 56 ? dark : white,
    });
    selected = id;
    copy = 0;
  });
  if (innerWidth <= 700) panel("props");
  const input = $("controls").querySelector('[data-prop="text"]');
  input.focus();
  input.select();
}
document.querySelector("nav").onclick = (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  const id = b.dataset.select || b.dataset.toggle;
  if (b.dataset.toggle) {
    toggle(state.items.find((t) => t.id === id));
    return;
  }
  pan(false);
  select(id);
  panel();
  const r = geometry(item());
  scroller.scrollTo({
    top: (r.y + r.h / 2) * zoom - scroller.clientHeight / 2,
    left: (r.x + r.w / 2) * zoom - scroller.clientWidth / 2,
  });
};
$("controls").onchange = (e) => {
  const k = e.target.dataset.prop,
    t = item();
  if (!k || !t) return;
  change(() => {
    if (k === "text") {
      const value = e.target.value.trim();
      if (!value) return;
      t.text = value;
      if (t.group === 4) t.name = value;
      t.w = Math.min(W, Math.max(t.w, value.length * t.font + (t.icon ? 32 : 0)));
    } else if (k === "color") t.color = e.target.value;
    else if (k === "scale") resize(t, Number(e.target.value));
    else t[k] = Math.round(Number(e.target.value));
    limit(t);
  });
  inspect();
};
$("controls").onclick = (e) => {
  const t = item();
  if (!t) return;
  if (e.target.id === "revert")
    change(() => {
      if (t.group === 4) state.items.splice(state.items.indexOf(t), 1);
      else
        Object.assign(
          t,
          initial().items.find((x) => x.id === t.id),
        );
    });
  if (e.target.dataset.align !== undefined)
    change(() => {
      const card = t.group === 3;
      t.x = Math.round(
        (card ? 0 : 16) + Number(e.target.dataset.align) * ((card ? 173 : 358) - (t.w * t.scale) / 100),
      );
    });
};
for (const [id, out] of [
  ["height", "size"],
  ["focus", "focusValue"],
  ["gap", "spacing"],
  ["radius", "radiusValue"],
]) {
  let old;
  $(id).oninput = (e) => {
    old ??= snapshot();
    state[id] = Number(e.target.value);
    $(out).value = state[id] + (id === "focus" ? "%" : " px");
    draw();
  };
  $(id).onchange = () => {
    if (old) commit(old);
    old = null;
  };
}
$("hand").onclick = () => pan(!document.body.classList.contains("pan"));
$("zoom").onchange = () => {
  fit();
  if ($("zoom").value === "-1") scroller.scrollTo(0, 0);
};
$("hide").onclick = () => toggle(item());
$("add").onclick = $("newText").onclick = addText;
$("list").onclick = $("elements").onclick = () => panel("layers");
$("props").onclick = () => {
  if (!item()) message("先点画布上的元素");
  else panel("props");
};
$("page").onclick = () => panel("page");
$("undo").onclick = () => restore(historyStack, future);
$("redo").onclick = () => restore(future, historyStack);
$("reset").onclick = () => {
  if (confirm("恢复初始布局？可以撤销。"))
    change(() => {
      state = initial();
      selected = "";
    });
};
$("preview").onclick = () => {
  panel();
  pan(false);
  const on = document.body.classList.toggle("view");
  $("preview").textContent = on ? "返回编辑" : "预览";
  fit();
};
// 指针捕获留在稳定的容器上。拖动期间仅更新变换，释放时再合并为一次撤销记录。
function start(e) {
  if (e.button !== 0 || drag || document.body.classList.contains("view")) return;
  if (document.body.dataset.panel) {
    panel();
    return;
  }
  const node = e.target.closest("[data-id]");
  const scaling = e.target === $("handle");
  if (!scaling && !node) {
    select("");
    if (e.pointerType === "touch" && !document.body.classList.contains("pan")) {
      drag = {
        pointer: e.pointerId,
        scroll: true,
        y: e.clientY,
        x: e.clientX,
        top: scroller.scrollTop,
        left: scroller.scrollLeft,
      };
      paper.setPointerCapture(e.pointerId);
    }
    return;
  }
  if (node) select(node.dataset.id, Number(node.dataset.copy));
  const t = item();
  if (!t) return;
  e.preventDefault();
  drag = { pointer: e.pointerId, x: e.clientX, y: e.clientY, before: snapshot(), base: { ...t }, scaling };
  paper.setPointerCapture(e.pointerId);
}
paper.onpointerdown = start;
paper.onpointermove = (e) => {
  if (!drag || drag.pointer !== e.pointerId) return;
  if (drag.scroll) {
    scroller.scrollTop = drag.top + drag.y - e.clientY;
    scroller.scrollLeft = drag.left + drag.x - e.clientX;
    return;
  }
  const t = item(),
    base = drag.base,
    dx = (e.clientX - drag.x) / zoom,
    dy = (e.clientY - drag.y) / zoom;
  if (drag.scaling) {
    const distance = (dx * t.w + dy * t.h) / (t.w * t.w + t.h * t.h);
    resize(t, base.scale + 100 * distance);
  } else {
    t.x = base.x + dx;
    t.y = base.y + dy;
    const r = geometry(t, copy),
      center = W / 2 - r.x - r.w / 2;
    const snap = Math.abs(center) < 4 && !e.altKey && t.group !== 3;
    if (snap) t.x += center;
    $("guide").hidden = !snap;
    limit(t);
  }
  art
    .querySelectorAll('[data-id="' + t.id + '"]')
    .forEach((el) => el.setAttribute("transform", position(t, Number(el.dataset.copy))));
  outline();
};
function finish(e) {
  if (!drag || drag.pointer !== e.pointerId) return;
  if (drag.scroll) {
    drag = null;
    return;
  }
  const old = drag.before;
  drag = null;
  $("guide").hidden = true;
  if (e.type === "pointercancel") {
    state = JSON.parse(old);
    render();
  } else commit(old);
}
paper.onpointerup = paper.onpointercancel = paper.onlostpointercapture = finish;
document.addEventListener("keydown", (e) => {
  if (drag) return;
  if (e.target.matches("input,select")) {
    if (e.key === "Enter") e.target.blur();
    return;
  }
  if (e.key === "Escape") {
    if (document.body.classList.contains("view")) $("preview").click();
    else {
      panel();
      select("");
    }
    return;
  }
  if (document.body.classList.contains("view")) return;
  if (e.ctrlKey || e.metaKey) {
    const k = e.key.toLowerCase();
    if (k === "z" || k === "y") {
      e.preventDefault();
      $(k === "y" || e.shiftKey ? "redo" : "undo").click();
    }
    return;
  }
  const t = item();
  if (!t) return;
  if (e.key === "Delete") {
    if (!t.hidden) toggle(t);
    return;
  }
  const d = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key];
  if (!d) return;
  e.preventDefault();
  change(() => {
    const step = e.shiftKey ? 10 : 1;
    t.x += d[0] * step;
    t.y += d[1] * step;
    limit(t);
  });
});
$("export").onclick = async () => {
  const button = $("export");
  button.disabled = true;
  // 仅导出 SVG 画稿，外层辅助线、选框和工具栏不会写入图片。
  const clone = art.cloneNode(true),
    H = height();
  clone.setAttribute("width", W * 3);
  clone.setAttribute("height", H * 3);
  const url = URL.createObjectURL(
    new Blob([new XMLSerializer().serializeToString(clone)], { type: "image/svg+xml;charset=utf-8" }),
  );
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = W * 3;
    canvas.height = H * 3;
    canvas.getContext("2d").drawImage(img, 0, 0);
    const png = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!png) throw Error();
    const a = document.createElement("a");
    a.download = "展柜排版-" + Date.now() + ".png";
    a.href = URL.createObjectURL(png);
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    message("已生成长图，可直接发给我");
  } catch {
    message("导出失败，请切到预览后截图");
  } finally {
    URL.revokeObjectURL(url);
    button.disabled = false;
  }
};
art.setAttribute("font-family", "Microsoft YaHei, PingFang SC, sans-serif");
if (location.protocol === "file:") $("offline").hidden = true;
new ResizeObserver(fit).observe(scroller);
render();
$("export").disabled = false;
