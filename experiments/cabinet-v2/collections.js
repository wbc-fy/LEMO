"use strict";
// 离线图鉴仅用于演示进度，不代表厂商发行清单。固定编号与演示藏品编号分开。
const atlas = [
  { name: "机甲前线", description: "从初号机体到轨道装备", slots: [0, 3, 4, 5, 20, 21] },
  { name: "月面探索", description: "收集月球科考小队", slots: [7, 22, 23, 24] },
];
const extras = {
  20: ["轨道滑翔机", "机甲工坊 · 1/100", "../../public/note-covers/glider.webp"],
  21: ["星环侦察器", "机甲工坊 · 1/100", "../../public/note-covers/orbiter.webp"],
  22: ["月球漫步者", "太空计划 · 1/35", "../../public/note-covers/moon.webp"],
  23: ["侦察机器人", "太空计划 · 1/35", "../../public/note-covers/scout.webp"],
  24: ["绿洲工程师", "太空计划 · 1/35", "../../public/note-covers/sprout.webp"],
};
let series = -1,
  showOnly = "all",
  editing,
  selection,
  linkTarget,
  entrySlot;
function loadAlbums() {
  cabinet.albums ??= structuredClone(sets);
  sets = cabinet.albums;
  // 旧版的自录藏品没有关联编号，按演示图鉴的完整款名识别。
  for (const m of cabinet.items) {
    if (!m.virtual && m.id >= seed.items.length && m.catalog == null) m.catalog = matchSlot(m.name);
  }
  cabinet.wishes ??= [];
  cabinet.wishes = cabinet.wishes.filter((id) => !owned(id));
  icons.heart = "M12 21 3.8 13C-4 4 8-1 12 7c4-8 16-3 8.2 6Z";
  icons.books = "M4 3h4v18H4zM11 3v18M15 4l4-1 3 17-4 1Z";
}
function record(id) {
  if (typeof id === "string") {
    const k = byKit.get(id);
    return { name: k.name, meta: kitMeta(k), photo: picture(k), tags: [k.no, k.jan, k.alias, ...k.lines] };
  }
  if (!extras[id]) return seed.items[id];
  const [name, meta, photo] = extras[id];
  return { name, meta, photo };
}
function owned(slot) {
  if (typeof slot === "string") return cabinet.items.find((m) => !m.virtual && m.kitId === slot);
  return cabinet.items.find((m) => !m.virtual && (m.catalog === slot || (m.id === slot && slot < 12)));
}
function albumStats(a) {
  const scope = targetSlots(a);
  const count = scope.filter((slot) => owned(slot)).length;
  const total = scope.length;
  return { count, total, pct: Math.round((count / total) * 100) };
}
function progress(a) {
  const { count, total, pct } = albumStats(a);
  return (
    '<div class="progressText"><span>' +
    (hasGoal(a) ? "目标内" : "已拥有") +
    " <strong>" +
    count +
    "</strong> / " +
    total +
    "</span><b>" +
    pct +
    '%</b></div><div class="meter"><div style="width:' +
    pct +
    '%"></div></div>'
  );
}
function jumpToShelf() {
  requestAnimationFrame(() => $("nav").scrollIntoView({ block: "start" }));
}
function sectionTitle(title, action = "") {
  return '<div class="albumSection"><h3>' + title + "</h3>" + action + "</div>";
}
function albumButtons() {
  return guest
    ? ""
    : button(
        "wishes",
        "心愿单" +
          (cabinet.wishes.length + Object.keys(cabinet.plans).length
            ? " " + (cabinet.wishes.length + Object.keys(cabinet.plans).length)
            : ""),
        "heart",
      );
}
function collectionTools() {
  const detail = group >= 0 || series >= 0;
  if (!searching) {
    const ops = detail
      ? button("sets", "全部收藏集", "left") +
        '<span class="grow"></span>' +
        (group >= 0 && !guest ? square("editAlbum", "edit", "编辑收藏集") : "") +
        square("albumShare", "share", "分享收藏集")
      : (!guest ? button("newAlbum", "新建", "add") : "") +
        button("sort", sortLabel(sort) + icon("down"), "", 'aria-haspopup="dialog"') +
        '<span class="grow"></span>';
    $("#filters").innerHTML =
      ops +
      square("search", "search", "搜索收藏集") +
      square(
        "density",
        ["grid", "compact", "single"][layout],
        "当前" + layouts[layout] + "，切换到" + layouts[(layout + 1) % 3],
      );
  } else $("#query").placeholder = detail ? "搜索集内藏品" : "搜索收藏集或藏品";
}
function albumCard(a, id) {
  const [name, ids, desc] = a;
  const photos = ids
    .slice(0, 3)
    .map((i) => '<img src="' + item(i).photo + '" alt="">')
    .join("");
  return button(
    "set",
    '<div class="mosaic pieces' +
      Math.min(3, ids.length) +
      '">' +
      photos +
      '</div><div class="albumLabel"><b class="cut">' +
      esc(name) +
      "</b><small>" +
      ids.length +
      " 件</small></div>" +
      (desc ? '<small class="cut">' + esc(desc) + "</small>" : ""),
    "",
    'data-id="' + id + '" class="albumCard"',
  );
}
function drawAlbums() {
  const term = query.trim().toLowerCase();
  const match = (s) => s.toLowerCase().includes(term);
  const cards = sets
    .map((a, id) => ({ a, id }))
    .filter(({ a }) => match([a[0], a[2], ...a[1].map((id) => item(id).name)].join(" ")));
  if (sort === 1) cards.reverse();
  if (sort === 4) cards.sort((a, b) => a.a[0].localeCompare(b.a[0], "zh-CN", { numeric: true }));
  const list = atlas
    .slice(0, 2)
    .map((a, i) =>
      match([a.name, ...a.slots.map((id) => record(id).name)].join(" "))
        ? button(
            "series",
            '<div class="seriesPhoto"><img src="' +
              record(i ? 22 : 0).photo +
              '" alt=""><span>' +
              a.name +
              "</span></div>" +
              progress(a),
            "",
            'class="albumCard" data-id="' + i + '"',
          )
        : "",
    )
    .join("");
  $("#grid").innerHTML =
    '<div class="albums">' +
    sectionTitle("系列图鉴", albumButtons()) +
    (kits.length ? guideShelf(term) : "") +
    sectionTitle(guest ? "主题收藏集" : "我的收藏集") +
    (cards.length
      ? '<div class="albumList">' + cards.map(({ a, id }) => albumCard(a, id)).join("") + "</div>"
      : '<p class="muted">' +
        (term ? "没有匹配的收藏集" : guest ? "暂无收藏集" : "点上方「新建」，把喜欢的藏品放在一起。") +
        "</p>") +
    (list ? sectionTitle("演示图鉴") + '<div class="atlasList">' + list + "</div>" : "") +
    "</div>";
}
function drawSeries() {
  const a = atlas[series];
  const { count, total } = albumStats(a);
  const switcher = [
    ["all", "全部", total],
    ["got", "已拥有", count],
    ["lack", a.key ? "缺少" : "未拥有", total - count],
    ...(a.key && !guest ? [["wish", "心愿", targetSlots(a).filter((id) => cabinet.plans[id]).length]] : []),
  ]
    .map(([v, n, num], i) =>
      button("showSlots", n + " " + num, "", 'data-id="' + i + '" aria-pressed="' + (showOnly === v) + '"'),
    )
    .join("");
  let html =
    '<div class="collectionHeading">' +
    (a.key && !guest
      ? button("editGoal", hasGoal(a) ? "调整目标" : "收藏目标", "sliders", 'class="editGoal"')
      : "") +
    "<h2>" +
    esc(a.name) +
    "</h2><p>" +
    esc(hasGoal(a) ? a.brand + " · 自选 " + total + " / 全系列 " + a.slots.length + " 款" : a.description) +
    "</p>" +
    progress(a) +
    '<div class="row switch">' +
    switcher +
    "</div>" +
    seriesTools(a, count, total) +
    "</div>";
  let shown = 0;
  orderedSlots(a).forEach((slot, i) => {
    if (showOnly === "wish" && !cabinet.plans[slot]) return;
    const m = owned(slot),
      ref = record(slot);
    if ((showOnly === "got" && !m) || (showOnly === "lack" && m) || !matches(ref, [])) return;
    shown++;
    const real = typeof slot === "string";
    const wished = !guest && (real ? cabinet.plans[slot] : cabinet.wishes.includes(slot));
    const status = m ? "已拥有" : wished ? "已加入心愿单" : "未拥有";
    html += button(
      real ? "kitPage" : m ? "detail" : "missing",
      '<div class="tile"><img loading="lazy" src="' +
        (m || ref).photo +
        '" alt=""></div><b class="cut">' +
        esc(ref.name) +
        "</b><small>" +
        (real && releaseSort ? byKit.get(slot).date || "日期待补" : pad(i + 1)) +
        " · " +
        status +
        "</small>",
      "",
      'data-id="' +
        (real ? byKit.get(slot).n : m ? m.id : slot) +
        '" class="card ' +
        (real ? "refModel " : "") +
        (!m ? "unowned" : "") +
        '"',
    );
  });
  $("#grid").innerHTML =
    html +
    (shown
      ? ""
      : '<p class="empty">' +
        (count === total && showOnly === "lack"
          ? hasGoal(a)
            ? "已完成自选目标"
            : "已集齐全系列"
          : "没有匹配的藏品") +
        "</p>");
}
function missing(slot) {
  const ref = record(slot),
    wished = cabinet.wishes.includes(slot);
  panel(
    "图鉴条目",
    '<img class="detail" alt="" src="' +
      ref.photo +
      '"><br><h3>' +
      esc(ref.name) +
      '</h3><p class="muted">' +
      esc(ref.meta) +
      " · 未拥有</p>" +
      (guest
        ? ""
        : '<div class="foot">' +
          button("wish", wished ? "移出心愿单" : "加入心愿单", "heart", 'data-id="' + slot + '"') +
          button("collect", "入柜", "add", 'data-id="' + slot + '"') +
          "</div>"),
  );
}
function wishList() {
  panel(
    "心愿单",
    cabinet.wishes
      .map((id) =>
        button(
          "missing",
          '<img src="' +
            record(id).photo +
            '" alt=""><span class="grow">' +
            esc(record(id).name) +
            "</span>" +
            icon("right"),
          "",
          'class="line" data-id="' + id + '"',
        ),
      )
      .join("") || "<p>还没有心愿。打开图鉴中灰色的款式即可添加。</p>",
  );
}
function editAlbum(id = -1, initial = []) {
  editing = id;
  const [name, ids, desc] = sets[id] || ["", initial, ""];
  selection = [...ids];
  panel(
    id < 0 ? "新建收藏集" : "编辑收藏集",
    '<label>名称<input id="albumName" maxlength="24" placeholder="例如，我的重涂作品" value="' +
      esc(name) +
      '"></label>' +
      '<label>简介（选填）<input id="albumNote" maxlength="64" placeholder="写下这个收藏集的故事" value="' +
      esc(desc || "") +
      '"></label>' +
      '<div class="row"><b class="grow" id="selectedCount"></b><small class="muted">按选择顺序排列，首件作封面</small></div>' +
      '<div class="picker">' +
      cabinet.items
        .map((m) =>
          button(
            "selectItem",
            '<div class="tile"><img alt="" src="' +
              m.photo +
              '"><strong></strong></div><span class="cut">' +
              esc(m.name) +
              "</span>",
            "",
            'data-id="' + m.id + '"',
          ),
        )
        .join("") +
      "</div>" +
      (id >= 0 ? button("discardAlbum", "删除收藏集", "", "class=accent") : ""),
    button("saveAlbum", "保存", "check"),
  );
  updateSelection();
}
function updateSelection() {
  $("#selectedCount").textContent = "已选 " + selection.length + " 件";
  dialog.querySelectorAll(".picker button").forEach((b) => {
    const pos = selection.indexOf(+b.dataset.id);
    b.setAttribute("aria-pressed", pos >= 0);
    b.querySelector("strong").textContent = pos < 0 ? "" : pos + 1;
  });
}
function saveAlbum() {
  const name = $("#albumName").value.trim();
  if (!name) return toast("请填写收藏集名称");
  if (!selection.length) return toast("请至少选择一件藏品");
  const album = [name, selection, $("#albumNote").value.trim()];
  if (editing < 0) sets.unshift(album);
  else sets[editing] = album;
  tab = 2;
  series = -1;
  group = Math.max(0, editing);
  query = "";
  searching = false;
  commit("收藏集已保存", index);
  jumpToShelf();
}
function addToAlbum() {
  linkTarget = current;
  panel(
    "加入收藏集",
    sets
      .map(([name, ids], id) =>
        button(
          "membership",
          '<span class="grow cut">' + esc(name) + "</span>" + (ids.includes(current) ? icon("check") : ""),
          "",
          'class="line" data-id="' + id + '"',
        ),
      )
      .join("") + button("createFromItem", "新建收藏集", "add"),
  );
}

