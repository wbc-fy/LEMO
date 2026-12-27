-- 新建社区库或事务内从第 1 版升级。原站目标仅存公开对象标识，不复制展柜资料。
CREATE TABLE IF NOT EXISTS members (
  subject TEXT PRIMARY KEY
) STRICT;

CREATE TABLE entries (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('post','comment','message')),
  author TEXT NOT NULL REFERENCES members(subject),
  created INTEGER NOT NULL,
  title TEXT,
  body TEXT NOT NULL,
  parent INTEGER REFERENCES entries(id),
  recipient TEXT REFERENCES members(subject),
  status TEXT NOT NULL CHECK (status IN ('pending','published','hidden')),
  target_kind TEXT CHECK (target_kind IN ('post','mod_part','kit','owned')),
  target_id TEXT,
  old_parent TEXT,
  reply_to TEXT REFERENCES members(subject),
  client_token TEXT,
  mail_read INTEGER NOT NULL DEFAULT 0,
  hidden_sender INTEGER NOT NULL DEFAULT 0,
  hidden_recipient INTEGER NOT NULL DEFAULT 0,
  CHECK ((target_kind IS NULL) = (target_id IS NULL)),
  CHECK (target_kind IS NULL OR kind='comment'),
  CHECK (old_parent IS NULL OR (target_kind IS NOT NULL AND parent IS NULL)),
  CHECK (
    (kind='post' AND title IS NOT NULL AND parent IS NULL AND recipient IS NULL) OR
    (kind='comment' AND title IS NULL AND (parent IS NOT NULL OR target_kind IS NOT NULL) AND recipient IS NULL) OR
    (kind='message' AND title IS NULL AND parent IS NULL AND recipient IS NOT NULL)
  )
) STRICT;
CREATE INDEX entry_author ON entries(author, created);
CREATE INDEX entry_feed ON entries(kind, id);
CREATE INDEX entry_thread ON entries(parent, status, id);
CREATE INDEX entry_inbox ON entries(recipient, id);
CREATE INDEX entry_conversation ON entries(author, recipient, id);
CREATE UNIQUE INDEX entry_token ON entries(author, client_token) WHERE client_token IS NOT NULL;
CREATE INDEX entry_discussion ON entries(target_kind, target_id, id) WHERE target_kind IS NOT NULL;
CREATE INDEX entry_old_parent ON entries(target_kind, target_id, old_parent) WHERE old_parent IS NOT NULL;
CREATE INDEX entry_queue ON entries(id) WHERE target_kind IS NOT NULL AND status='pending';

CREATE TABLE reactions (
  entry INTEGER NOT NULL REFERENCES entries(id),
  actor TEXT NOT NULL REFERENCES members(subject),
  emoji TEXT NOT NULL,
  PRIMARY KEY(entry, actor, emoji)
) STRICT;

CREATE TABLE IF NOT EXISTS blocks (
  actor TEXT NOT NULL REFERENCES members(subject),
  peer TEXT NOT NULL REFERENCES members(subject),
  PRIMARY KEY(actor,peer)
) STRICT;

CREATE TABLE reports (
  id INTEGER PRIMARY KEY,
  reporter TEXT NOT NULL REFERENCES members(subject),
  target INTEGER NOT NULL REFERENCES entries(id),
  created INTEGER NOT NULL,
  body TEXT NOT NULL,
  resolved INTEGER NOT NULL DEFAULT 0,
  UNIQUE(reporter,target)
) STRICT;
CREATE INDEX report_pending ON reports(resolved, id);
CREATE INDEX report_target ON reports(target, resolved);
CREATE INDEX report_history ON reports(reporter, id);

CREATE TABLE IF NOT EXISTS decisions (
  id INTEGER PRIMARY KEY,
  actor TEXT NOT NULL REFERENCES members(subject),
  action TEXT NOT NULL,
  kind TEXT NOT NULL,
  target INTEGER NOT NULL,
  created INTEGER NOT NULL
) STRICT;

PRAGMA user_version=2;
