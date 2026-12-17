// 每盒拥有独立记录。读取旧展柜时不填入推测的日期，也不复制购买金额。
let boxIndex = 0,
  buildDraft,
  entryDraft,
  profilePhoto,
  drawSession;
const workDate = () => {
  const d = new Date();
  return [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join("-");
};
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const boxTitle = (n) => "第 " + pad(n + 1) + " 盒";
const formSelect = (id, values, val) =>
  '<select id="' +
  id +
  '">' +
  values.map((v) => "<option " + (v === val ? "selected" : "") + ">" + esc(v) + "</option>").join("") +
  "</select>";
const buildTypes = ["开工", "进度", "完工"];
const craftStages = ["未拆封", "已开盒", "制作中", "素组完成", "涂装完成", "改造完成"];
function newCopy(m, first = false) {
  const preset = byKit.get(m.kitId)?.type || m.copies?.[0]?.kind;
  return {
    status: first ? m.status : statuses[0],
    price: first ? (m.price ?? null) : null,
    kind: preset || ([0, 1, 3, 4, 5].includes(m.id) ? "拼装" : "待确认"),
    date: "",
    channel: "",
    memo: "",
    photo: "",
    stage: "",
    logs: [],
  };
}
function copiesOf(m) {
  return m.copies || Array.from({ length: m.boxes || 1 }, (_, i) => newCopy(m, i === 0));
}
function milestones(b) {
  return [b.logs.find((e) => e.type === "开工"), b.logs.find((e) => e.type === "完工")];
}
function boxState(b) {
  const [start, end] = milestones(b);
  return end ? b.stage || "已完成" : start ? "制作中" : b.stage || b.status;
}
function boxLabel(m) {
  if (!m.copies) return m.status;
  return [...new Set(m.copies.map(boxState))].join(" · ");
}
function summarizeCopies(m) {
  m.boxes = m.copies.length;
  m.status = m.copies[0].status;
  const priced = m.copies.filter((b) => b.price != null);
  m.price = priced.length ? priced.reduce((s, b) => s + Math.round(b.price * 100), 0) / 100 : null;
}
function publicBuilds(m) {
  return (
    m.sharedBuilds ||
    (m.copies || [])
      .flatMap((b) =>
        b.logs.filter((e) => e.publish).map(({ type, date, note, photo }) => ({ type, date, note, photo })),
      )
      .sort((a, b) => b.date.localeCompare(a.date))
  );
}
function archiveBlock(m) {
  if (m.virtual) return "";
  if (guest) {
    const shared = publicBuilds(m);
    return shared.length
      ? '<section class="publicWork"><h3>制作日志</h3>' +
          shared.map((e) => entryMarkup(e)).join("") +
          "</section>"
      : "";
  }
  return button(
    "openArchive",
    '<span class="grow">藏品档案与制作日志</span><small>' + (m.boxes || 1) + " 盒</small>" + icon("right"),
    "books",
    'class="line"',
  );
}
const archiveModel = () => item(current);
const currentCopy = () => copiesOf(archiveModel())[boxIndex];
function persistBoxes(rows, message, after) {
  const m = archiveModel();
  m.copies = rows;
  summarizeCopies(m);
  render();
  after();
  store("readwrite", cabinet)
    .then(() => toast(message))
    .catch(() => toast("存储空间不足或不可用，本次修改仅在当前页面有效"));
}
function writeCopy(b, msg, after = showCopy) {
  const rows = copiesOf(archiveModel());
  rows[boxIndex] = b;
  persistBoxes(rows, msg, after);
}
function workHead(m, b) {
  return (
    '<div class="workHead"><img src="' +
    (b?.photo || m.photo) +
    '" alt=""><div><small>' +
    esc(b ? boxTitle(boxIndex) + " · " + boxState(b) : m.meta) +
    "</small><h3>" +
    esc(m.name) +
    "</h3></div></div>"
  );
}
function openArchive() {
  if (guest) return;
  const m = archiveModel(),
    rows = copiesOf(m);
  const completed = rows.filter((b) => b.status === statuses[3]).length;
  const active = rows.filter((b) => boxState(b) === "制作中").length;
  panel(
    "藏品档案",
    workHead(m) +
      '<div class="workStats">' +
      [
        [rows.length, "持有盒数"],
        [active, "制作中"],
        [completed, "已完成"],
      ]
        .map(([n, s]) => "<div><b>" + n + "</b><small>" + s + "</small></div>")
        .join("") +
      '</div><div class="workSection">分盒记录<small>仅自己可见</small></div>' +
      rows
        .map((b, i) =>
          button(
            "openCopy",
            '<img alt="" src="' +
              (b.photo || m.photo) +
              '"><span class="grow">' +
              boxTitle(i) +
              "<small>" +
              esc(
                [b.date, b.price != null ? "¥ " + b.price : "", b.logs.length ? b.logs.length + " 条日志" : ""]
                  .filter(Boolean)
                  .join(" · ") || "补充入手资料",
              ) +
              "</small></span><b>" +
              esc(boxState(b)) +
              "</b>" +
              icon("right"),
            "",
            'class="line copyRow" data-id="' + i + '"',
          ),
        )
        .join("") +
      '<p class="muted">每盒单独记录，图鉴按型号点亮。修改盒数不会改变系列目标。</p>',
    button("newBox", "再入一盒", "add"),
    "return",
  );
}
function entryMarkup(e) {
  return (
    '<div class="logEntry"><div><b>' +
    esc(e.type) +
    "</b><small>" +
    esc(e.date) +
    (guest ? "" : e.publish ? " · 公开" : " · 私密") +
    "</small></div>" +
    (e.note ? "<p>" + esc(e.note) + "</p>" : "") +
    (e.photo ? '<img src="' + e.photo + '" alt="制作照片">' : "") +
    "</div>"
  );
}
function showCopy() {
  const m = archiveModel(),
    b = currentCopy(),
    [start, end] = milestones(b),
    images = b.logs.filter((e) => e.photo);
  const canBuild = b.kind === "拼装" && b.status !== statuses[1];
  const add = (i, t) => button("createEntry", t, i === 2 ? "check" : "add", 'data-id="' + i + '"');
  panel(
    boxTitle(boxIndex),
    workHead(m, b) +
      '<div class="copyFacts">' +
      [
        ["入手日期", b.date],
        ["入手价格", b.price != null ? "¥ " + b.price : ""],
        ["购买渠道", b.channel],
        ["收藏状态", b.status],
        ["私人备注", b.memo],
      ]
        .map(([k, v]) => (v ? "<div><small>" + k + "</small>" + esc(v) + "</div>" : ""))
        .join("") +
      "</div>" +
      '<div class="workSection">制作日志<small>' +
      (start && end
        ? "历时 " + (daysBetween(start.date, end.date) + 1) + " 天（含首尾）"
        : start
          ? "开工第 " + (daysBetween(start.date, workDate()) + 1) + " 天"
          : b.logs.length + " 条") +
      "</small></div>" +
      (canBuild
        ? '<div class="workTools">' +
          (!start ? add(0, end || b.status === statuses[3] ? "补开工日期" : "开工") : "") +
          add(1, "记进度") +
          (!end ? add(2, "完工") : "") +
          "</div>"
        : '<p class="muted">' +
          (b.status === statuses[1]
            ? "预订到货后请先更新收藏状态。"
            : "拼装模型可在编辑里确认类型，再记录制作过程。") +
          "</p>") +
      (end
        ? button(
            "makeCompare",
            "开盒与成品对比海报" + icon("right"),
            "photo",
            'class="line" ' + (images.length < 2 ? "disabled" : ""),
          ) + (images.length < 2 ? '<p class="muted">给两条日志分别配图后可生成对比海报。</p>' : "")
        : "") +
      (b.logs
        .map((e, i) => button("editEntry", entryMarkup(e), "", 'class="editLog" data-id="' + i + '"'))
        .join("") || '<p class="muted">尚无记录。日期可以补填，照片选填，日志默认私密。</p>') +
      (m.boxes > 1 ? button("removeCopy", "移除这一盒", "", "class=removeCopy") : ""),
    button("editCopy", "编辑", "edit"),
    "openArchive",
  );
}
function photoField(photo) {
  return (
    '<div class="workPhoto">' +
    (photo ? '<img src="' + photo + '" alt="所选照片">' : "") +
    button("workUpload", photo ? "更换照片" : "添加照片", "photo") +
    (photo ? button("workClear", "移除", "close") : "") +
    "</div>"
  );
}
function copyForm(fresh) {
  const m = archiveModel();
  buildDraft = fresh ? newCopy(m) : structuredClone(currentCopy());
  if (fresh) {
    boxIndex = copiesOf(m).length;
    buildDraft.status = statuses[2];
  }
  const b = buildDraft;
  profilePhoto = b.photo;
  panel(
    fresh ? "再入一盒" : "编辑档案",
    workHead(m, b) +
      photoField(b.photo) +
      '<div class="workForm"><label>模型类型' +
      formSelect("workKind", ["待确认", "拼装", "成品"], b.kind) +
      "</label><label>收藏状态" +
      formSelect("workStatus", statuses, b.status) +
      '</label><label>入手日期<input id="workDate" type="date" max="' +
      workDate() +
      '" value="' +
      b.date +
      '"></label><label>入手价（元）<input type="number" id="workPrice" min="0" max="99999999" step=".01" value="' +
      (b.price ?? "") +
      '"></label></div><label>购买渠道<input maxlength="60" id="workChannel" value="' +
      esc(b.channel) +
      '"></label><label>私人备注<textarea id="workMemo" rows="2" maxlength="400">' +
      esc(b.memo) +
      '</textarea></label><p class="muted">档案和盒照仅自己可见。已到手、未开工的拼装模型选「堆积中」即可参加抽选。</p>',
    button("saveCopy", "保存", "check"),
    fresh ? "openArchive" : "copyBack",
  );
  if (b.logs.length) $("#workKind").disabled = true;
  if (b.logs.length) $("#workStatus").disabled = true;
  if (byKit.get(m.kitId)?.type) $("#workKind").disabled = true;
  const stageOptions = () => {
    $("#stagePicker")?.remove();
    if ($("#workKind").value !== "拼装" || b.logs.length) return;
    const values =
      $("#workStatus").value === statuses[2]
        ? craftStages.slice(0, 2)
        : $("#workStatus").value === statuses[3]
          ? craftStages.slice(3)
          : [];
    if (values.length)
      $(".workForm").insertAdjacentHTML(
        "afterend",
        '<label id="stagePicker">制作阶段' +
          formSelect("finishStage", ["暂未记录", ...values], b.stage || "暂未记录") +
          "</label>",
      );
  };
  $("#workStatus").onchange = $("#workKind").onchange = stageOptions;
  stageOptions();
}
function entryForm(i, kind) {
  const b = currentCopy(),
    [start, end] = milestones(b);
  const e = b.logs[i] || { date: end?.date || workDate(), note: "", photo: "", type: buildTypes[kind] };
  entryDraft = { i, type: e.type };
  profilePhoto = e.photo;
  const dates = b.logs
    .filter((_, j) => j !== i)
    .map((l) => l.date)
    .sort();
  const min = e.type === "开工" ? b.date : start?.date || b.date;
  const max = e.type === "完工" ? workDate() : end?.date || workDate();
  panel(
    (i < 0 ? "记录" : "编辑") + e.type,
    workHead(archiveModel(), b) +
      '<label>日期<input id="logDate" type="date" required min="' +
      (e.type === "完工" ? dates.at(-1) || min : min) +
      '" max="' +
      (e.type === "开工" ? dates[0] || max : max) +
      '" value="' +
      (i < 0 && e.type === "开工" && dates.length ? dates[0] : e.date) +
      '"></label>' +
      (e.type === "完工"
        ? "<label>完成方式" +
          formSelect("finishStage", craftStages.slice(3), b.stage || craftStages[3]) +
          "</label>"
        : "") +
      '<label>制作记录<textarea id="logText" rows="3" maxlength="800" placeholder="今天做了哪一步？">' +
      esc(e.note) +
      "</textarea></label>" +
      photoField(e.photo) +
      '<label class="museumOption"><input type="checkbox" id="logPublic" ' +
      (e.publish ? "checked" : "") +
      ">允许访客看这条日志和配图</label>" +
      (i >= 0 ? button("dropEntry", "删除这条日志", "", "class=removeCopy") : ""),
    button("saveEntry", "保存", "check"),
    "copyBack",
  );
}
function updateLogs(b) {
  const [start, end] = milestones(b);
  b.status = end ? statuses[3] : statuses[2];
  if (!end) b.stage = b.logs.length ? "制作中" : "";
  writeCopy(b, "制作记录已更新");
}
function drawBuild() {
  if (guest) return;
  const list = cabinet.items
    .filter((m) => !m.virtual && matches(m, filters))
    .flatMap((m) => copiesOf(m).map((b, i) => ({ b, i, m })))
    .filter(({ b }) => b.status === statuses[2] && b.kind === "拼装" && !b.logs.length);
  drawSession = { list, skip: new Set(), brand: "", grade: "", old: false };
  recommendBox();
}
function recommendBox() {
  const d = drawSession;
  const grade = (m) => byKit.get(m.kitId)?.grade || "";
  let choices = d.list.filter(
    (x) => !d.skip.has(x) && (!d.brand || brand(x.m) === d.brand) && (!d.grade || grade(x.m) === d.grade),
  );
  const canSwap = choices.length > 1;
  const others = choices.filter((x) => x !== d.current);
  if (others.length) choices = others;
  d.current = d.old
    ? choices.sort((a, b) => (a.b.date || "9999").localeCompare(b.b.date || "9999"))[0]
    : choices[Math.floor(Math.random() * choices.length)];
  const x = d.current;
  const opts = (key, title, vals) =>
    formSelect(key, [title, ...new Set(vals.filter(Boolean))], d[key] || title);
  panel(
    "今天拼什么",
    '<div class="drawFilters">' +
      opts(
        "brand",
        "全部品牌",
        d.list.map((x) => brand(x.m)),
      ) +
      opts(
        "grade",
        "全部等级",
        d.list.map((x) => grade(x.m)),
      ) +
      formSelect("drawOrder", ["随机抽取", "堆积最久"], d.old ? "堆积最久" : "随机抽取") +
      "</div>" +
      (x
        ? '<div class="drawResult"><img src="' +
          (x.b.photo || x.m.photo) +
          '" alt=""><small>' +
          esc(brand(x.m)) +
          "　/　" +
          boxTitle(x.i) +
          "</small><h3>" +
          esc(x.m.name) +
          "</h3><p>" +
          (x.b.date ? "已堆积 " + daysBetween(x.b.date, workDate()) + " 天" : "未记录入手日期") +
          '</p></div><div class="workTools">' +
          button("skipBuild", "暂时排除") +
          button("nextBuild", "换一盒", "", canSwap ? "" : "disabled") +
          button("chooseBuild", "就拼它", "check") +
          "</div>"
        : '<p class="muted">当前没有符合条件的模型。在分盒档案里确认类型为拼装，收藏状态为堆积中。</p>') +
      '<p class="muted">仅从当前筛选中已到手、未开工的拼装模型抽选。保存开工记录后才会改变进度。</p>' +
      (d.skip.size ? button("restoreBuild", "恢复本轮排除的 " + d.skip.size + " 盒") : ""),
  );
  for (const key of ["brand", "grade"])
    $("#" + key).onchange = (e) => {
      d[key] = e.target.selectedIndex ? e.target.value : "";
      d.current = null;
      recommendBox();
    };
  $("#drawOrder").onchange = (e) => {
    d.old = !!e.target.selectedIndex;
    d.current = null;
    recommendBox();
  };
}
function compareForm() {
  const shots = currentCopy()
    .logs.filter((l) => l.photo)
    .reverse();
  const choices = shots.map((e, i) => pad(i + 1) + " · " + e.type + " " + e.date);
  panel(
    "制作对比海报",
    '<div class="workForm">' +
      ["开盒", "成品"]
        .map(
          (title, i) =>
            "<label>" +
            title +
            formSelect("pair" + i, choices, i ? choices.at(-1) : choices[0]) +
            '<img class="compareThumb" alt=""></label>',
        )
        .join("") +
      '</div><p class="muted">只导出选中的照片、模型名称和日志日期。请确认照片可以分享。</p>',
    button("saveCompare", "保存海报", "download"),
    "copyBack",
  );
  for (const el of dialog.querySelectorAll(".workForm select")) {
    el.onchange = () => (el.nextElementSibling.src = shots[el.selectedIndex].photo);
    el.onchange();
  }
}
async function saveCompare() {
  const shots = currentCopy()
    .logs.filter((l) => l.photo)
    .reverse();
  const one = $("#pair0").selectedIndex,
    two = $("#pair1").selectedIndex;
  if (one >= two) return toast("请选择两张按时间先后排列的照片");
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1520;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#15161a";
  ctx.fillRect(0, 0, 1080, 1520);
  ctx.fillStyle = "#ff5067";
  ctx.font = "bold 32px sans-serif";
  ctx.fillText("LEMO    /    制作记录", 54, 75);
  ctx.fillStyle = "white";
  ctx.font = "bold 48px sans-serif";
  ctx.fillText(archiveModel().name, 54, 153, 970);
  for (const [i, e] of [shots[one], shots[two]].entries()) {
    const img = new Image();
    img.src = e.photo;
    await img.decode();
    const s = Math.min(972 / img.width, 540 / img.height);
    ctx.drawImage(
      img,
      540 - (img.width * s) / 2,
      475 + 640 * i - (img.height * s) / 2,
      img.width * s,
      img.height * s,
    );
    ctx.font = "30px sans-serif";
    ctx.fillText((i ? "成品" : "开盒") + "    /    " + e.date, 54, 798 + 640 * i);
  }
  canvas.toBlob((blob) => (blob ? download(blob, "png", "制作对比") : toast("导出失败，请重试")));
}
const workshopActions = {
  openArchive,
  copyBack: showCopy,
  openCopy(i) {
    boxIndex = i;
    showCopy();
  },
  newBox() {
    if ((archiveModel().boxes || 1) >= 999) return toast("最多支持 999 盒");
    copyForm(true);
  },
  editCopy() {
    copyForm(false);
  },
  workUpload() {
    upload((src) => {
      profilePhoto = src;
      $(".workPhoto").outerHTML = photoField(src);
    });
  },
  workClear() {
    profilePhoto = "";
    $(".workPhoto").outerHTML = photoField("");
  },
  saveCopy() {
    const b = buildDraft;
    if (!$("#workPrice").reportValidity() || !$("#workDate").reportValidity()) return;
    if (b.logs.some((e) => e.date < $("#workDate").value)) return toast("入手日期不能晚于制作记录");
    if (b.logs.length && $("#workStatus").value === statuses[1]) return toast("有制作记录的盒子不能改为预订");
    Object.assign(b, {
      stage: b.logs.length ? b.stage : $("#finishStage")?.selectedIndex ? $("#finishStage").value : "",
      kind: $("#workKind").value,
      status: $("#workStatus").value,
      date: $("#workDate").value,
      channel: $("#workChannel").value.trim(),
      memo: $("#workMemo").value.trim(),
      price: $("#workPrice").value ? $("#workPrice").valueAsNumber : null,
      photo: profilePhoto,
    });
    writeCopy(b, "分盒档案已保存");
  },
  removeCopy() {
    const rows = copiesOf(archiveModel());
    if (rows.length < 2 || !confirm("确定移除" + boxTitle(boxIndex) + "及其照片和日志？此操作无法撤销。"))
      return;
    rows.splice(boxIndex, 1);
    persistBoxes(rows, "已移除一盒", openArchive);
  },
  createEntry(kind) {
    entryForm(-1, kind);
  },
  editEntry(i) {
    entryForm(i);
  },
  saveEntry() {
    if (!$("#logDate").reportValidity()) return;
    const b = structuredClone(currentCopy()),
      { type, i } = entryDraft;
    const e = {
      type,
      date: $("#logDate").value,
      note: $("#logText").value.trim(),
      photo: profilePhoto,
      publish: $("#logPublic").checked,
    };
    if (type === "进度" && !e.note && !e.photo) return toast("请写下进度或添加一张照片");
    if (type === "完工") b.stage = $("#finishStage").value;
    if (i < 0) b.logs.unshift(e);
    else b.logs[i] = e;
    b.logs.sort(
      (a, c) => c.date.localeCompare(a.date) || buildTypes.indexOf(c.type) - buildTypes.indexOf(a.type),
    );
    updateLogs(b);
  },
  dropEntry() {
    if (!confirm("确定删除这条制作记录和配图？")) return;
    const b = structuredClone(currentCopy());
    b.logs.splice(entryDraft.i, 1);
    updateLogs(b);
  },
  drawBuild,
  nextBuild: recommendBox,
  skipBuild() {
    drawSession.skip.add(drawSession.current);
    recommendBox();
  },
  restoreBuild() {
    drawSession.skip.clear();
    recommendBox();
  },
  chooseBuild() {
    const x = drawSession.current;
    current = x.m.id;
    boxIndex = x.i;
    entryForm(-1, 0);
  },
  makeCompare: compareForm,
  saveCompare: () => saveCompare().catch(() => toast("海报生成失败，请重试")),
};
