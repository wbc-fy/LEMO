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
function drawTreasures() {
  const rows = cabinet.treasures.map(item).filter(Boolean);
  const area = $("#treasures");
  area.hidden = guest && !rows.length;
  area.innerHTML =
    '<div class="museumHead"><h2>镇柜之宝</h2>' +
    (guest
      ? "<span>掌柜精选 · " + rows.length + " 件</span>"
      : button("curate", "选取 " + rows.length + " / 3", "edit")) +
    '</div><div class="museumRail">' +
    rows
      .map((m, i) =>
        button(
          "readStory",
          '<img alt="" src="' +
            m.photo +
            '"><span><b><small>' +
            pad(i + 1) +
            "</small>" +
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
function storyBlock(m) {
  if (m.virtual) return "";
  const body = publicStory(m);
  return (
    (body
      ? '<section class="tale"><b>收藏故事' +
        (!guest && !m.published ? " · 仅自己可见" : "") +
        "</b><p>" +
        esc(body) +
        "</p></section>"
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
  readStory(id) {
    const m = item(id),
      i = cabinet.treasures.indexOf(id),
      next = cabinet.treasures[i + 1] ?? cabinet.treasures[0];
    current = id;
    panel(
      "镇柜之宝　" + pad(i + 1) + " / " + pad(cabinet.treasures.length),
      '<img class="detail" alt="" src="' +
        m.photo +
        '"><section class="tale"><h3>' +
        esc(m.name) +
        "</h3><p>" +
        esc(publicStory(m) || m.meta) +
        "</p></section>" +
        '<div class="museumHead">' +
        button("detail", "藏品详情", "books", 'data-id="' + id + '"') +
        (next !== id ? button("readStory", "下一件" + icon("right"), "", 'data-id="' + next + '"') : "") +
        "</div>",
      guest ? "" : button("editStory", "编辑", "edit"),
    );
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
        "</textarea>" +
        '<label class="museumOption"><input type="checkbox" id="publishStory" ' +
        (m.published ? "checked" : "") +
        ">允许访客阅读故事</label>" +
        '<label class="museumOption"><input type="checkbox" id="favorite" ' +
        (cabinet.treasures.includes(current) ? "checked" : "") +
        '>设为镇柜之宝</label><p class="muted">最多三件。未公开的文字不会写入访客文件。</p>',
      button("saveStory", "保存", "check"),
      "return",
    );
  },
  saveStory() {
    if (guest) return;
    const ids = cabinet.treasures;
    if ($("#favorite").checked && !ids.includes(current)) {
      if (ids.length >= 3) return toast("镇柜之宝已满，请先在首页取消一件");
      ids.push(current);
    }
    if (!$("#favorite").checked) cabinet.treasures = ids.filter((n) => n !== current);
    Object.assign(item(current), { story: $("#memo").value.trim(), published: $("#publishStory").checked });
    commit("收藏故事已保存", index);
  },
};
