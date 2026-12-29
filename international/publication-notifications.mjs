import { Failure, requireValue } from "./protocol.mjs";

// 通知是公开评论的投影。按审核通过的顺序推进，迟审、同毫秒通过都不会漏读。
export function publicationNotifications(db, visibility) {
  db.exec(`CREATE TABLE IF NOT EXISTS publication_notification_reads (
    subject TEXT PRIMARY KEY REFERENCES members(subject),
    through INTEGER NOT NULL CHECK(through > 0)
  ) STRICT;
  CREATE INDEX IF NOT EXISTS published_comments ON decisions(target,id)
    WHERE action='publish' AND kind='comment';`);
  const progress = db.prepare("SELECT through FROM publication_notification_reads WHERE subject=?");
  const mark = db.prepare(`INSERT INTO publication_notification_reads(subject,through) VALUES(?,?)
    ON CONFLICT(subject) DO UPDATE SET through=max(through,excluded.through) RETURNING through`);
  const rows = db.prepare(`WITH blocked AS (
      SELECT peer FROM blocks WHERE actor=$me UNION SELECT actor FROM blocks WHERE peer=$me
    )
    SELECT d.id AS event,d.created,g.public_id AS post,e.author,e.parent IS NOT NULL AS reply
    FROM entries e JOIN decisions d ON d.target=e.id AND d.action='publish' AND d.kind='comment'
    JOIN publication_grants g ON g.public_id=substr(e.target_id,2) AND g.revoked=0
    LEFT JOIN entries root ON root.id=e.parent AND root.target_id=e.target_id
    WHERE e.kind='comment' AND e.target_kind='post' AND e.target_id GLOB '@*' AND e.status='published'
      AND e.author<>$me AND e.author NOT IN blocked
      AND (e.parent IS NULL OR (root.status='published' AND root.author NOT IN blocked))
      AND coalesce(e.reply_to,root.author,g.owner)=$me
      AND ($event=0 OR d.id=$event) AND ($before=0 OR d.id<$before)
    ORDER BY d.id DESC`);

  return (actor, { before, event, through }, authority) => {
    const me = actor.subject;
    requireValue(actor.eligible === true && actor.paused === false, 403);
    const args = [before,event,through];
    requireValue(args.every(n => Number.isSafeInteger(n) && n >= 0) && args.filter(Boolean).length <= 1);
    const read = progress.get(me)?.through ?? 0;
    const items = [];
    const titles = new Map();
    const authors = new Map();
    let unread = 0;
    for (const row of rows.iterate({ me, event:event || through, before })) {
      if (items.length > 30 && (before || row.event <= read)) break;
      if (!authors.has(row.author)) authors.set(row.author,authority.author(row.author));
      const author = authors.get(row.author);
      if (author?.subject !== row.author || author.eligible !== true || author.paused !== false) continue;
      if (!titles.has(row.post)) {
        try {
          titles.set(row.post, visibility.detail(actor,row.post,authority).item.title);
        } catch (error) {
          if (!(error instanceof Failure && error.status === 404)) throw error;
          titles.set(row.post,null);
        }
      }
      const title = titles.get(row.post);
      if (title === null) continue;
      if (row.event > read) unread++;
      if (items.length <= 30) items.push({ event:row.event, created:row.created, post:row.post, title, reply:!!row.reply });
    }
    if (through) {
      requireValue(items.length === 1,404,"通知不可见");
      return { read:mark.get(me,through).through };
    }
    return { items:items.slice(0,30), more:items.length > 30, read, unread };
  };
}
