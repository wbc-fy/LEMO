// @vitest-environment node
import { spawnSync } from "node:child_process";
import { linkSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { publications } from "../../international/archive/publications.mjs";

const cli = fileURLToPath(new URL("../../scripts/verify-publication-recovery.mjs", import.meta.url));
const alice = "a".repeat(32), bob = "b".repeat(32), other = "c".repeat(32);
const id = "intl_post_privateSample";
const post = { title: "privateSample", excerpt: "privateBody", board: "广场", tags: [] };
const rights = { version: 1, origin: "own", agree: true, source: "", grant: "view" };

async function fixture(check: (source: string, copy: string) => void, damage = "") {
  const dir = mkdtempSync(join(tmpdir(), "privateRecovery-图文 #"));
  const source = join(dir, "source.db"), copy = join(dir, "restored.db");
  try {
    const db = new DatabaseSync(source);
    try {
      db.exec("CREATE TABLE members(subject TEXT PRIMARY KEY)");
      db.prepare("INSERT INTO members VALUES (?),(?),(?)").run(alice, bob, other);
      const save = publications(db);
      // 同尺寸、不同调色板的 1×1 GIF。两个作者允许使用同一个稿件编号。
      const files = [0, 255].map(red => {
        const bytes = Buffer.from("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==", "base64");
        bytes[16] = red;
        return { mime: "image/gif", bytes };
      });
      save({ subject: alice, paused: false }, {
        metadata: { action: "submit", id, post, rights, coverIndex: 1 }, files,
      });
      save({ subject: bob, paused: false }, { metadata: { action: "draft", id, post }, files: [] });
      if (damage) db.exec(damage);
      await backup(db, copy);
    } finally { db.close(); }
    check(source, copy);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

function verify(source: string, copy: string, ok = false) {
  const result = spawnSync(process.execPath, [cli, source, copy], {
    encoding: "utf8", timeout: 5000, windowsHide: true,
  });
  expect(result.error).toBeUndefined();
  expect(result.status).not.toBeNull();
  expect(result.stdout + result.stderr).not.toMatch(/privateSample|privateBody|privateRecovery-|[abc]{32}/);
  if (ok) {
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({ ok: true });
  } else expect(result.status).not.toBe(0);
}

it("接受 SQLite 独立恢复件，拒绝原库和同一文件的硬链接", () => fixture((source, copy) => {
  verify(source, copy, true);
  verify(source, source);
  linkSync(source, copy + ".link");
  verify(source, copy + ".link");
}));

it("发现未整合的 WAL 时拒绝按主文件判断，不改写快照", () => fixture((source, copy) => {
  writeFileSync(copy + "-wal", "privateBody");
  verify(source, copy);
}));

it.each([
  ["正文", "UPDATE publication_inbox SET content=json_set(content,'$.excerpt','changed') WHERE status='draft'"],
  ["授权", "UPDATE publication_inbox SET rights=json_set(rights,'$.grant','changed') WHERE status='pending'"],
  ["时间", "UPDATE publication_inbox SET updated=updated+1"],
  ["顺序", "UPDATE publication_files SET slot=slot+2; UPDATE publication_files SET slot=3-slot"],
  ["封面", "UPDATE publication_inbox SET cover=0 WHERE status='pending'"],
  ["权属", `UPDATE publication_inbox SET owner='${other}' WHERE status='draft'`],
  ["缺件", "DELETE FROM publication_files WHERE slot=0"],
])("拒绝恢复件的%s差异", (_, sql) => fixture((source, copy) => {
  const db = new DatabaseSync(copy);
  try { db.exec(sql); } finally { db.close(); }
  verify(source, copy);
}));

it.each([
  ["空表", "DELETE FROM publication_files; DELETE FROM publication_inbox"],
  ["相同缺件", "DELETE FROM publication_files WHERE slot=0"],
  ["相同内容损坏", "UPDATE publication_files SET original=(SELECT original FROM publication_files WHERE slot=1) WHERE slot=0"],
])("两份快照一致也不能放行%s", (_, sql) => fixture(verify, sql));
