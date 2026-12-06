/**
 * moderation.pb.js 契约测试 —— 四职责（批次6/11/12/13）
 * 断言物：敏感词拒绝、封禁拦截（分支链最前）、拉黑双向文案、posts 特权五字段
 * + 生命周期三列回滚（含 status 只放行 draft→pending 一个转移）。
 */
import { describe, expect, it } from "vitest";
import {
  authOf,
  handlerOf,
  loadHook,
  makeApp,
  makeRecordEvent,
  MockRecord,
  wordsTable,
  type AppMockOptions,
} from "./_harness";

function load(words: string[] = [], extra: AppMockOptions = {}) {
  const opts: AppMockOptions = { ...extra, tables: { ...wordsTable(words), ...(extra.tables ?? {}) } };
  return { hook: loadHook("moderation.pb.js"), app: makeApp(opts) };
}

const CREATE = "onRecordCreateRequest";
const UPDATE = "onRecordUpdateRequest";

describe("注册面（铁律②事件占用）", () => {
  it("Create×[posts,comments,private_messages]、Update×[posts,comments]", () => {
    const { hook } = load();
    expect(hook.hooks.map((x) => [x.event, ...x.tags])).toEqual([
      [CREATE, "posts", "comments", "private_messages"],
      [UPDATE, "posts", "comments"],
    ]);
  });
});

describe("create：敏感词硬拦截（批次6）", () => {
  it("帖子标题命中 → 400 违规词、不 next", () => {
    const { hook, app } = load(["坏词"]);
    const rec = new MockRecord({ data: { title: "标题带坏词", excerpt: "", tags: [] } });
    const ev = makeRecordEvent({ collection: "posts", record: rec, auth: authOf({}, { id: "u1" }), app });
    expect(() => handlerOf(hook, CREATE)(ev.e)).toThrow(/坏词/);
    expect(ev.nextCount()).toBe(0);
  });

  it("评论正文命中 → 400；tags 里的词同样入检", () => {
    const { hook, app } = load(["敏感"]);
    const comment = new MockRecord({ data: { text: "这句话很敏感" } });
    const ev1 = makeRecordEvent({ collection: "comments", record: comment, auth: authOf({}, { id: "u1" }), app });
    expect(() => handlerOf(hook, CREATE)(ev1.e)).toThrow(/敏感/);

    const post = new MockRecord({ data: { title: "正常", excerpt: "", tags: ["敏感标签"] } });
    const ev2 = makeRecordEvent({ collection: "posts", record: post, auth: authOf({}, { id: "u1" }), app });
    expect(() => handlerOf(hook, CREATE)(ev2.e)).toThrow(/敏感/);
  });

  it("干净内容 → 放行 next；大小写不敏感（toLowerCase 子串）", () => {
    const { hook, app } = load(["badword"]);
    const rec = new MockRecord({ data: { title: "含 BADWORD 大写", excerpt: "", tags: [] } });
    const ev = makeRecordEvent({ collection: "posts", record: rec, auth: authOf({}, { id: "u1" }), app });
    expect(() => handlerOf(hook, CREATE)(ev.e)).toThrow(/badword/i);
  });

  it("超管豁免：词表锁死不了管理端", () => {
    const { hook, app } = load(["坏词"]);
    const rec = new MockRecord({ data: { title: "坏词", excerpt: "", tags: [] } });
    const ev = makeRecordEvent({ collection: "posts", record: rec, auth: authOf({}, { id: "root", superuser: true }), app });
    handlerOf(hook, CREATE)(ev.e);
    expect(ev.nextCount()).toBe(1);
  });
});

describe("create：封禁写拦截（批次13，判定在分支链最前）", () => {
  it("isBanned 未到期 → 400「账号已被封禁」，先于敏感词反馈", () => {
    const { hook, app } = load(["坏词"]);
    const banned = authOf({ isBanned: true, bannedUntil: "" }, { id: "ub" }); // 空 bannedUntil 视同永久
    const rec = new MockRecord({ data: { title: "带坏词", excerpt: "", tags: [] } });
    const ev = makeRecordEvent({ collection: "posts", record: rec, auth: banned, app });
    expect(() => handlerOf(hook, CREATE)(ev.e)).toThrow(/账号已被封禁/); // 不是违规词文案
    expect(ev.nextCount()).toBe(0);
  });

  it("bannedUntil 已过期（UTC 字典序）→ 放行", () => {
    const { hook, app } = load();
    const expired = authOf({ isBanned: true, bannedUntil: "2020-01-01 00:00:00" }, { id: "ub" });
    const rec = new MockRecord({ data: { title: "正常", excerpt: "", tags: [] } });
    const ev = makeRecordEvent({ collection: "posts", record: rec, auth: expired, app });
    handlerOf(hook, CREATE)(ev.e);
    expect(ev.nextCount()).toBe(1);
  });

  it("isAdmin 豁免封禁判定", () => {
    const { hook, app } = load();
    const admin = authOf({ isAdmin: true, isBanned: true, bannedUntil: "" }, { id: "ua" });
    const rec = new MockRecord({ data: { title: "正常", excerpt: "", tags: [] } });
    const ev = makeRecordEvent({ collection: "posts", record: rec, auth: admin, app });
    handlerOf(hook, CREATE)(ev.e);
    expect(ev.nextCount()).toBe(1);
  });
});

