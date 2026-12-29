import { requireValue } from "./protocol.mjs";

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
  function like(subject, id, toggle) {
    requireValue(typeof toggle === "boolean");
    if (toggle && !q("DELETE FROM publication_likes WHERE public_id=? AND actor=?").run(id,subject).changes) {
      q("INSERT INTO publication_likes(public_id,actor) VALUES(?,?)").run(id,subject);
    }
    const row = q(`SELECT COUNT(*) AS likes,MAX(l.actor=?) AS liked
      FROM publication_likes l JOIN publication_grants g USING(public_id)
      WHERE l.public_id=? AND NOT EXISTS (
        SELECT 1 FROM blocks WHERE (actor IN (?,g.owner) AND peer=l.actor)
          OR (actor=l.actor AND peer IN (?,g.owner))
      )`).get(subject,id,subject,subject);
    return { liked:!!row.liked, likes:row.likes };
  }

  function interact(actor, path, { id, comment:entry, emoji, body, toggle }, authority) {
    const local = scope(actor,id,authority);
    if (path === "/v1/publication-like") return like(local.subject,id,toggle);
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

  // 仅内部按图文取未结举报，不返回举报人。本人删除或管理员下架后仍可核对并结案。
  function reports(actor, { id }, authority) {
    requireValue(actor.admin === true,403,"需要社区管理员权限");
    const local = scope(actor,id,authority);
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

  return { access, moderate, interact, reports };
}
