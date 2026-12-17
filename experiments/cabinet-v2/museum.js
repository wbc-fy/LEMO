// 只给原始示例展品填入故事，用户自行入柜的展品默认私密。
function initMuseum() {
  if (cabinet.treasures) return;
  cabinet.treasures = [];
  if (stamp) return;
  for (const [id, story] of [
    [3, "第一次给整套外甲重喷。来回试了七次，才调出黄昏时那种暗红色。"],
    [1, "小时候总在车店橱窗前看它。二十年后，我把它停在了书桌上。"],
    [0, "父亲帮我扶着机翼，我贴完最后一张水贴。现在看它，还是会想起那个周末。"],
  ]) {
    const m = item(id);
    if (m && !m.virtual && m.name === seed.items[id].name && m.story === undefined) {
      Object.assign(m, { story, published: true });
      cabinet.treasures.push(id);
    }
  }
}
function publicStory(m) {
  return ((!guest || m.published) && m.story) || "";
}
let pendingStoryPhotos = [];
function visiblePhotos(m) {
  return ((!guest || m.published) && m.storyPhotos) || [];
}
function drawTreasures() {
  const rows = cabinet.treasures.map(item).filter(Boolean),
    area = $("#treasures");
  area.hidden = guest && !rows.length;
  area.innerHTML =
    '<div class="museumHead"><h2>镇柜之宝</h2>' +
    (guest
      ? rows.length
        ? button("readStory", "从第一件看起" + icon("right"), "", 'data-id="' + rows[0].id + '"')
        : ""
      : button("curate", "选取 " + rows.length + " / 3", "edit")) +
    '</div><div class="museumRail">' +
    rows
      .map((m, i) =>
        button(
          "readStory",
          '<span class="exhibitImage"><img alt="" src="' +
            (visiblePhotos(m)[0] || m.photo) +
            '"><small>' +
            pad(i + 1) +
            '</small></span><span class="exhibitNote"><b>' +
            esc(m.name) +
            "</b><em>" +
            esc(publicStory(m) || m.meta) +
            "</em></span>",
          "",
          'data-id="' + m.id + '"',
        ),
      )
      .join("") +
    (!rows.length && !guest ? button("curate", "从实体收藏中选出最珍爱的三件", "add") : "") +
    "</div>";
}
function storyImages(m, split = false) {
  const shots = visiblePhotos(m);
  return (shots.length ? shots : [m.photo])
    .map(
      (src, i) =>
        (split && i === 1 ? '</div><div class="storyExtra">' : "") +
        button(
          "photoFocus",
          '<img src="' + src + '" alt="' + esc(m.name) + " · " + (i + 1) + '">' + icon("expand"),
          "",
          'class="storyShot" data-id="' + i + '"',
        ),
    )
    .join("");
}
function drawPhotoDraft() {
  $("#photoDraft").innerHTML =
    pendingStoryPhotos
      .map(
        (src, i) =>
          '<div><img alt="配图 ' +
          (i + 1) +
          '" src="' +
          src +
          '">' +
          button("dropShot", "移除", "close", 'data-id="' + i + '"') +
          "</div>",
      )
      .join("") + (pendingStoryPhotos.length < 3 ? button("attachShot", "添加实拍", "photo") : "");
}
function storyBlock(m) {
  if (m.virtual) return "";
  const body = publicStory(m);
  const pictures = visiblePhotos(m);
  return (
    (body || pictures.length
      ? '<section class="tale"><b>收藏故事' +
        (!guest && !m.published ? " · 仅自己可见" : "") +
        "</b><p>" +
        esc(body) +
        "</p>" +
        (pictures.length ? storyImages(m) : "") +
        "</section>"
      : "") +
    (guest
      ? ""
      : button(
          "editStory",
          '<span class="grow">' +
            (cabinet.treasures.includes(m.id) ? "镇柜之宝 · " : "") +
            (body ? "编辑收藏故事" : "写故事或设为镇柜之宝") +
            "</span>" +
            icon("right"),
          "star",
          'class="line"',
        ))
  );
}
let museumSelection = [];
function choosePieces() {
  panel(
    "选取镇柜之宝",
    '<p class="muted">按选取顺序展示，最多三件。取消选取会保留故事。</p><div id="picks"></div>',
    button("savePicks", "保存", "check"),
  );
  drawPicks();
}
function drawPicks() {
  $("#picks").innerHTML = cabinet.items
    .filter((m) => !m.virtual)
    .map((m) => {
      const i = museumSelection.indexOf(m.id);
      return button(
        "togglePick",
        '<img src="' +
          m.photo +
          '" alt=""><span class="grow">' +
          esc(m.name) +
          "</span>" +
          (i < 0 ? icon("add") : pad(i + 1)),
        "",
        'class="line" aria-pressed="' + (i >= 0) + '" data-id="' + m.id + '"',
      );
    })
    .join("");
}
const museumActions = {
  curate() {
    if (guest) return;
    museumSelection = [...cabinet.treasures];
    choosePieces();
  },
  togglePick(id) {
    if (museumSelection.includes(id)) museumSelection = museumSelection.filter((n) => n !== id);
    else if (museumSelection.length < 3) museumSelection.push(id);
    else return toast("已选三件，请先取消一件");
    drawPicks();
  },
  savePicks() {
    if (guest) return;
    cabinet.treasures = [...museumSelection];
    commit("镇柜之宝已更新", index);
  },
  attachShot() {
    if (!guest && pendingStoryPhotos.length < 3)
      upload((src) => {
        pendingStoryPhotos.push(src);
        drawPhotoDraft();
      });
  },
  dropShot(i) {
    if (guest) return;
    pendingStoryPhotos.splice(i, 1);
    drawPhotoDraft();
  },
  photoFocus(i) {
    const photo = dialog.querySelectorAll(".storyShot")[i];
    if (photo.classList.contains("zoomShot")) {
      photo.classList.remove("zoomShot");
      photo.querySelector("svg").outerHTML = icon("expand");
      dialog.classList.remove("readingPhoto");
      return;
    }
    dialog.classList.add("readingPhoto");
    photo.classList.add("zoomShot");
    photo.querySelector("svg").outerHTML = icon("close");
    photo.focus();
  },
  seeCabinet() {
    closeDialog();
    filters = [];
    tab = 0;
    resetList();
    jumpToShelf();
  },
  pieceDetails(id) {
    detail(id);
    const back = dialog.querySelector('[data-act="close"]');
    back.dataset.act = "readStory";
    back.dataset.id = id;
    back.setAttribute("aria-label", "返回故事");
    back.innerHTML = icon("back");
  },
  previousPiece(id) {
    museumActions.readStory(id);
  },
  readStory(id) {
    current = id;
    const m = item(id),
      ids = cabinet.treasures,
      i = ids.indexOf(id),
      next = ids[i + 1],
      prev = ids[i - 1],
      body = publicStory(m);
    const go = (act, n, label) => button(act, label, "", 'data-id="' + n + '"');
    panel(
      "镇柜之宝　" + pad(i + 1) + " / " + pad(ids.length),
      '<article class="storyPage"><div class="storyGallery">' +
        storyImages(m, true) +
        '</div><div class="storyCopy"><div class="storyMeta">' +
        esc(m.meta) +
        "</div><h3>" +
        esc(m.name) +
        "</h3>" +
        (body ? "<p>" + esc(body) + "</p>" : "") +
        '<div class="storyBy"><img alt="" src="' +
        avatar +
        '">' +
        esc(cabinet.name) +
        (!guest && !m.published ? " · 仅自己可见" : "") +
        "</div></div></article>" +
        '<div class="storySteps">' +
        (prev !== undefined ? go("previousPiece", prev, icon("left") + "上一件") : "") +
        go("pieceDetails", id, "藏品详情") +
        (next !== undefined
          ? go("readStory", next, "下一件" + icon("right"))
          : (prev !== undefined ? go("readStory", ids[0], "回到首件") : "") +
            button("seeCabinet", "全部藏品" + icon("right"))) +
        "</div>",
      guest ? "" : button("editStory", "编辑", "edit"),
    );
    dialog.classList.add("storyReader");
  },
  editStory() {
    if (guest) return;
    const m = item(current);
    panel(
      "收藏故事",
      "<h3>" +
        esc(m.name) +
        '</h3><textarea id="memo" aria-label="收藏故事" maxlength="500" rows="6" placeholder="为什么想把它留在展柜里？">' +
        esc(m.story || "") +
        '</textarea><div id="photoDraft"></div><p class="muted">最多三张，首张用作镇柜之宝封面。</p>' +
        '<label class="museumOption"><input type="checkbox" id="publishStory" ' +
        (m.published ? "checked" : "") +
        ">公开故事和配图</label>" +
        '<label class="museumOption"><input type="checkbox" id="favorite" ' +
        (cabinet.treasures.includes(current) ? "checked" : "") +
        '>设为镇柜之宝</label><p class="muted">最多三件。未公开的文字和配图不会写入访客文件。</p>',
      button("saveStory", "保存", "check"),
      "return",
    );
    pendingStoryPhotos = [...(m.storyPhotos || [])];
    drawPhotoDraft();
  },
  saveStory() {
    if (guest) return;
    const ids = cabinet.treasures;
    if ($("#favorite").checked && !ids.includes(current)) {
      if (ids.length >= 3) return toast("镇柜之宝已满，请先在首页取消一件");
      ids.push(current);
    }
    if (!$("#favorite").checked) cabinet.treasures = ids.filter((n) => n !== current);
    Object.assign(item(current), {
      storyPhotos: [...pendingStoryPhotos],
      story: $("#memo").value.trim(),
      published: $("#publishStory").checked,
    });
    commit("收藏故事已保存", index);
  },
};
