import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { Failure, isSubject, requireValue, textField } from "./protocol.mjs";

const unavailable = "内容不存在或已不可见";
const cannotContact = "暂时无法联系该用户";
const frequent = "操作过于频繁，请稍后再试";

function id(value) {
  requireValue(Number.isSafeInteger(value) && value > 0);
  return value;
}

function atomic(db, operation) {
  db.exec("BEGIN IMMEDIATE");
  try {
    operation();
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function communityStore(path) {
  const db = new DatabaseSync(path);
  try {
    db.exec("PRAGMA busy_timeout=1000; PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL");
    const version = db.prepare("PRAGMA user_version").get().user_version;
    if (version === 0) {
      if (db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' LIMIT 1").get()) {
        throw new Error("境外社区需要独立的空数据库");
      }
      const sql = readFileSync(new URL("./schema.sql", import.meta.url), "utf8");
      atomic(db, () => db.exec(sql));
    } else if (version !== 1) {
      throw new Error("不支持此社区数据库版本");
    }
    return operations(db);
  } catch (error) {
    db.close();
    throw error;
  }
}

function operations(db) {
  // 只有服务端写死的 SQL 文本进入缓存，用户输入始终经占位符绑定。
  const statements = new Map();
  const q = (sql) => {
    if (!statements.has(sql)) statements.set(sql, db.prepare(sql));
    return statements.get(sql);
  };

  const join = q("INSERT OR IGNORE INTO members(subject) VALUES(?)");
  const peer = q("SELECT 1 FROM members WHERE subject=?");
  const blocked = q(`SELECT 1 FROM blocks WHERE
    (actor=? AND peer=?) OR (actor=? AND peer=?) LIMIT 1`);
  const item = q("SELECT * FROM entries WHERE id=? AND kind=?");
  const insert = q(`INSERT INTO entries(kind,author,created,title,body,parent,recipient,status)
    VALUES(?,?,?,?,?,?,?,?)`);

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
    const messages = q(`SELECT id,author,recipient,created,body FROM entries
      WHERE kind='message' AND status='published' AND (recipient=? OR author=?)
      ORDER BY id DESC LIMIT 80`).all(subject, subject).reverse();
    const reports = admin ? q(`SELECT r.id,e.kind,r.target,r.body,e.status,
      COALESCE(e.title || char(10),'') || e.body AS excerpt
      FROM reports r JOIN entries e ON e.id=r.target
      WHERE r.resolved=0 ORDER BY r.id LIMIT 50`).all() : [];
    const blockedList = q("SELECT peer FROM blocks WHERE actor=? LIMIT 200").all(subject);
    return { posts, messages, blocked: blockedList.map(row => row.peer), reports };
  }

  function send(kind, subject, data, now) {
    const body = textField(data.body, kind === "post" ? 2000 : 500);
    const title = kind === "post" ? textField(data.title, 80) : null;
    const parent = kind === "comment" ? id(data.postId) : null;
    const recipient = kind === "message" ? data.recipient : null;
    if (kind === "comment") {
      requireValue(item.get(parent, "post")?.status === "published", 404, unavailable);
    }
    if (kind === "message") {
      requireValue(isSubject(recipient) && recipient !== subject && peer.get(recipient) &&
        !blocked.get(subject, recipient, recipient, subject), 403, cannotContact);
      // 陌生人单向联系限额，收件人主动答复后仍受全局限频。
      const count = q(`SELECT COUNT(*) AS n FROM entries
        WHERE author=? AND recipient=? AND created>?`).get(subject, recipient, now - 3600000);
      if (count.n >= 3) {
        requireValue(q(`SELECT 1 FROM entries WHERE author=? AND recipient=?
          AND status='published' LIMIT 1`).get(recipient, subject), 429, frequent);
      }
    }
    insert.run(kind, subject, now, title, body, parent, recipient,
      kind === "message" ? "published" : "pending");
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

  function report(subject, data, now) {
    const row = item.get(id(data.target), data.kind);
    requireValue(row?.status === "published" && row.author !== subject, 404, unavailable);
    if (row.kind === "message") requireValue(row.recipient === subject, 404, unavailable);
    if (row.kind === "comment") {
      requireValue(item.get(row.parent, "post")?.status === "published", 404, unavailable);
    }
    q(`INSERT INTO reports(reporter,target,created,body) VALUES(?,?,?,?)
      ON CONFLICT(reporter,target) DO NOTHING`).run(subject, row.id, now, textField(data.body, 300));
  }

  function pendingAuthor({ kind, target }) {
    requireValue(kind === "post" || kind === "comment");
    const row = item.get(id(target), kind);
    requireValue(row && row.status !== "hidden", 404, unavailable);
    requireValue(row.status === "pending", 409, "该内容已审核");
    return row.author;
  }

  function decide(subject, kind, target, action, now, approvedAuthor) {
    if (kind === "report") {
      requireValue(action === "resolve");
      const result = q("UPDATE reports SET resolved=1 WHERE id=? AND resolved=0").run(target);
      requireValue(result.changes === 1, 404, unavailable);
    } else {
      const row = item.get(target, kind);
      requireValue(row && row.status !== "hidden", 404, unavailable);
      if (kind === "message") {
        requireValue(action === "hide" &&
          q("SELECT 1 FROM reports WHERE target=? AND resolved=0").get(target), 404, unavailable);
      }
      if (action === "publish") {
        // 验票期间可能发生撤回或并发处置，事务内再次核对作者和状态。
        requireValue(row.status === "pending", 409, "该内容已审核");
        requireValue(approvedAuthor === row.author, 403, "作者当前无法发布，请核对授权及账号状态");
        if (kind === "comment") {
          requireValue(item.get(row.parent, "post")?.status === "published", 404, unavailable);
        }
      } else {
        requireValue(action === "hide" || action === "remove");
      }
      q("UPDATE entries SET status=? WHERE id=?").run(action === "publish" ? "published" : "hidden", target);
    }
    q("INSERT INTO decisions(actor,action,kind,target,created) VALUES(?,?,?,?,?)")
      .run(subject, action, kind, target, now);
  }

  function write(path, { subject, admin, allowed, approvedAuthor }, data) {
    const now = Date.now();
    atomic(db, () => {
      switch (path) {
        case "/v1/posts": return send("post", subject, data, now);
        case "/v1/comments": return send("comment", subject, data, now);
        case "/v1/messages":
          // 曾经进入过社区不代表当前仍有资格接收消息。
          requireValue(allowed === true, 403, cannotContact);
          return send("message", subject, data, now);
        case "/v1/block": return block(subject, data);
      }
      requireValue(["post","comment","message","report"].includes(data.kind));
      const target = id(data.target);
      if (path === "/v1/report" && data.kind !== "report") return report(subject, data, now);
      if (path === "/v1/remove") {
        requireValue(["comment","post"].includes(data.kind) &&
          item.get(target, data.kind)?.author === subject, 404, unavailable);
        return decide(subject, data.kind, target, "remove", now);
      }
      if (path === "/v1/moderate") {
        requireValue(admin, 403, "需要社区管理员权限");
        requireValue(["publish","hide","resolve"].includes(data.action));
        return decide(subject, data.kind, target, data.action, now, approvedAuthor);
      }
      throw new Failure(400, "无效操作");
    });
    return { ok: true };
  }

  return {
    register: (subject) => join.run(subject),
    feed, write, pendingAuthor,
    close: () => db.close(),
  };
}
