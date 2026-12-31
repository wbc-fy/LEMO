import { isSubject, requireValue, textField } from "./protocol.mjs";

const unavailable = "内容不存在或已不可见";
const columns = `id,author,body,created,status,
  COALESCE(CAST(parent AS TEXT),old_parent,'') AS parent,COALESCE(reply_to,'') AS replyTo`;
const visible = `target_kind=? AND target_id=? AND
  (status='published' OR (status='pending' AND (author=? OR ?)))`;
const parentVisible = "(old_parent IS NULL OR old_parent IN (SELECT value FROM json_each(?)))";
// 评论列表和互动聚合共用同一组双向屏蔽条件，均在排序和截断之前过滤。
const blocked = `blocked(subject) AS MATERIALIZED (
  SELECT peer FROM blocks WHERE actor=? UNION SELECT actor FROM blocks WHERE peer=?
)`;
const localVisible = ` AND author NOT IN blocked AND (reply_to IS NULL OR reply_to NOT IN blocked)
  AND (parent IS NULL OR EXISTS (SELECT 1 FROM entries root WHERE root.id=entries.parent
    AND root.target_id=entries.target_id AND root.status='published' AND root.author NOT IN blocked))`;
const oldId = /^old_[a-zA-Z0-9_.-]{1,160}$/;

export function discussionTarget({ kind, target, parent }) {
  // 变更旧目标类型或把公开号伪装成旧楼层，也不能把国际图文编号送到原站。
  const reserved = /^(?:old_)?pub_[a-f0-9]{32}$/;
  requireValue(![target,parent].some(value => typeof value === "string" && reserved.test(value)),404,unavailable);
  requireValue(["post", "mod_part", "kit", "owned"].includes(kind) &&
    typeof target === "string" && /^[a-zA-Z0-9_.-]{1,160}$/.test(target));
  // 旧讨论会把目标交给原站验权。国际图文有独立授权，不能走这条路径。
  requireValue(kind !== "post" || !/^(pub_|intl_)/.test(target), 404, unavailable);
  if (typeof parent === "string" && oldId.test(parent)) return { kind, target, oldParents: [parent] };
  return { kind, target };
}

// 访问条件来自签发端对同一条目实际目标的判定。关留言不影响阅读已有内容。
export function checkDiscussion(actor, kind, target, posting = false, oldParent = null) {
  const scope = actor.discussion;
  requireValue(scope && scope.kind === kind && scope.target === target && scope.visible, 404, unavailable);
  if (oldParent) requireValue(scope.validParents.includes(oldParent), 404, unavailable);
  if (posting) requireValue(!scope.closed, 403, "已关闭留言");
}

