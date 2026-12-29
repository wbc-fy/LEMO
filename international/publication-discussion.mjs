import { requireValue, textField } from "./protocol.mjs";

const unavailable = "内容不存在或已不可见";

// @ 不属于旧接口的目标字符集。复用 entries 的全局编号，旧接口按编号回查也必须先隔离。
export function localComment(row) {
  return row?.target_id?.startsWith("@") === true;
}

export function publicationDiscussion(q, visibility, discussion, decide, report) {
  // 评论 reactions 的外键只接受 entries.id。图文绑定本次展示授权，撤稿重投不继承旧赞。
  q(`CREATE TABLE IF NOT EXISTS publication_likes (
    public_id TEXT NOT NULL REFERENCES publication_grants(public_id) ON DELETE CASCADE,
    actor TEXT NOT NULL REFERENCES members(subject),
    PRIMARY KEY(public_id, actor)
  ) STRICT`).run();
  // 旧举报只指向 entries。帖子举报独立绑定本次公开号，编号不复用以便审计。
  q(`CREATE TABLE IF NOT EXISTS publication_flags (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    public_id TEXT NOT NULL REFERENCES publication_grants(public_id) ON DELETE CASCADE,
    reporter TEXT NOT NULL REFERENCES members(subject),
    created INTEGER NOT NULL, body TEXT NOT NULL,
    resolved INTEGER NOT NULL DEFAULT 0 CHECK(resolved IN (0,1)),
    UNIQUE(public_id,reporter)
  ) STRICT`).run();
  q("CREATE INDEX IF NOT EXISTS publication_flags_queue ON publication_flags(public_id,resolved,id)").run();
  const blocked = q("SELECT 1 FROM blocks WHERE (actor=? AND peer=?) OR (actor=? AND peer=?)");
  const comment = q("SELECT * FROM entries WHERE id=? AND kind='comment' AND target_kind='post' AND target_id=?");

  function scope(actor, id, authority) {
    visibility.detail(actor,id,authority);
    return { ...actor, admin:actor.admin === true, discussion:{
      kind:"post", target:"@" + id, visible:true, closed:false, validParents:[],
    } };
  }

  function checkPeers(subject, target, parent, replyTo) {
    const peers = [];
    if (parent) {
      const root = comment.get(Number(parent),target);
      requireValue(root?.status === "published" && !root.parent,404,unavailable);
      peers.push(root.author);
    }
    if (replyTo) peers.push(replyTo);
    for (const peer of peers) requireValue(!blocked.get(subject,peer,peer,subject),404,unavailable);
  }

  function access(actor, request, authority, reply) {
    const { id, page, perPage, parent, replyTo, body } = request;
    const local = scope(actor,id,authority);
    const { kind, target } = local.discussion;
    if (!reply) {
      requireValue(Number.isInteger(perPage) && perPage >= 1 && perPage <= 50);
      return discussion.list(local,{ kind,target,page,perPage });
    }
    requireValue(typeof parent === "string" && (parent === "" ||
      (/^[1-9][0-9]*$/.test(parent) && Number.isSafeInteger(Number(parent)))) && typeof replyTo === "string");
    checkPeers(actor.subject,target,parent,replyTo);
    return discussion.reply(local,{ kind,target,parent,replyTo,body },Date.now());
  }

  // 在同一互动事务内切换并读取。只返回当前账号的选择和可见总数。
  function selection(subject, id, toggle, favorite) {
    requireValue(typeof toggle === "boolean");
    const table = favorite ? "publication_favorites" : "publication_likes";
    if (toggle && !q(`DELETE FROM ${table} WHERE public_id=? AND actor=?`).run(id,subject).changes) {
      q(`INSERT INTO ${table}(public_id,actor) VALUES(?,?)`).run(id,subject);
    }
    const row = q(`SELECT COUNT(*) AS total,MAX(l.actor=?) AS mine
      FROM ${table} l JOIN publication_grants g USING(public_id)
      WHERE l.public_id=? AND NOT EXISTS (
        SELECT 1 FROM blocks WHERE (actor IN (?,g.owner) AND peer=l.actor)
          OR (actor=l.actor AND peer IN (?,g.owner))
      )`).get(subject,id,subject,subject);
    return favorite ? { favorited:!!row.mine, favorites:row.total } : { liked:!!row.mine, likes:row.total };
  }

  function interact(actor, path, data, authority) {
    if (path === "/v1/publication-favorites") return visibility.favorites(actor,data,authority);
    const { id, comment:entry, emoji, body, toggle } = data;
    const local = scope(actor,id,authority);
    if (path === "/v1/publication-like" || path === "/v1/publication-favorite")
      return selection(local.subject,id,toggle,path === "/v1/publication-favorite");
    if (path === "/v1/publication-flag") {
      const grant = q("SELECT owner FROM publication_grants WHERE public_id=?").get(id);
      requireValue(grant && grant.owner !== local.subject,404,unavailable);
      const inserted = q(`INSERT INTO publication_flags(public_id,reporter,created,body) VALUES(?,?,?,?)
        ON CONFLICT(public_id,reporter) DO NOTHING`).run(id,local.subject,Date.now(),textField(body,300));
      return { ok:true, created:inserted.changes === 1 };
    }
    const { target } = local.discussion;
    const aggregate = path === "/v1/publication-engagement";
    if (aggregate && entry === null) return discussion.engagement(local,{ target });
    requireValue(Number.isSafeInteger(entry) && entry > 0);
    const row = comment.get(entry,target);
    requireValue(row && row.status !== "hidden",404,unavailable);
    if (path === "/v1/publication-remove") {
      // 允许撤下自己的待审或公开评论，即使已经屏蔽了楼主。
      requireValue(row.author === actor.subject,404,unavailable);
      decide(local,"comment",entry,"remove",Date.now(),true);
      return { ok:true };
    }
    requireValue(row.status === "published" && !blocked.get(actor.subject,row.author,row.author,actor.subject),404,unavailable);
    checkPeers(actor.subject,target,row.parent,row.reply_to);
    if (aggregate) return discussion.engagement(local,{ target,comment:entry });
    if (path === "/v1/publication-reaction") return discussion.react(local,{ kind:"comment",target:entry,emoji });
    requireValue(path === "/v1/publication-report");
    report(local,{ kind:"comment",target:entry,body },Date.now(),true);
    return { ok:true };
  }

  // 仅供进程内治理调用。查件和结案都重验图文权限，不向管理端披露举报人。
  function checkAdmin(actor, id, authority) {
    requireValue(actor.admin === true,403,"需要社区管理员权限");
    return scope(actor,id,authority);
  }

  function flags(actor, { id }, authority) {
    checkAdmin(actor,id,authority);
    const items = q(`SELECT id,body,created FROM publication_flags
      WHERE public_id=? AND resolved=0 ORDER BY id LIMIT 50`).all(id);
    return { items };
  }

  function resolveFlag(actor, { id, target }, authority) {
    checkAdmin(actor,id,authority);
    requireValue(Number.isSafeInteger(target) && target > 0);
    const result = q("UPDATE publication_flags SET resolved=1 WHERE public_id=? AND id=? AND resolved=0")
      .run(id,target);
    requireValue(result.changes === 1,404,unavailable);
    q("INSERT INTO decisions(actor,action,kind,target,created) VALUES(?,'resolve','publication_flag',?,?)")
      .run(actor.subject,target,Date.now());
    return { ok:true };
  }

  // 仅内部按图文取未结举报，不返回举报人。本人删除或管理员下架后仍可核对并结案。
  function reports(actor, { id }, authority) {
    const local = checkAdmin(actor,id,authority);
    const items = q(`SELECT r.id,r.target,r.body,r.created,e.status,e.body AS excerpt
      FROM reports r JOIN entries e ON e.id=r.target
      WHERE e.kind='comment' AND e.target_kind='post' AND e.target_id=? AND r.resolved=0
      ORDER BY r.id LIMIT 50`).all(local.discussion.target);
    return { items };
  }

  // 仅内部审核调用，不把国际图文或评论交给原站审批。沿用原决策审计和下架级联。
  function moderate(actor, { id, target, action }, authority) {
    requireValue(actor.admin === true,403,"需要社区管理员权限");
    requireValue(Number.isSafeInteger(target) && target > 0 && ["publish","hide","resolve"].includes(action));
    const local = scope(actor,id,authority);
    if (action === "resolve") return decide(local,"report",target,action,Date.now(),true);
    const row = comment.get(target,local.discussion.target);
    requireValue(row,404,unavailable);
    if (action === "publish") {
      const author = authority.author(row.author);
      requireValue(author?.subject === row.author && author.eligible === true && author.paused === false,403,unavailable);
      scope(author,id,authority);
      checkPeers(row.author,row.target_id,row.parent,row.reply_to);
      discussion.checkReplyTo(row.target_kind,row.target_id,row.reply_to,row.parent,null);
      local.approvedAuthor = row.author;
    }
    decide(local,"comment",target,action,Date.now(),true);
  }

  return { access, moderate, interact, reports, flags, resolveFlag };
}