describe("create：posts 特权/计数五字段压制（批次11）", () => {
  const dirty = { pinned: true, essence: true, likes: 5, views: 9, repliesCount: 3, title: "t", excerpt: "", tags: [] };

  it("普通用户 create 自带 pinned/计数 → 压默认值", () => {
    const { hook, app } = load();
    const rec = new MockRecord({ data: { ...dirty } });
    const ev = makeRecordEvent({ collection: "posts", record: rec, auth: authOf({}, { id: "u1" }), app });
    handlerOf(hook, CREATE)(ev.e);
    expect(rec.data.pinned).toBe(false);
    expect(rec.data.essence).toBe(false);
    expect(rec.data.likes).toBe(0);
    expect(rec.data.views).toBe(0);
    expect(rec.data.repliesCount).toBe(0);
    expect(ev.nextCount()).toBe(1);
  });

  it("管理员 create 放行（/admin 直造置顶/加精帖）", () => {
    const { hook, app } = load();
    const rec = new MockRecord({ data: { ...dirty } });
    const ev = makeRecordEvent({ collection: "posts", record: rec, auth: authOf({ isAdmin: true }, { id: "ua" }), app });
    handlerOf(hook, CREATE)(ev.e);
    expect(rec.data.pinned).toBe(true);
    expect(rec.data.likes).toBe(5);
  });

  it("R-02：普通用户自带 authorId/authorName/authorHandle/avatar → 全部改回本人", () => {
    const { hook, app } = load();
    const rec = new MockRecord({
      data: { ...dirty, authorId: "victim", authorName: "乐模官方", authorHandle: "official", authorAvatar: { emoji: "x" } },
    });
    const ev = makeRecordEvent({
      collection: "posts",
      record: rec,
      auth: authOf({ name: "Alice", handle: "alice", avatarStyle: { emoji: "a" } }, { id: "u1" }),
      app,
    });
    handlerOf(hook, CREATE)(ev.e);
    expect(rec.data.authorId).toBe("u1");
    expect(rec.data.authorName).toBe("Alice");
    expect(rec.data.authorHandle).toBe("alice");
    expect(rec.data.authorAvatar).toEqual({ emoji: "a" });
  });
});

describe("create：私信拉黑双向校验（批次12，先于敏感词）", () => {
  function blockedBy(blockerId: string) {
    return load(["坏词"], {
      findFirst: (coll) => {
        if (coll === "user_blocks") return new MockRecord({ data: { blockerId } });
        return undefined;
      },
    });
  }

  it("对方拉黑了我 →「对方拒收你的私信」", () => {
    const { hook, app } = blockedBy("u_peer"); // blocker = 接收方
    const rec = new MockRecord({ data: { senderId: "u_me", recipientId: "u_peer", text: "在吗" } });
    const ev = makeRecordEvent({ collection: "private_messages", record: rec, auth: authOf({}, { id: "u_me" }), app });
    expect(() => handlerOf(hook, CREATE)(ev.e)).toThrow(/对方拒收你的私信/);
    expect(ev.nextCount()).toBe(0);
  });

  it("我拉黑了对方 →「你已将对方加入黑名单」", () => {
    const { hook, app } = blockedBy("u_me"); // blocker = 发送方
    const rec = new MockRecord({ data: { senderId: "u_me", recipientId: "u_peer", text: "在吗" } });
    const ev = makeRecordEvent({ collection: "private_messages", record: rec, auth: authOf({}, { id: "u_me" }), app });
    expect(() => handlerOf(hook, CREATE)(ev.e)).toThrow(/你已将对方加入黑名单/);
  });

  it("无拉黑行（findFirst 查无抛错）→ 正常走敏感词检查并放行", () => {
    const { hook, app } = load();
    const rec = new MockRecord({ data: { senderId: "u_me", recipientId: "u_peer", text: "你好" } });
    const ev = makeRecordEvent({ collection: "private_messages", record: rec, auth: authOf({}, { id: "u_me" }), app });
    handlerOf(hook, CREATE)(ev.e);
    expect(ev.nextCount()).toBe(1);
  });
});

