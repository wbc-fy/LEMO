import { readFileSync } from "node:fs";
import { openPublications } from "./publications.mjs";
import { publicationReview } from "./publication-review.mjs";
import { publicationVisibility } from "./publication-visibility.mjs";
import { DatabaseSync } from "node:sqlite";
import { Failure, isSubject, requireValue, textField } from "./protocol.mjs";
import { mailStore } from "./mail.mjs";
import { checkDiscussion, commentStore, discussionTarget } from "./comments.mjs";
import { publicationNotifications } from "./publication-notifications.mjs";
import { localComment, publicationDiscussion } from "./publication-discussion.mjs";

const unavailable = "内容不存在或已不可见";
const cannotContact = "暂时无法联系该用户";

function id(value) {
  requireValue(Number.isSafeInteger(value) && value > 0);
  return value;
}

function atomic(db, operation) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = operation();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

// 第 1 版限定每条评论必须挂论坛帖。事务中重建带此约束的表，同时保留原举报外键和编号。
function upgrade(db, schema) {
  db.exec(`ALTER TABLE reports RENAME TO reports_v1;
    ALTER TABLE entries RENAME TO entries_v1;
    DROP INDEX IF EXISTS entry_author;
    DROP INDEX IF EXISTS entry_feed;
    DROP INDEX IF EXISTS entry_thread;
    DROP INDEX IF EXISTS entry_inbox;
    DROP INDEX IF EXISTS report_pending;
    DROP INDEX IF EXISTS report_target;`);
  db.exec(schema);
  db.exec(`INSERT INTO entries(id,kind,author,created,title,body,parent,recipient,status)
    SELECT id,kind,author,created,title,body,parent,recipient,status FROM entries_v1;
    INSERT INTO reports(id,reporter,target,created,body,resolved)
    SELECT id,reporter,target,created,body,resolved FROM reports_v1;
    DROP TABLE reports_v1;
    DROP TABLE entries_v1;`);
}

export function communityStore(path, { reviewEvidence, publicationRemote } = {}) {
  const db = new DatabaseSync(path);
  try {
    db.exec("PRAGMA busy_timeout=1000; PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL");
    const version = db.prepare("PRAGMA user_version").get().user_version;
    if (version === 0 || version === 1) {
      if (version === 0 && db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' LIMIT 1").get()) {
        throw new Error("境外社区需要独立的空数据库");
      }
      const sql = readFileSync(new URL("./schema.sql", import.meta.url), "utf8");
      atomic(db, () => version === 1 ? upgrade(db, sql) : db.exec(sql));
    } else if (version !== 2) {
      throw new Error("不支持此社区数据库版本");
    }
    return operations(db, reviewEvidence, publicationRemote);
  } catch (error) {
    db.close();
    throw error;
  }
}