export function commentStore(q) {
  // 不把旧楼层正文送到境外。只逐批核对本次可见评论引用的旧楼层编号。
  function oldParents(actor, { kind, target }, after) {
    checkDiscussion(actor, kind, target);
    return q(`SELECT DISTINCT old_parent FROM entries WHERE ${visible} AND old_parent>?
      ORDER BY old_parent LIMIT 200`).all(kind, target, actor.subject, Number(actor.admin), after)
      .map(row => row.old_parent);
  }

  function list(actor, { kind, target, page, perPage }) {
    checkDiscussion(actor, kind, target);
    requireValue(Number.isSafeInteger(page) && page >= 1 && page <= 1000000 &&
      Number.isSafeInteger(perPage) && perPage >= 1 && perPage <= 200);
    const params = [kind, target, actor.subject, Number(actor.admin), JSON.stringify(actor.discussion.validParents)];
    // 国际图文不依赖原站楼层。先排除双向屏蔽涉及的作者、主楼及回复对象，再统计和分页。
    let where = `${visible} AND ${parentVisible}`;
    let prefix = "";
    if (target.startsWith("@")) {
      prefix = `WITH ${blocked} `;
      where += localVisible;
      params.unshift(actor.subject,actor.subject);
    }
    const totalItems = q(`${prefix}SELECT COUNT(*) AS n FROM entries WHERE ${where}`).get(...params).n;
    const items = q(`${prefix}SELECT ${columns} FROM entries WHERE ${where} ORDER BY id DESC LIMIT ? OFFSET ?`)
      .all(...params, perPage, (page - 1) * perPage);
    return { items, totalItems };
  }

  function pending() {
    return q(`SELECT ${columns},target_kind AS kind,target_id AS target FROM entries
      WHERE target_kind IS NOT NULL AND target_id NOT GLOB '@*' AND status='pending' ORDER BY id LIMIT 50`).all();
  }

  function checkReplyTo(kind, target, replyTo, root, old) {
    if (!replyTo) return;
    // 楼中楼只允许回复同一楼层中已经公开的作者。
    requireValue(q(`SELECT 1 FROM entries WHERE target_kind=? AND target_id=? AND author=?
      AND status='published' AND (id=? OR parent=? OR old_parent=?) LIMIT 1`)
      .get(kind, target, replyTo, root, root, old), 404, unavailable);
  }

  function reply(actor, { kind, target, parent, replyTo, body }, now) {
    checkDiscussion(actor, kind, target, true);
    requireValue(replyTo === "" || isSubject(replyTo));
    let root = null;
    let old = null;
    if (parent === "") {
      requireValue(replyTo === "");
    } else if (typeof parent === "string" && oldId.test(parent)) {
      // 旧楼层仍由国内服务管理，仅保存引用，不能据此指定任何国内账号。
      old = parent;
      checkDiscussion(actor, kind, target, true, old);
    } else {
      root = typeof parent === "string" && /^[1-9][0-9]*$/.test(parent) ? Number(parent) : parent;
      requireValue(Number.isSafeInteger(root) && root > 0);
      requireValue(q(`SELECT 1 FROM entries WHERE id=? AND target_kind=? AND target_id=?
        AND status='published' AND parent IS NULL AND old_parent IS NULL`).get(root, kind, target),
      404, unavailable);
    }
    checkReplyTo(kind,target,replyTo,root,old);
    const result = q(`INSERT INTO entries(kind,author,created,body,status,target_kind,target_id,parent,old_parent,reply_to)
      VALUES('comment',?,?,?,'pending',?,?,?,?,?)`)
      .run(actor.subject, now, textField(body, 500), kind, target, root, old, replyTo || null);
    return { id: result.lastInsertRowid };
  }

  function react(actor, { kind, target, emoji }) {
    requireValue(kind === "comment" && ["", "❤️", "😂", "👍", "😮", "😢"].includes(emoji));
    const row = q(`SELECT target_kind,target_id,old_parent FROM entries WHERE id=? AND status='published'`).get(target);
    requireValue(row?.target_kind, 404, unavailable);
    checkDiscussion(actor, row.target_kind, row.target_id, true, row.old_parent);
    const params = [target, actor.subject, emoji];
    if (q("DELETE FROM reactions WHERE entry=? AND actor=? AND emoji=?").run(...params).changes) {
      return { active: false };
    }
    q("INSERT INTO reactions(entry,actor,emoji) VALUES(?,?,?)").run(...params);
    return { active: true };
  }

  function engagement(actor, { target, comment }) {
    const kind = actor.discussion?.kind;
    checkDiscussion(actor, kind, target);
    // 只返回计数和本人的选择，单次聚合上限为最近 1000 条公开评论。
    const local = target.startsWith("@");
    const params = [kind, target, JSON.stringify(actor.discussion.validParents), comment ?? null, comment ?? null, actor.subject];
    if (local) params.unshift(actor.subject,actor.subject);
    const rows = q(`WITH ${local ? blocked + "," : ""} selected AS (
      SELECT id FROM entries WHERE target_kind=? AND target_id=? AND status='published' AND ${parentVisible}
      AND (? IS NULL OR id=?) ${local ? localVisible : ""}
      ORDER BY id DESC LIMIT 1000
    ) SELECT r.entry,r.emoji,COUNT(*) AS total,MAX(r.actor=?) AS mine
      FROM selected s JOIN reactions r ON r.entry=s.id
      ${local ? "WHERE r.actor NOT IN blocked" : ""} GROUP BY r.entry,r.emoji`).all(...params);
    const items = {};
    for (const row of rows) {
      const cell = items[row.entry] ??= { likes: 0, liked: false, reactions: {}, mine: {} };
      if (row.emoji === "") {
        cell.likes = row.total;
        cell.liked = !!row.mine;
      } else {
        cell.reactions[row.emoji] = row.total;
        if (row.mine) cell.mine[row.emoji] = true;
      }
    }
    return { items };
  }

  return { list, pending, reply, react, engagement, oldParents, checkReplyTo };
}
