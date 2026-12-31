import { isSubject, requireValue, textField } from "./protocol.mjs";

const cannotContact = "暂时无法联系该用户";
const unavailable = "消息不存在或已不可见";
const visible = `kind='message' AND status='published' AND
  ((author=? AND hidden_sender=0) OR (recipient=? AND hidden_recipient=0))`;

function messageId(value) {
  const id = typeof value === "string" && /^[1-9][0-9]*$/.test(value) ? Number(value) : value;
  requireValue(Number.isSafeInteger(id) && id > 0);
  return id;
}

export function mailStore(q) {
  function recent(subject) {
    return q(`SELECT id,author,recipient,created,body FROM entries WHERE ${visible}
      ORDER BY id DESC LIMIT 80`).all(subject, subject).reverse();
  }

  function list(subject, { peer, before }) {
    requireValue(peer === "" || (isSubject(peer) && peer !== subject));
    const cursor = before === "" ? Number.MAX_SAFE_INTEGER : messageId(before);
    const unread = q(`SELECT COUNT(*) AS n FROM entries WHERE recipient=? AND status='published'
      AND hidden_recipient=0 AND mail_read=0`).get(subject).n;
    // 会话先选出每人的最新可见消息，再按游标翻页，防止老消息把同一人带到下一页。
    const items = peer ? q(`SELECT id,author AS sender,recipient,body,created,mail_read FROM entries
      WHERE kind='message' AND status='published' AND id<? AND
        ((author=? AND recipient=? AND hidden_sender=0) OR (recipient=? AND author=? AND hidden_recipient=0))
      ORDER BY id DESC LIMIT 51`).all(cursor, subject, peer, subject, peer) :
      q(`WITH cards AS (
          SELECT MAX(id) AS latest, SUM(recipient=? AND mail_read=0) AS unread
          FROM entries WHERE ${visible} GROUP BY CASE WHEN author=? THEN recipient ELSE author END
        )
        SELECT e.id,e.author AS sender,e.recipient,e.body,e.created,e.mail_read,c.unread
        FROM cards c JOIN entries e ON e.id=c.latest WHERE c.latest<? ORDER BY c.latest DESC LIMIT 51`)
        .all(subject, subject, subject, subject, cursor);
    return {
      unread, hasMore: items.length > 50,
      // 只有接收方能看到自己的已读位，不向发件人提供已读回执。
      items: items.slice(0, 50).map(({ mail_read, ...row }) =>
        ({ ...row, read: row.recipient === subject && !!mail_read })),
    };
  }

  function read(subject, peer) {
    requireValue(isSubject(peer) && peer !== subject);
    const marked = q(`UPDATE entries SET mail_read=1 WHERE recipient=? AND author=? AND status='published'
      AND hidden_recipient=0 AND mail_read=0`).run(subject, peer).changes;
    return { ok: true, marked };
  }

  function hide(subject, id) {
    const changed = q(`UPDATE entries SET hidden_sender=hidden_sender OR author=?,
      hidden_recipient=hidden_recipient OR recipient=?
      WHERE id=? AND kind='message' AND status='published' AND (author=? OR recipient=?)`)
      .run(subject, subject, messageId(id), subject, subject);
    requireValue(changed.changes === 1, 404, unavailable);
  }

  function send({ subject, allowed }, data, now) {
    const { recipient, clientToken } = data;
    const body = textField(data.body, 500);
    requireValue(allowed === true && isSubject(recipient) && recipient !== subject &&
      q("SELECT 1 FROM members WHERE subject=?").get(recipient) &&
      !q(`SELECT 1 FROM blocks WHERE (actor=? AND peer=?) OR (actor=? AND peer=?) LIMIT 1`)
        .get(subject, recipient, recipient, subject), 403, cannotContact);
    if (clientToken !== undefined) {
      requireValue(typeof clientToken === "string" && /^[a-zA-Z0-9_-]{1,96}$/.test(clientToken));
      const existing = q("SELECT id,created,body,recipient FROM entries WHERE author=? AND client_token=?")
        .get(subject, clientToken);
      if (existing) {
        requireValue(existing.recipient === recipient && existing.body === body, 409, "请为新消息使用新的发送标识");
        return { id: existing.id, created: existing.created };
      }
    }
    // 同一陌生人每小时最多三条，重试不占用新的名额。
    const count = q("SELECT COUNT(*) AS n FROM entries WHERE author=? AND recipient=? AND created>?")
      .get(subject, recipient, now - 3600000);
    if (count.n >= 3) {
      requireValue(q(`SELECT 1 FROM entries WHERE author=? AND recipient=? AND status='published' LIMIT 1`)
        .get(recipient, subject), 429, "操作过于频繁，请稍后重试");
    }
    const row = q(`INSERT INTO entries(kind,author,recipient,created,body,client_token,status)
      VALUES('message',?,?,?,?,?,'published')`).run(subject, recipient, now, body, clientToken ?? null);
    return { id: row.lastInsertRowid, created: now };
  }

  return { recent, list, send, read, hide };
}
