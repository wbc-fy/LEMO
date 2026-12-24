// 不记录请求体、核验密码、会话或导出内容。清单必须逐项声明范围、归属列及可读字段。
const sources = {
  cabinet: [
    "owned_models",
    "ownerId",
    [
      "modelName",
      "brand",
      "status",
      "price",
      "note",
      "craftNote",
      "isPublic",
      "addedAt",
    ],
  ],
  virtual: [
    "virtual_collectibles",
    "ownerId",
    ["modelName", "mode", "completedAt", "isPublic"],
  ],
  collections: [
    "collection_sets",
    "ownerId",
    ["title", "subtitle", "isPublic", "updatedAt"],
  ],
  interactions: ["user_interactions", "ownerId", ["postId", "kind", "created"]],
  posts: ["posts", "authorId", ["title", "excerpt", "status", "created"]],
  comments: ["comments", "authorId", ["text", "time"]],
};
const scopes = ["profile", ...Object.keys(sources), "other"];
const closed = ["completed", "declined", "withdrawn"];
function field(value) {
  const text = typeof value === "string" ? value.trim() : "";
  if (
    text.length < 4 ||
    text.length > 500 ||
    /[\u0000-\u0008\u000b-\u001f]|\d{11}|[\w.+-]+@[\w.-]+\.[a-z]+|https?:\/\//i.test(
      text,
    )
  )
    throw new BadRequestError(
      "请填写 4 至 500 字，勿提交完整联系方式、证件号码或链接",
    );
  return text;
}
function pick(record, keys) {
  const data = { id: record.id };
  for (const key of keys) data[key] = record.get(key);
  return data;
}
function snapshot(app, me, b) {
  const scope = b.scope;
  if (scope === "profile") {
    const profile = pick(me, [
      "handle",
      "name",
      "bio",
      "gender",
      "region",
      "email",
      "created",
    ]);
    profile.phoneBound = require(__hooks + "/_phoneGate.js").bound(me);
    return { scope, records: [profile], next: "" };
  }
  if (
    typeof scope !== "string" ||
    !Object.prototype.hasOwnProperty.call(sources, scope)
  )
    throw new BadRequestError("请选择可查阅的数据");
  const cursor = b.cursor === undefined ? "" : b.cursor;
  if (typeof cursor !== "string" || !/^(?:[a-zA-Z0-9]{15})?$/.test(cursor))
    throw new BadRequestError();
  const [table, owner, keys] = sources[scope];
  const rows = app.findRecordsByFilter(
    table,
    owner + "={:owner} && id>{:cursor}",
    "id",
    51,
    0,
    { owner: me.id, cursor },
  );
  const records = rows.slice(0, 50).map((r) => pick(r, keys));
  return { scope, records, next: rows.length > 50 ? records[49].id : "" };
}
function list(app, me, b, admin) {
  const page = b.page ?? 0;
  if (!Number.isSafeInteger(page) || page < 0 || page > 100000)
    throw new BadRequestError();
  const items = arrayOf(
    new DynamicModel({
      id: "",
      owner: "",
      kind: "",
      scope: "",
      status: "",
      revision: 0,
      created: 0,
      updated: 0,
    }),
  );
  const filter = admin
    ? (b.closed ? "status IN" : "status NOT IN") +
      " ('completed','declined','withdrawn')"
    : "owner={:owner}";
  const order = admin && !b.closed ? "created,id" : "updated DESC,id";
  const params = { offset: page * 8 };
  if (!admin) params.owner = me.id;
  app
    .db()
    .newQuery(
      "SELECT * FROM lemo_privacy_requests WHERE " +
        filter +
        " ORDER BY " +
        order +
        " LIMIT 9 OFFSET {:offset}",
    )
    .bind(params)
    .all(items);
  return {
    page,
    more: items.length > 8,
    items: Array.from(items)
      .slice(0, 8)
      .map((item) => {
        const events = arrayOf(
          new DynamicModel(
            admin
              ? { actor: "", action: "", message: "", internal: "", created: 0 }
              : { action: "", message: "", created: 0 },
          ),
        );
        app
          .db()
          .newQuery(
            "SELECT action,message,created" +
              (admin ? ",actor,internal" : "") +
              " FROM lemo_privacy_events WHERE ticket={:id} ORDER BY revision",
          )
          .bind({ id: item.id })
          .all(events);
        return { item, events };
      }),
  };
}
function record(tx, me, b, admin) {
  const now = Date.now(),
    action = b.action;
  let id,
    revision,
    message,
    internal = "";
  if (!admin && action === "submit") {
    if (
      !["access", "copy", "export", "correct", "delete"].includes(b.kind) ||
      !scopes.includes(b.scope)
    )
      throw new BadRequestError("申请类型或范围无效");
    if (b.kind === "delete" && b.confirm !== "申请删除")
      throw new BadRequestError("请确认申请删除");
    message = field(b.message);
    id = $security.randomString(15);
    revision = 0;
    const write = tx
      .db()
      .newQuery(
        `INSERT INTO lemo_privacy_requests(id,owner,kind,scope,status,revision,created,updated)
      VALUES({:id},{:owner},{:kind},{:scope},'pending',0,{:now},{:now}) ON CONFLICT DO NOTHING`,
      )
      .bind({ id, owner: me.id, kind: b.kind, scope: b.scope, now })
      .execute();
    if (!write.rowsAffected())
      throw new ApiError(409, "已有同类申请，请先查看进度");
  } else {
    if (
      typeof b.id !== "string" ||
      !/^[a-zA-Z0-9]{15}$/.test(b.id) ||
      !Number.isSafeInteger(b.revision)
    )
      throw new BadRequestError();
    id = b.id;
    const rows = arrayOf(
      new DynamicModel({ owner: "", status: "", revision: 0 }),
    );
    tx.db()
      .newQuery(
        "SELECT owner,status,revision FROM lemo_privacy_requests WHERE id={:id}",
      )
      .bind({ id })
      .all(rows);
    const row = rows[0];
    if (!row || (!admin && row.owner !== me.id)) throw new NotFoundError();
    if (closed.includes(row.status) || row.revision !== b.revision)
      throw new ApiError(409, "申请已更新，请刷新");
    revision = row.revision + 1;
    let status;
    if (admin) {
      if (row.owner === me.id) throw new ForbiddenError("不能处理自己的申请");
      const allowed =
        row.status === "pending"
          ? ["reviewing"]
          : row.status === "reviewing"
            ? ["supplement", "completed", "declined"]
            : [];
      if (!allowed.includes(action))
        throw new BadRequestError("请按受理、核查、反馈的顺序操作");
      if (action === "completed" && b.executed !== true)
        throw new BadRequestError("请先核实实际办理结果");
      message = field(b.message);
      internal = field(b.internal);
      status = action;
    } else if (action === "withdraw") {
      status = "withdrawn";
      message = "本人撤回申请";
    } else if (row.status === "supplement" && action === "respond") {
      status = "reviewing";
      message = field(b.message);
    } else throw new BadRequestError("该操作不可用");
    const result = tx
      .db()
      .newQuery(
        `UPDATE lemo_privacy_requests SET status={:status},revision={:revision},
      updated={:now} WHERE id={:id} AND revision={:prior}`,
      )
      .bind({ status, revision, now, id, prior: b.revision })
      .execute();
    if (!result.rowsAffected()) throw new ApiError(409, "请刷新后重试");
  }
  tx.db()
    .newQuery(
      `INSERT INTO lemo_privacy_events(ticket,revision,actor,action,message,internal,created)
    VALUES({:id},{:revision},{:actor},{:action},{:message},{:internal},{:now})`,
    )
    .bind({ id, revision, actor: me.id, action, message, internal, now })
    .execute();
  return { id, revision };
}
function handle(e, admin) {
  const b = e.requestInfo().body || {};
  if (!b || b.accountId !== e.auth.id)
    throw new ForbiddenError("账号已切换，请刷新");
  const bucket = (key, seconds, fallback) => ({
    bucket: "privacy:" + key,
    windowSeconds: seconds,
    limitEnv: "LEMO_PRIVACY_LIMIT_" + key.split(":")[0],
    fallback,
    message: "操作频繁，请稍后重试",
  });
  const limits = require(__hooks + "/_ratecounters.js");
  limits.enforce(e, [
    bucket("AUTH:" + e.auth.id, 300, 25),
    bucket("IP:" + $security.sha256(e.realIP()), 300, 120),
  ]);
  const me = e.app.findRecordById("users", e.auth.id);
  if (
    me.getBool("isBanned") ||
    (admin && !me.getBool("isAdmin")) ||
    me.getString("email").toLowerCase() === "demo@lemo.local"
  )
    throw new ForbiddenError();
  if (
    typeof b.password !== "string" ||
    !b.password ||
    b.password.length > 256 ||
    !me.validatePassword(b.password)
  )
    throw new ForbiddenError("请核对当前账号密码");
  if (!admin && b.action === "snapshot") return snapshot(e.app, me, b);
  if (b.action !== "list") {
    if (!admin) limits.enforce(e, [bucket("WRITE:" + me.id, 3600, 20)]);
    e.app.runInTransaction((tx) => {
      const fresh = tx.findRecordById("users", me.id);
      if (
        fresh.getBool("isBanned") ||
        (admin && !fresh.getBool("isAdmin")) ||
        fresh.getString("updated") !== me.getString("updated")
      )
        throw new ForbiddenError("账号已变化，请重试");
      record(tx, fresh, b, admin);
    });
  }
  return list(
    e.app,
    me,
    {
      page: b.action === "list" ? b.page : 0,
      closed: admin && b.closed === true,
    },
    admin,
  );
}
function cleanup(app, now) {
  app
    .db()
    .newQuery(
      "DELETE FROM lemo_privacy_requests WHERE status IN ('completed','declined','withdrawn') AND updated < {:cutoff}",
    )
    .bind({ cutoff: now - 200 * 86400000 })
    .execute();
}
module.exports = { handle, cleanup };