function operations(db, reviewEvidence, remote) {
  const { publication, media } = atomic(db, () => openPublications(db, remote, fn => atomic(db, fn)));
  const review = atomic(db, () => publicationReview(db, reviewEvidence));
  const visibility = atomic(db, () => publicationVisibility(db, media));
  // 只有服务端写死的 SQL 文本进入缓存，用户输入始终经占位符绑定。
  const statements = new Map();
  const q = (sql) => {
    if (!statements.has(sql)) statements.set(sql, db.prepare(sql));
    return statements.get(sql);
  };

  const join = q("INSERT OR IGNORE INTO members(subject) VALUES(?)");
  const peer = q("SELECT 1 FROM members WHERE subject=?");
  const item = q("SELECT * FROM entries WHERE id=? AND kind=?");
  const mail = mailStore(q);
  const notifications = publicationNotifications(db, visibility);
  const discussion = commentStore(q);
  const local = publicationDiscussion(q, visibility, discussion, decide, report);

  function blocks(subject) {
    return { blocked: q("SELECT peer FROM blocks WHERE actor=? LIMIT 200").all(subject).map(row => row.peer) };
  }

  function myReports(subject) {
    const rows = q(`SELECT r.id,e.kind,r.target,r.body,r.created,r.resolved
      FROM reports r JOIN entries e ON e.id=r.target WHERE r.reporter=? AND COALESCE(e.target_id,'') NOT GLOB '@*'
      ORDER BY r.id DESC LIMIT 100`)
      .all(subject);
    return { items: rows.map(row => ({ ...row, resolved: !!row.resolved })) };
  }

  function feed({ subject, admin }) {
    // 已下架内容不可见。用户可跟踪自己的待审稿，管理员优先获得待审帖子及含待审评论的帖子。
    const review = admin ? 1 : 0;
    const posts = admin ? q(`SELECT id,author,created,title,body,status FROM entries AS p
      WHERE kind='post' AND status IN ('published','pending')
      ORDER BY CASE WHEN status='pending' OR EXISTS (
        SELECT 1 FROM entries c WHERE c.parent=p.id AND c.status='pending'
      ) THEN 0 ELSE 1 END, id DESC LIMIT 30`).all() :
      q(`SELECT id,author,created,title,body,status FROM entries
      WHERE kind='post' AND (status='published' OR (status='pending' AND author=?))
      ORDER BY id DESC LIMIT 30`).all(subject);
    const comments = q(`SELECT id,author,created,body,status FROM entries WHERE parent=?
      AND (status='published' OR (status='pending' AND (author=? OR ?)))
      ORDER BY (status='pending') DESC, id DESC LIMIT 30`);
    for (const post of posts) post.comments = comments.all(post.id, subject, review).reverse();

    // 管理员的收件箱也只包含自己的会话。只有举报队列可查看被举报的那一条消息。
    const messages = mail.recent(subject);
    const reports = admin ? q(`SELECT r.id,e.kind,r.target,r.body,e.status,
      COALESCE(e.title || char(10),'') || e.body AS excerpt
      FROM reports r JOIN entries e ON e.id=r.target
      WHERE r.resolved=0 AND COALESCE(e.target_id,'') NOT GLOB '@*' ORDER BY r.id LIMIT 50`).all() : [];
    const pendingComments = admin ? discussion.pending() : [];
    return { posts, messages, ...blocks(subject), reports, pendingComments };
  }

  function send(kind, subject, data, now) {
    const body = textField(data.body, kind === "post" ? 2000 : 500);
    const title = kind === "post" ? textField(data.title, 80) : null;
    const parent = kind === "comment" ? id(data.postId) : null;
    if (kind === "comment") {
      requireValue(item.get(parent, "post")?.status === "published", 404, unavailable);
    }
    q(`INSERT INTO entries(kind,author,created,title,body,parent,status)
      VALUES(?,?,?,?,?,?,'pending')`).run(kind, subject, now, title, body, parent);
  }

  function block(subject, data) {
    requireValue(isSubject(data.subject) && data.subject !== subject && typeof data.blocked === "boolean");
    if (!data.blocked) {
      q("DELETE FROM blocks WHERE actor=? AND peer=?").run(subject, data.subject);
      return;
    }
    requireValue(peer.get(data.subject), 404, cannotContact);
    const size = q("SELECT COUNT(*) AS n FROM blocks WHERE actor=?").get(subject).n;
    requireValue(size < 200, 409, "黑名单已满");
    q("INSERT OR IGNORE INTO blocks(actor,peer) VALUES(?,?)").run(subject, data.subject);
  }

  function report(actor, data, now, localOnly = false) {
    const { subject } = actor;
    const row = item.get(id(data.target), data.kind);
    requireValue(row?.status === "published" && row.author !== subject && localComment(row) === localOnly, 404, unavailable);
    if (row.kind === "message") requireValue(row.recipient === subject && !row.hidden_recipient, 404, unavailable);
    if (row.target_kind) checkDiscussion(actor, row.target_kind, row.target_id, false, row.old_parent);
    else if (row.kind === "comment") {
      requireValue(item.get(row.parent, "post")?.status === "published", 404, unavailable);
    }
    q(`INSERT INTO reports(reporter,target,created,body) VALUES(?,?,?,?)
      ON CONFLICT(reporter,target) DO NOTHING`).run(subject, row.id, now, textField(data.body, 300));
  }

  // 先验票再从库中提取实际目标。审核和互动不能用客户端指定的其他公开对象代替。
  function context(path, actor, data) {
    const publishing = path === "/v1/moderate" && data.action === "publish";
    const engagement = path === "/v1/engagement" && Object.hasOwn(data, "comment");
    if (publishing) {
      requireValue(actor.admin, 403, "需要社区管理员权限");
      requireValue(data.kind === "post" || data.kind === "comment");
    } else if (!engagement && path !== "/v1/reactions" &&
        !(data.kind === "comment" && ["/v1/report", "/v1/remove"].includes(path))) return;
    if (!engagement && !publishing) requireValue(data.kind === "comment");
    const row = item.get(id(engagement ? data.comment : data.target), engagement ? "comment" : data.kind);
    requireValue(row && !localComment(row) && row.status !== "hidden", 404, unavailable);
    if (publishing) requireValue(row.status === "pending", 409, "该内容已审核");
    if (path === "/v1/remove" && row.author === actor.subject) return;
    if (engagement || path === "/v1/reactions") {
      requireValue(row.target_kind && row.status === "published", 404, unavailable);
      if (engagement) requireValue(data.target === row.target_id &&
        (data.kind === undefined || data.kind === row.target_kind), 404, unavailable);
    }
    if (!row.target_kind && !publishing) return;
    return {
      author: publishing ? row.author : undefined,
      discussion: row.target_kind ? discussionTarget({
        kind: row.target_kind, target: row.target_id, parent: row.old_parent,
      }) : undefined,
    };
  }

  function decide(actor, kind, target, action, now, localOnly = false) {
    const { subject, approvedAuthor } = actor;
    if (kind === "report") {
      requireValue(action === "resolve");
      const result = localOnly ? q(`UPDATE reports SET resolved=1 WHERE id=? AND resolved=0
        AND EXISTS (SELECT 1 FROM entries WHERE id=reports.target AND kind='comment'
          AND target_kind='post' AND target_id=? AND target_id GLOB '@*')`).run(target, actor.discussion.target)
        : q(`UPDATE reports SET resolved=1 WHERE id=? AND resolved=0
        AND NOT EXISTS (SELECT 1 FROM entries WHERE id=reports.target AND target_id GLOB '@*')`).run(target);
      requireValue(result.changes === 1, 404, unavailable);
    } else {
      const row = item.get(target, kind);
      requireValue(row && localComment(row) === localOnly && row.status !== "hidden", 404, unavailable);
      if (kind === "message") {
        requireValue(action === "hide" &&
          q("SELECT 1 FROM reports WHERE target=? AND resolved=0").get(target), 404, unavailable);
      }
      if (action === "publish") {
        // 验票期间可能发生撤回或并发处置，事务内再次核对作者和状态。
        requireValue(row.status === "pending", 409, "该内容已审核");
        requireValue(approvedAuthor === row.author, 403, "作者当前无法发布，请核对授权及账号状态");
        if (row.target_kind) {
          checkDiscussion(actor, row.target_kind, row.target_id, true, row.old_parent);
          if (row.parent) requireValue(item.get(row.parent, "comment")?.status === "published", 404, unavailable);
        } else if (kind === "comment") {
          requireValue(item.get(row.parent, "post")?.status === "published", 404, unavailable);
        }
      } else {
        requireValue(action === "hide" || action === "remove");
      }
      q("UPDATE entries SET status=? WHERE id=?").run(action === "publish" ? "published" : "hidden", target);
      if (row.target_kind && action !== "publish") {
        q("UPDATE entries SET status='hidden' WHERE parent=?").run(target);
      }
    }
    q("INSERT INTO decisions(actor,action,kind,target,created) VALUES(?,?,?,?,?)")
      .run(subject, action, kind, target, now);
  }

  function write(path, actor, data) {
    const { subject, admin } = actor;
    const now = Date.now();
    return atomic(db, () => {
      switch (path) {
        case "/v1/posts": return send("post", subject, data, now);
        case "/v1/comments": return send("comment", subject, data, now);
        case "/v1/messages": return mail.send(actor, data, now);
        case "/v1/mail/read": return mail.read(subject, data.peer);
        case "/v1/mail/hide": return mail.hide(subject, data.id);
        case "/v1/reply": return discussion.reply(actor, data, now);
        case "/v1/reactions": return discussion.react(actor, data);
        case "/v1/block": return block(subject, data);
      }
      requireValue(["post","comment","message","report"].includes(data.kind));
      const target = id(data.target);
      if (path === "/v1/report" && data.kind !== "report") return report(actor, data, now);
      if (path === "/v1/remove") {
        requireValue(["comment","post"].includes(data.kind), 404, unavailable);
        const row = item.get(target, data.kind);
        if (row?.author !== subject) {
          requireValue(row?.target_kind === "owned" && actor.discussion?.owner, 404, unavailable);
          checkDiscussion(actor, row.target_kind, row.target_id);
        }
        return decide(actor, data.kind, target, "remove", now);
      }
      if (path === "/v1/moderate") {
        requireValue(admin, 403, "需要社区管理员权限");
        requireValue(["publish","hide","resolve"].includes(data.action));
        return decide(actor, data.kind, target, data.action, now);
      }
      throw new Failure(400, "无效操作");
    }) ?? { ok: true };
  }

  return {
    register: (subject) => join.run(subject),
    authorizePublication: (actor, request, authority) => atomic(db, () => visibility.authorize(actor, request, authority)),
    revokePublication: (actor, request) => atomic(db, () => visibility.revoke(actor, request)),
    queryPublications: visibility.query,
    publicationDetail: visibility.detail,
    publicationImage: visibility.image,
    publicationNotifications: (actor, data, authority) => atomic(db, () => notifications(actor, data, authority)),
    publicationDiscussion: (actor, data, authority, reply) => atomic(db, () => local.access(actor, data, authority, reply)),
    publicationInteraction: (actor, path, data, authority) => atomic(db, () => local.interact(actor, path, data, authority)),
    publicationFlags: (actor, data, authority) => atomic(db, () => local.flags(actor, data, authority)),
    resolvePublicationFlag: (actor, data, authority) => atomic(db, () => local.resolveFlag(actor, data, authority)),
    publicationReports: (actor, data, authority) => atomic(db, () => local.reports(actor, data, authority)),
    moderatePublicationComment: (actor, data, authority) => atomic(db, () => local.moderate(actor, data, authority)),
    publication,
    startMediaCleanup: () => media?.start(),
    // 仅供进程内审核适配器使用，不能透传浏览器请求。
    publicationReview(actor, request) {
      const result = atomic(db, () => review(actor, request));
      if (result instanceof Failure) throw result;
      return result;
    },
    feed, write, context, blocks, reports: myReports,
    mail: mail.list, discuss: discussion.list, engagement: discussion.engagement, oldParents: discussion.oldParents,
    close() { media?.close(); db.close(); },
  };
}
