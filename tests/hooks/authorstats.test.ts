import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { loadHook, makeApp, makeRouteEvent } from "./_harness";

function fixture() {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE posts (id TEXT PRIMARY KEY, legacyId TEXT, authorId TEXT, status TEXT, likes INTEGER,
      isAd INTEGER, created INTEGER, photo TEXT, covers TEXT);
    CREATE TABLE user_interactions (id INTEGER PRIMARY KEY, postId TEXT, ownerId TEXT, kind TEXT, created INTEGER);
    INSERT INTO posts VALUES
      ('archive', 'old', 'alice', 'published', 99, 0, 1, '["a.jpg"]', '[]'),
      ('ad', 'ad', 'alice', 'published', 100, 1, 2, '["ad.jpg"]', '[]'),
      ('text', 'txt', 'alice', 'published', 150, 0, 3, '[]', '[{"noteArt":"x","url":"/text"}]'),
      ('hidden', 'private', 'alice', 'draft', 999, 0, 4, '["x.jpg"]', '[]'),
      ('other', 'else', 'bob', 'published', 999, 0, 5, '[]', '[]'),
      ('zduplicate', 'slug0', 'bob', 'published', 1, 0, 5, '[]', '[]'),
      ('stale', 'stale', 'alice', 'published', 189, 0, 5, '[]', '[{"url":"/expired"}]');
    INSERT INTO user_interactions(postId, ownerId, kind, created) VALUES
      ('old', 'bob', 'fav', 4), ('private', 'bob', 'like', 5), ('deleted', 'bob', 'like', 6);
  `);
  const add = db.prepare("INSERT INTO posts VALUES (?, ?, 'alice', 'published', 1, 0, 6, '[]', '[]')");
  const like = db.prepare("INSERT INTO user_interactions(postId,ownerId,kind,created) VALUES (?, 'bob','like',7)");
  for (let i = 0; i < 200; i++) {
    add.run("row" + i, "slug" + i);
    like.run("slug" + i);
  }
  const route = loadHook("authorstats.pb.js").routes[0];
  const app = makeApp({
    queryAll: (sql, args) => db.prepare(sql.replace(/\{:(\w+)\}/g, ":$1")).all(args as Record<string, SQLInputValue>),
  });
  function read(query: Record<string, string>) {
    return route.fn(makeRouteEvent({ app, query })) as { status: number; data: { total: number; ids: string[] } };
  }
  return { db, read };
}

describe("作者公开统计", () => {
  it("统计全部公开笔记，排除草稿，允许较老的照片成为高赞作品", () => {
    const { db, read } = fixture();
    try {
      expect(read({ author: "alice" }).data).toEqual({ total: 204, likes: 738, highlight: "archive" });
      expect(read({ author: "empty" }).data).toEqual({ total: 0, likes: 0, highlight: "" });
    } finally { db.close(); }
  });

  it("喜欢在过滤草稿、收藏和失效项后分页，同时间按稳定顺序返回", () => {
    const { db, read } = fixture();
    try {
      const ids: string[] = [];
      for (let page = 1; page <= 9; page++) {
        const response = read({ author: "bob", kind: "likes", page: String(page) });
        expect(response.data.total).toBe(200);
        ids.push(...response.data.ids);
      }
      expect(ids).toEqual(Array.from({ length: 200 }, (_, i) => "row" + i));
      expect(read({ author: "bob", kind: "likes", page: "10" }).data).toEqual({ total: 200, ids: [] });
      expect(read({ author: "bob", kind: "likes", page: "-1" }).status).toBe(400);
    } finally { db.close(); }
  });
});
