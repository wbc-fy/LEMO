// 仅该白名单可送审。不要在增加集合时直接序列化整行。
const fields = {
  posts: ["title", "excerpt", "tags", "covers", "adLabel"],
  mod_parts: ["title", "intro", "fitText", "buyLabel"],
  comments: ["text"],
  users: [],
  owned_models: ["modelName", "brand", "productLine", "craftNote", "cover"],
  virtual_collectibles: ["modelName", "cover"],
  owned_albums: ["title"],
  collection_sets: ["title", "subtitle", "cover", "blocks"],
};
function month(ms) {
  return new Date(ms + 28800000).toISOString().slice(0, 7);
}
// 金额单位为万分之一元，使用整数，历史预扣不按新价格重算。
const budget = 300000, reserve = 50000, cap = budget - reserve;
function price(texts, images) {
  return texts * 20 + images * 45;
}
function summary(app, m = month(Date.now())) {
  const row = new DynamicModel({ reserved: 0, texts: 0, images: 0, legacy: 0 });
  app.db().newQuery(`SELECT
      COALESCE(SUM(COALESCE(u.reserved, j.cents * 100)), 0) reserved,
      COALESCE(SUM(MIN(u.completed, u.texts)), 0) texts,
      COALESCE(SUM(MAX(0, u.completed - u.texts)), 0) images,
      COALESCE(SUM(CASE WHEN u.ticket IS NULL THEN j.cents * 100 ELSE 0 END), 0) legacy
    FROM lemo_green_jobs j LEFT JOIN lemo_green_usage u ON u.ticket=j.ticket
    WHERE j.month={:m}`).bind({ m }).one(row);
  return {
    mode: require(__hooks + "/_patrol.js").aiMode(), month: m,
    budget, reserve, cap, reserved: row.reserved, remaining: Math.max(0, cap - row.reserved),
    texts: row.texts, images: row.images, legacy: row.legacy,
    // 兼容旧客户端按分显示的预算，向上取整避免多报余额。
    used: Math.ceil(row.reserved / 100), limit: cap / 100,
  };
}
function project(kind, r) {
  const files =
    kind === "users"
      ? ["pending_avatar", "pending_cover"].map((k) => r.getString(k)).filter(Boolean)
      : r.getStringSlice(kind === "mod_parts" ? "effectPhotos" : "photo");
  // 只审作品自己的公开图文。关联店铺、机体各走原审核，模型文件与商品外链必须人工核验。
  if (kind === "mod_parts" && (!files.length || r.getString("glbKey") ||
      r.getString("processedKey") || r.getString("buyUrl"))) return null;
  const data =
    kind === "users"
      ? Object.values(JSON.parse(r.getString("profileProposal") || "{}"))
      : fields[kind].map((k) => r.getString(k));
  const text = data
    .filter(Boolean)
    .map((x) => (typeof x === "string" ? x : JSON.stringify(x)))
    .join("\n")
    .trim();
  // 暂不自动放行外链、内嵌媒体、动图、云端照片和超长内容，避免截断后误放。
  if (
    r.getString("cloudPhotos") ||
    text.length > 500 ||
    /(?:https?:|www\.|data:|blob:|\/\/|\\u[0-9a-f]{4})/i.test(text) ||
    files.length > 9 ||
    files.some((x) => !/[.](png|jpe?g|webp)$/i.test(x)) ||
    (!text && !files.length)
  )
    return null;
  return { text, files };
}
function manuscript(kind) {
  return kind === "posts" || kind === "mod_parts";
}
function version(kind, r) {
  return manuscript(kind) ? r.getString("updated") : r.getString("reviewKey");
}
function eligible(kind, r) {
  if (require(__hooks + "/_edition.js").domestic() &&
      (kind === "comments" || (kind === "posts" && r.getString("board") !== "广场"))) return false;
  if (["owned_models", "virtual_collectibles"].includes(kind) && !r.getBool("isPublic")) return false;
  if (manuscript(kind)) return r.getString("status") === "pending";
  if (
    (kind === "collection_sets" && !r.getBool("isPublic")) ||
    (kind === "owned_albums" && !r.getBool("published"))
  )
    return false;
  return /^(new|wait)_/.test(r.getString("reviewKey"));
}
function claim(tx) {
  const api = require(__hooks + "/_patrol.js");
  if (api.config(tx).mode !== "normal") return null;
  const now = Date.now(),
    m = month(now);
  if (month(now + 120000) !== m) return null;
  const rows = arrayOf(new DynamicModel({ kind: "", id: "", ticket: "" }));
  // 旧队列里的论坛与评论留给人工退回，不能占用机审预算或堵住后面的广场稿。
  const domestic = require(__hooks + "/_edition.js").domestic();
  const query = Object.keys(fields)
    .filter(k => !domestic || k !== "comments")
    .map(
      (k) =>
        "SELECT '" +
        k +
        "' kind,id,aiTicket ticket FROM " +
        k +
        " WHERE aiTicket!='' AND " +
        (manuscript(k) ? "status='pending'" : "(reviewKey GLOB 'wait_*' OR reviewKey GLOB 'new_*')") +
        (domestic && k === "posts" ? " AND board='广场'" : "") +
        (k === "owned_albums" ? " AND model IN (SELECT id FROM owned_models WHERE isPublic=1 AND reviewKey='')" : "") +
        (k === "comments" ? " AND (targetType!='owned' OR ownedRecord IN (SELECT id FROM owned_models WHERE isPublic=1 AND reviewKey=''))" : "") +
        " AND NOT EXISTS (SELECT 1 FROM lemo_green_jobs WHERE ticket=" +
        k +
        ".aiTicket)",
    )
    .join(" UNION ALL ");
  tx.db()
    .newQuery("SELECT * FROM (" + query + ") ORDER BY ticket LIMIT 1")
    .all(rows);
  if (!rows.length) return null;
  const { kind, id, ticket } = rows[0],
    r = tx.findRecordById(kind, id);
  if (!eligible(kind, r)) return null;
  const owner = manuscript(kind) ? r.getString("authorId") : require(__hooks+"/_publicReview.js").owner(tx,kind,r);
  let allowed = false;
  try {
    const user = tx.findRecordById("users", owner);
    require(__hooks + "/_phoneGate.js").checkAuthor(tx,user);
    if (kind === "comments") require(__hooks + "/_sharedOwned.js").check(tx,r);
    allowed = !user.getBool("isBanned");
  } catch {
    // 作者缺失或无法确认资格，转人工，不阻塞后续稿件。
  }
  const payload = allowed ? project(kind, r) : null,
    nonce = $security.randomString(40);
  // 先整稿预扣，再允许进程领取。超时、改稿及中途转人工均不退额度。
  const texts = Number(!!payload?.text), images = payload ? payload.files.length : 0;
  const cost = price(texts, images);
  const state = !payload ? "manual" : cost > summary(tx, m).remaining ? "budget" : "claimed";
  tx.db()
    .newQuery(
      "INSERT INTO lemo_green_jobs(ticket,kind,record,version,month,cents,at,state,nonce) VALUES({:ticket},{:kind},{:id},{:version},{:m},{:cost},{:now},{:state},{:nonce})",
    )
    .bind({
      ticket,
      kind,
      id,
      version: version(kind, r),
      m,
      cost: state === "claimed" ? texts + images : 0, // 旧版本每项按一分计
      now,
      state,
      nonce: $security.sha256(nonce),
    })
    .execute();
  if (state !== "claimed") {
    api.log(
      tx,
      "green",
      "aiReview",
      kind + "/" + id,
      state === "budget" ? "预算不足，转人工" : "超出机审范围，转人工",
      { state },
    );
    return null;
  }
  tx.db().newQuery(
    "INSERT INTO lemo_green_usage(ticket,reserved,texts,images) VALUES({:ticket},{:cost},{:texts},{:images})",
  ).bind({ ticket, cost, texts, images }).execute();
  return { ticket, nonce, text: payload.text, images: payload.files.length, expires: now + 90000 };
}
function current(tx, b) {
  const job = new DynamicModel({ kind: "", record: "", version: "", at: 0, expected: 0 });
  tx.db()
    .newQuery(
      "SELECT j.kind,j.record,j.version,j.at,u.texts+u.images AS expected FROM lemo_green_jobs j JOIN lemo_green_usage u ON u.ticket=j.ticket WHERE j.ticket={:t} AND state='claimed' AND nonce={:n} AND at>{:cut}",
    )
    .bind({ t: b.ticket, n: $security.sha256(b.nonce), cut: Date.now() - 90000 })
    .one(job);
  const r = tx.findRecordById(job.kind, job.record);
  if (job.kind === "comments") require(__hooks + "/_sharedOwned.js").check(tx,r);
  if (job.kind === "owned_albums" || (job.kind === "comments" && r.getString("targetType") === "owned")) {
    const parent = tx.findRecordById("owned_models", r.getString(job.kind === "owned_albums" ? "model" : "ownedRecord"));
    if (!parent.getBool("isPublic") || parent.getString("reviewKey")) throw new ApiError(409, "已失效");
  }
  if (
    r.getString("aiTicket") !== b.ticket ||
    version(job.kind, r) !== job.version ||
    !eligible(job.kind, r) ||
    (job.kind === "mod_parts" && !project(job.kind, r)) ||
    require(__hooks + "/_patrol.js").config(tx).mode !== "normal"
  )
    throw new ApiError(409, "已失效");
  return { job, r };
}
// 领取与取图之间可能撤回授权。读取原件前和发出字节前都核验同一任务、作者和文件。
function checkedFile(app, b) {
  const { job, r } = current(app,b);
  const file = project(job.kind,r)?.files[b.index];
  if (!Number.isInteger(b.index) || !file) throw new NotFoundError();
  if ($os.getenv("LEMO_EDITION") !== "legacy" || $os.getenv("LEMO_SHARED_ACCOUNT") !== "1")
    return r.baseFilesPath() + "/" + file;
  const id = manuscript(job.kind) ? r.getString("authorId") : require(__hooks + "/_publicReview.js").owner(app,job.kind,r);
  const author = app.findRecordById("users",id);
  require(__hooks + "/_phoneGate.js").checkAuthor(app,author);
  if (author.getBool("isBanned")) throw new ForbiddenError();
  return r.baseFilesPath() + "/" + file;
}
function image(e, b) {
  const path = checkedFile(e.app,b);
  const fs = e.app.newFilesystem();
  try {
    const stream = fs.getReader(path);
    try {
      const bytes = toBytes(stream, 8388609);
      if ($os.getenv("LEMO_EDITION") === "legacy" && $os.getenv("LEMO_SHARED_ACCOUNT") === "1" &&
          checkedFile(e.app,b) !== path) throw new NotFoundError();
      return e.blob(200, "application/octet-stream", bytes);
    } finally {
      stream.close();
    }
  } finally {
    fs.close();
  }
}
function finish(tx, b) {
  const { job, r } = current(tx, b),
    api = require(__hooks + "/_patrol.js");
  const state =
    b.error === false &&
    Array.isArray(b.results) &&
    b.results.length === job.expected &&
    b.results.every((x) => x === "none")
      ? "clear"
      : b.error === true
        ? "error"
        : "risk";
  const q = tx
    .db()
    .newQuery("UPDATE lemo_green_jobs SET state={:s},nonce='' WHERE ticket={:t} AND state='claimed'")
    .bind({ s: state, t: b.ticket })
    .execute();
  if (!q.rowsAffected()) throw new ApiError(409, "已处置");
  // 进程先审文字，再按序审图。只统计已返回的有效结果，跳过的图片不算已审。
  let completed = 0;
  if (Array.isArray(b.results) && b.results.length <= job.expected) {
    for (const result of b.results) {
      if (result !== "none" && result !== "manual") break;
      completed++;
      if (result === "manual") break;
    }
  }
  tx.db().newQuery("UPDATE lemo_green_usage SET completed={:completed} WHERE ticket={:ticket}")
    .bind({ completed, ticket: b.ticket }).execute();
  if (state === "clear") {
    const decide = manuscript(job.kind) ? api.decide : require(__hooks + "/_publicReview.js").decide;
    decide(
      tx,
      { kind: job.kind, id: r.id, updated: job.version, action: "approve", checked: true },
      "green",
      "阿里云逐项未检出风险",
    );
  } else
    api.log(
      tx,
      "green",
      "aiReview",
      job.kind + "/" + r.id,
      state === "error" ? "检测异常，转人工" : "存在风险，转人工",
      { state },
    );
  return { state };
}
module.exports = { claim, finish, image, summary, month, project, price };