describe("update：posts 特权五字段 + 生命周期三列回滚（批次11 + 状态机）", () => {
  const orig = {
    pinned: false,
    essence: false,
    likes: 1,
    views: 2,
    repliesCount: 3,
    removedAt: "",
    modNote: "",
    status: "removed",
    authorId: "u_author",
    title: "原标题",
    excerpt: "",
    tags: [] as string[],
  };

  function attempt(data: Record<string, unknown>, auth = authOf({}, { id: "u_attacker" })) {
    const { hook, app } = load();
    const rec = new MockRecord({ data: { ...orig, ...data }, original: orig });
    const ev = makeRecordEvent({ collection: "posts", record: rec, auth, app });
    handlerOf(hook, UPDATE)(ev.e);
    return { rec, next: ev.nextCount };
  }

  it("作者直 PATCH 计数/置顶/处置痕迹 → 全部静默回滚且放行", () => {
    const { rec, next } = attempt({
      pinned: true,
      essence: true,
      likes: 999,
      views: 999,
      repliesCount: 999,
      removedAt: "2099-01-01 00:00:00",
      modNote: "篡改",
      status: "published", // removed → published = 自恢复，必须还原
    });
    expect(next()).toBe(1);
    expect(rec.data.pinned).toBe(false);
    expect(rec.data.likes).toBe(1);
    expect(rec.data.repliesCount).toBe(3);
    expect(rec.data.removedAt).toBe("");
    expect(rec.data.modNote).toBe("");
    expect(rec.data.status).toBe("removed");
  });

  it("R-02：作者 PATCH authorId/作者快照 → authorId 回滚，快照改为当前 auth", () => {
    const { rec, next } = attempt(
      { authorId: "victim", authorName: "乐模官方", authorHandle: "official", authorAvatar: { emoji: "x" } },
      authOf({ name: "Alice", handle: "alice", avatarStyle: { emoji: "a" } }, { id: "u_author" })
    );
    expect(rec.data.authorId).toBe("u_author");
    expect(rec.data.authorName).toBe("Alice");
    expect(rec.data.authorHandle).toBe("alice");
    expect(rec.data.authorAvatar).toEqual({ emoji: "a" });
    expect(next()).toBe(1);
  });

  it("status 唯一放行转移：作者 draft → pending 重发", () => {
    const author = authOf({}, { id: "u_author" });
    const { rec, next } = attempt({ status: "pending" }, author);
    // 注意 orig.status 是 removed——这里换 draft 基线再验
    expect(rec.data.status).toBe("removed"); // removed→pending 不放行
    expect(next()).toBe(1);
  });

  it("draft → pending 且是作者 → status 保留", () => {
    const { hook, app } = load();
    const rec = new MockRecord({
      data: { ...orig, status: "pending" },
      original: { ...orig, status: "draft" },
    });
    const ev = makeRecordEvent({ collection: "posts", record: rec, auth: authOf({}, { id: "u_author" }), app });
    handlerOf(hook, UPDATE)(ev.e);
    expect(rec.data.status).toBe("pending"); // 不还原
    expect(ev.nextCount()).toBe(1);
  });

  it("draft → pending 但非作者 → status 还原", () => {
    const { hook, app } = load();
    const rec = new MockRecord({
      data: { ...orig, status: "pending" },
      original: { ...orig, status: "draft" },
    });
    const ev = makeRecordEvent({ collection: "posts", record: rec, auth: authOf({}, { id: "u_other" }), app });
    handlerOf(hook, UPDATE)(ev.e);
    expect(rec.data.status).toBe("draft");
  });

  it("管理员放行五字段（置顶/加精职能）", () => {
    const { rec } = attempt({ pinned: true, essence: true }, authOf({ isAdmin: true }, { id: "ua" }));
    expect(rec.data.pinned).toBe(true);
    expect(rec.data.essence).toBe(true);
  });

  it("超管 early-return：零改写", () => {
    const { hook, app } = load();
    const rec = new MockRecord({ data: { ...orig, pinned: true }, original: orig });
    const ev = makeRecordEvent({ collection: "posts", record: rec, auth: authOf({}, { id: "root", superuser: true }), app });
    handlerOf(hook, UPDATE)(ev.e);
    expect(rec.sets).toHaveLength(0);
    expect(ev.nextCount()).toBe(1);
  });

  it("编辑改成违规（防绕过：update 同样全量检查）→ 400 不 next", () => {
    const { hook, app } = load(["坏词"]);
    const rec = new MockRecord({ data: { ...orig, title: "改成坏词" }, original: orig });
    const ev = makeRecordEvent({ collection: "posts", record: rec, auth: authOf({}, { id: "u_author" }), app });
    expect(() => handlerOf(hook, UPDATE)(ev.e)).toThrow(/坏词/);
    expect(ev.nextCount()).toBe(0);
  });
});
