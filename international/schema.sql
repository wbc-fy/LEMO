-- 仅在独立的社区库首次启动时运行。没有国内账号、登录票据、手机、设备或展柜字段。
CREATE TABLE members (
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
  CHECK (
    (kind='post' AND title IS NOT NULL AND parent IS NULL AND recipient IS NULL) OR
    (kind='comment' AND title IS NULL AND parent IS NOT NULL AND recipient IS NULL) OR
    (kind='message' AND title IS NULL AND parent IS NULL AND recipient IS NOT NULL)
  )
) STRICT;
CREATE INDEX entry_author ON entries(author, created);
CREATE INDEX entry_feed ON entries(kind, id);
CREATE INDEX entry_thread ON entries(parent, status, id);
CREATE INDEX entry_inbox ON entries(recipient, id);

CREATE TABLE blocks (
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

CREATE TABLE decisions (
  id INTEGER PRIMARY KEY,
  actor TEXT NOT NULL REFERENCES members(subject),
  action TEXT NOT NULL,
  kind TEXT NOT NULL,
  target INTEGER NOT NULL,
  created INTEGER NOT NULL
) STRICT;

PRAGMA user_version=1;