// 单集分享只绘制当前集合的公开字段。图鉴中的空位用灰度参考图。
async function albumPoster() {
  const a = atlas[series],
    custom = sets[group];
  const name = a ? a.name + (hasGoal(a) ? " · 自选目标" : "") : custom[0];
  const entries = a
    ? targetSlots(a)
        .map((id) => ({ model: owned(id) || record(id), missing: !owned(id) }))
        .sort((x, y) => Number(x.missing) - Number(y.missing))
    : custom[1].map((id) => ({ model: item(id) }));
  const stats = a ? albumStats(a) : null;
  const canvas = document.createElement("canvas");
  const count = Math.min(entries.length, 12);
  canvas.width = 1080;
  canvas.height = 450 + Math.ceil(count / 3) * 382;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#15171c";
  ctx.fillRect(0, 0, 1080, canvas.height);
  function line(text, x, y, width, font, color = "#fff") {
    ctx.font = font + "px sans-serif";
    ctx.fillStyle = color;
    ctx.fillText(text, x, y, width);
  }
  line("LEMO    /    " + (a ? "系列图鉴" : "收藏集"), 60, 80, 960, 32, "#ff6b7a");
  line(name, 60, 182, 955, 68);
  line(
    stats
      ? "已拥有 " + stats.count + " / " + stats.total + "     ·     " + stats.pct + "%"
      : entries.length + " 件藏品" + (entries.length > count ? " · 精选前 12 件" : ""),
    60,
    252,
    960,
    36,
    "#dce0e6",
  );
  await Promise.all(
    entries.slice(0, count).map(async ({ model, missing }, i) => {
      const img = new Image();
      img.src = model.photo;
      await img.decode();
      const x = 60 + (i % 3) * 326,
        y = 308 + Math.floor(i / 3) * 382;
      const size = Math.min(img.width, img.height);
      ctx.save();
      if (missing) {
        ctx.filter = "grayscale(1)";
        ctx.globalAlpha = 0.38;
      }
      ctx.drawImage(img, (img.width - size) / 2, (img.height - size) / 2, size, size, x, y, 308, 308);
      ctx.restore();
      line(model.name, x, y + 350, 308, 28, missing ? "#9fa3ac" : "white");
    }),
  );
  line(cabinet.name, 60, canvas.height - 62, 960, 36);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve));
  if (!blob) throw Error("海报生成失败");
  download(blob, "png", name);
}
function matchSlot(name) {
  const norm = (text) => text.trim().replace(/\s/g, "").toLowerCase();
  return atlas
    .slice(0, 2)
    .flatMap((a) => a.slots)
    .find((id) => norm(record(id).name) === norm(name));
}
function assignSlot(model) {
  const slot = entrySlot ?? matchSlot(model.name);
  if (slot == null) return;
  const fresh = !owned(slot);
  model.catalog = slot;
  cabinet.wishes = cabinet.wishes.filter((id) => id !== slot);
  return fresh ? atlas.find((a) => a.slots.includes(slot)) : null;
}
const albumActions = {
  series: (id) => {
    series = id;
    releaseSort = 0;
    group = -1;
    showOnly = "all";
    searching = false;
    query = "";
    library();
    jumpToShelf();
  },
  showSlots: (id) => {
    showOnly = ["all", "got", "lack", "wish"][id];
    drawSeries();
  },
  missing,
  wishes: () => (kits.length ? plans() : wishList),
  demoWishes: wishList,
  wish: (id) => {
    const was = cabinet.wishes.includes(id);
    if (was) cabinet.wishes = cabinet.wishes.filter((v) => v !== id);
    else cabinet.wishes.push(id);
    commit(was ? "已移出心愿单" : "已加入心愿单", index);
  },
  collect: (id) => {
    add();
    entrySlot = id;
    const ref = record(id);
    $("#name").value = ref.name;
    $("#meta").value = ref.meta;
    draft = ref.photo;
    $("#newPhoto").src = ref.photo;
    dialog.querySelector("[data-act=upload]").innerHTML = icon("photo") + "换成自己的照片";
  },
  newAlbum: () => editAlbum(),
  editAlbum: () => editAlbum(group),
  selectItem: (id) => {
    if (selection.includes(id)) selection = selection.filter((i) => i !== id);
    else selection.push(id);
    updateSelection();
  },
  saveAlbum,
  discardAlbum: () => {
    if (!confirm("删除这个收藏集？其中的藏品仍会保留在展柜。")) return;
    sets.splice(editing, 1);
    group = -1;
    commit("收藏集已删除", index);
  },
  addToAlbum,
  createFromItem: () => editAlbum(-1, [linkTarget]),
  membership: (id) => {
    const ids = sets[id][1];
    const pos = ids.indexOf(linkTarget);
    if (pos >= 0) {
      if (ids.length === 1) return toast("收藏集至少保留一件藏品，可在编辑中删除整集");
      ids.splice(pos, 1);
    } else ids.push(linkTarget);
    commit(pos >= 0 ? "已从收藏集移除" : "已加入收藏集", index);
  },
  albumShare: () =>
    panel(
      "分享收藏集",
      "<h3>" +
        esc(atlas[series]?.name || sets[group][0]) +
        '</h3><p class="muted">仅导出当前收藏集海报，不含价格和心愿记录。</p>' +
        button("albumPoster", "保存分享海报", "download"),
    ),
  albumPoster: () => albumPoster().catch(() => toast("海报生成失败，请重试")),
};
