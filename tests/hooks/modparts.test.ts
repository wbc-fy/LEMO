/**
 * 改件域服务端钩子（backend/pb_hooks/modparts.pb.js）离线契约测试。
 * 测真实钩子文件本体（harness 在 vm 沙箱里跑源码），不是抄一份出来测。
 * 覆盖面 = 可离线断言的七件事：盖身份 / 回滚归属 / 超管豁免 / 恒续链 /
 * 建行即入队（职责四）/ 删行级联清链接但保留任务行（职责五）/
 * 任务 succeeded 回写产物键（职责六）；
 * 真 DB 的越权 404、realtime 广播、入队后 worker 能否领到，仍走
 * scripts/verify-m1.mjs 与 REST 探针。
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { authOf, handlerOf, loadHook, makeApp, makeRecordEvent, MockRecord } from "./_harness";

const f = "modparts.pb.js";
const ADMIN_ID = "adm0000000001";
const OTHER_ID = "oth0000000001";
const ME = "usr0000000001";

/** 请求体声称作者是别人（冒名投稿）的一行 */
function claimingOther(authorId: string) {
  return new MockRecord({
    collection: "mod_parts",
    data: { title: "探针改件", authorId, status: "draft", license: "online" },
  });
}

describe(`注册面：${f} 占 mod_parts 的 Create/Update/After 系 + mod_part_kits 的三系`, () => {
  it("八个 handler、tag 归属正确（铁律②按 (事件,tag) 判，防与 guard/moderation/notifier/interactions 抢单注册）", () => {
    const h = loadHook(f);
    expect(h.hooks.map((x) => [x.event, x.tags])).toEqual([
      ["onRecordCreateRequest", ["mod_parts"]],
      ["onRecordUpdateRequest", ["mod_parts"]],
      ["onRecordCreateRequest", ["mod_part_kits"]],
      ["onRecordUpdateRequest", ["mod_part_kits"]],
      ["onRecordDeleteRequest", ["mod_part_kits"]],
      ["onRecordAfterCreateSuccess", ["mod_parts"]],
      ["onRecordAfterDeleteSuccess", ["mod_parts"]],
      ["onRecordAfterUpdateSuccess", ["upload_jobs"]],
    ]);
    expect(h.routes).toHaveLength(0);
    expect(h.crons.map(({name}) => name)).toEqual(["mod_part_counts_reconcile"]);
  });

  it("After 系三个 tag 不与既有占用者相撞（interactions=user_interactions、notifier=comments/follows、lifecycle=posts AfterUpdate）", () => {
    const h = loadHook(f);
    const after = h.hooks.filter((x) => x.event.startsWith("onRecordAfter")).map((x) => x.tags[0]);
    expect(after).toEqual(["mod_parts", "mod_parts", "upload_jobs"]);
  });

  it("判定逻辑内联在 handler 体内，顶层不定义函数（§八.8：顶层函数在 handler 里 ReferenceError，mock 测不出来）", () => {
    const src = readFileSync(join(process.cwd(), "backend", "pb_hooks", f), "utf8");
    const topLevelFn = [...src.matchAll(/^(?:function|const \w+ = (?:async )?\()/gm)].map((m) => m[0].trim());
    expect(topLevelFn).toHaveLength(0);
  });
});

describe("create：服务端盖身份", () => {
  const fn = () => handlerOf(loadHook(f), "onRecordCreateRequest", "mod_parts");

  it("普通用户自带他人 authorId → 一律改写成申请人本人（决策1 开闸后的冒名防线）", () => {
    const rec = claimingOther(OTHER_ID);
    const { e, nextCount } = makeRecordEvent({
      app: makeApp(),
      record: rec,
      auth: authOf({ id: ADMIN_ID }, { id: "usr0000000001" }),
    });
    fn()(e);
    expect(rec.getString("authorId")).toBe("usr0000000001");
    expect(rec.getInt("likeCount")).toBe(0);
    expect(rec.getInt("favoriteCount")).toBe(0);
    expect(rec.getInt("commentCount")).toBe(0);
    expect(nextCount()).toBe(1);
  });

  it("超管豁免：运营/ setup 可代他人建行（唯一身份重建通道）", () => {
    const rec = claimingOther(OTHER_ID);
    const { e, nextCount } = makeRecordEvent({
      app: makeApp(),
      record: rec,
      auth: authOf({}, { id: ADMIN_ID, superuser: true }),
    });
    fn()(e);
    expect(rec.getString("authorId")).toBe(OTHER_ID);
    expect(rec.sets).toHaveLength(0);
    expect(nextCount()).toBe(1);
  });

  it("匿名（钩子先于 API 规则执行）不改写、不报错，交给 createRule 拒", () => {
    const rec = claimingOther(OTHER_ID);
    const { e, nextCount } = makeRecordEvent({ app: makeApp(), record: rec, auth: null });
    fn()(e);
    expect(rec.getString("authorId")).toBe(OTHER_ID);
    expect(nextCount()).toBe(1);
  });
});

describe("create：glbKey 前缀守卫（M1-c 职责二）", () => {
  const fn = () => handlerOf(loadHook(f), "onRecordCreateRequest", "mod_parts");
  const ME = "usr0000000001";

  const withKey = (glbKey: string) =>
    new MockRecord({
      collection: "mod_parts",
      data: { title: "探针", authorId: ME, status: "draft", license: "online", glbKey },
    });

  it("本人前缀下的票据键交由数据库验票，且照常盖 authorId", () => {
    const rec = withKey(`mod-parts/${ME}/ticket-000000000000001.glb`);
    const { e, nextCount } = makeRecordEvent({ app: makeApp(), record: rec, auth: authOf({}, { id: ME }) });
    fn()(e);
    expect(nextCount()).toBe(1);
    expect(rec.getString("authorId")).toBe(ME);
  });

  it("空键放行（草稿可以先不带文件）", () => {
    const rec = withKey("");
    const { e, nextCount } = makeRecordEvent({ app: makeApp(), record: rec, auth: authOf({}, { id: ME }) });
    fn()(e);
    expect(nextCount()).toBe(1);
  });

  it("写别人的前缀 → 抛错拒绝，**且不续链**（§八.20：拒绝分支无广播义务，续链等于照样入库）", () => {
    const rec = withKey("mod-parts/oth0000000001/stolen.glb");
    const { e, nextCount } = makeRecordEvent({ app: makeApp(), record: rec, auth: authOf({}, { id: ME }) });
    expect(() => fn()(e)).toThrow();
    expect(nextCount()).toBe(0);
  });

  it("前缀只写一半（mod-parts/ 根下）也算越界", () => {
    const rec = withKey("mod-parts/root.glb");
    const { e, nextCount } = makeRecordEvent({ app: makeApp(), record: rec, auth: authOf({}, { id: ME }) });
    expect(() => fn()(e)).toThrow();
    expect(nextCount()).toBe(0);
  });

  it("超管不受前缀约束（worker/运营代传他人文件是职能）", () => {
    const rec = withKey("mod-parts/oth0000000001/x.glb");
    const { e, nextCount } = makeRecordEvent({
      app: makeApp(),
      record: rec,
      auth: authOf({}, { id: ADMIN_ID, superuser: true }),
    });
    fn()(e);
    expect(nextCount()).toBe(1);
  });
});

describe("update：glbKey 前缀复校（M1-c 职责二）", () => {
  const fn = () => handlerOf(loadHook(f), "onRecordUpdateRequest", "mod_parts");
  const ME = "usr0000000001";

  it("作者把自己行的键改成别人前缀 → 拒绝且不续链", () => {
    const rec = new MockRecord({
      id: "part000000001",
      collection: "mod_parts",
      data: { authorId: ME, glbKey: `mod-parts/oth0000000001/x.glb` },
      original: { authorId: ME, glbKey: `mod-parts/${ME}/old.glb` },
    });
    const { e, nextCount } = makeRecordEvent({ app: makeApp(), record: rec, auth: authOf({}, { id: ME }) });
    expect(() => fn()(e)).toThrow();
    expect(nextCount()).toBe(0);
  });

  it("本人前缀内的票据键改动交由数据库验票，authorId 仍回滚", () => {
    const rec = new MockRecord({
      id: "part000000001",
      collection: "mod_parts",
      data: { authorId: OTHER_ID, glbKey: `mod-parts/${ME}/ticket-000000000000001.glb`, status: "published" },
      original: { authorId: ME, glbKey: `mod-parts/${ME}/old.glb`, status: "draft" },
    });
    const { e, nextCount } = makeRecordEvent({ app: makeApp(), record: rec, auth: authOf({}, { id: ME }) });
    fn()(e);
    expect(rec.getString("glbKey")).toBe(`mod-parts/${ME}/ticket-000000000000001.glb`);
    expect(rec.getString("authorId")).toBe(ME);
    expect(rec.getString("status")).toBe("published");
    expect(nextCount()).toBe(1);
  });
});

describe("update：authorId 不可改（改值续行静默回滚）", () => {
  const fn = () => handlerOf(loadHook(f), "onRecordUpdateRequest", "mod_parts");

  const row = () =>
    new MockRecord({
      id: "part000000001",
      collection: "mod_parts",
      data: { title: "改了标题", authorId: OTHER_ID, status: "published" },
      original: { title: "原标题", authorId: "usr0000000001", status: "draft" },
    });

  it("作者本人把归属转给别人 → 回滚成库里原值，其余字段照常生效", () => {
    const rec = row();
    const { e, nextCount } = makeRecordEvent({
      app: makeApp(),
      record: rec,
      auth: authOf({ id: "usr0000000001" }, { id: "usr0000000001" }),
    });
    fn()(e);
    expect(rec.getString("authorId")).toBe("usr0000000001");
    expect(rec.getString("title")).toBe("改了标题"); // 静默回滚只针对归属，不误伤正常编辑
    expect(nextCount()).toBe(1);
  });

  it("管理员（isAdmin，非超管）同样回滚——身份重建不是运营职能", () => {
    const rec = row();
    const { e } = makeRecordEvent({
      app: makeApp(),
      record: rec,
      auth: authOf({ isAdmin: true }, { id: ADMIN_ID }),
    });
    fn()(e);
    expect(rec.getString("authorId")).toBe("usr0000000001");
  });

  it("超管可重建归属", () => {
    const rec = row();
    const { e, nextCount } = makeRecordEvent({
      app: makeApp(),
      record: rec,
      auth: authOf({}, { id: ADMIN_ID, superuser: true }),
    });
    fn()(e);
    expect(rec.getString("authorId")).toBe(OTHER_ID);
    expect(nextCount()).toBe(1);
  });
});

/* ---------- 职责三：mod_part_kits 的父行归属（M1-e） ---------- */
const MY_PART = "part_mine";
const THEIR_PART = "part_theirs";

/** 父行桩：mod_parts 里 MY_PART 归 ME、THEIR_PART 归 OTHER，其余查无（harness 转 throw） */
const kitApp = () =>
  makeApp({
    byId: (coll, id) => {
      if (coll !== "mod_parts") return null;
      if (id === MY_PART) return new MockRecord({ id, collection: "mod_parts", data: { authorId: ME } });
      if (id === THEIR_PART) return new MockRecord({ id, collection: "mod_parts", data: { authorId: OTHER_ID } });
      return null;
    },
  });

const kitRow = (partId: string, originalPartId?: string) =>
  new MockRecord({
    collection: "mod_part_kits",
    data: { partId, kitId: "kit_1" },
    original: { partId: originalPartId ?? partId, kitId: "kit_1" },
  });

describe("mod_part_kits：create 查父行归属", () => {
  const fn = () => handlerOf(loadHook(f), "onRecordCreateRequest", "mod_part_kits");

  it("给自己的改件挂机体 → 放行续链", () => {
    const { e, nextCount } = makeRecordEvent({ app: kitApp(), record: kitRow(MY_PART), auth: authOf({}, { id: ME }) });
    fn()(e);
    expect(nextCount()).toBe(1);
  });

  it("往别人的改件上挂 → 拒绝且**不续链**", () => {
    const { e, nextCount } = makeRecordEvent({ app: kitApp(), record: kitRow(THEIR_PART), auth: authOf({}, { id: ME }) });
    expect(() => fn()(e)).toThrow();
    expect(nextCount()).toBe(0);
  });

  it("父行不存在也拒（挂到不存在的改件 = 垃圾数据）", () => {
    const { e, nextCount } = makeRecordEvent({ app: kitApp(), record: kitRow("part_ghost"), auth: authOf({}, { id: ME }) });
    expect(() => fn()(e)).toThrow();
    expect(nextCount()).toBe(0);
  });

  it("超管豁免（运营代挂/清理是职能）", () => {
    const { e, nextCount } = makeRecordEvent({ app: kitApp(), record: kitRow(THEIR_PART), auth: authOf({}, { id: ADMIN_ID, superuser: true }) });
    fn()(e);
    expect(nextCount()).toBe(1);
  });

  it("匿名放行续链，交给 createRule 拒（钩子先于规则执行）", () => {
    const { e, nextCount } = makeRecordEvent({ app: kitApp(), record: kitRow(THEIR_PART), auth: null });
    fn()(e);
    expect(nextCount()).toBe(1);
  });
});

describe("mod_part_kits：update 新旧两个父行都要归本人", () => {
  const fn = () => handlerOf(loadHook(f), "onRecordUpdateRequest", "mod_part_kits");

  it("自己两件改件之间迁移 → 放行", () => {
    const { e, nextCount } = makeRecordEvent({ app: kitApp(), record: kitRow(MY_PART), auth: authOf({}, { id: ME }) });
    fn()(e);
    expect(nextCount()).toBe(1);
  });

  it("把别人的链接改到自己改件下（原行属他人）→ 拒绝", () => {
    const { e, nextCount } = makeRecordEvent({ app: kitApp(), record: kitRow(MY_PART, THEIR_PART), auth: authOf({}, { id: ME }) });
    expect(() => fn()(e)).toThrow();
    expect(nextCount()).toBe(0);
  });

  it("把自己的链接改到别人改件下（新行属他人）→ 拒绝", () => {
    const { e, nextCount } = makeRecordEvent({ app: kitApp(), record: kitRow(THEIR_PART, MY_PART), auth: authOf({}, { id: ME }) });
    expect(() => fn()(e)).toThrow();
    expect(nextCount()).toBe(0);
  });
});

describe("mod_part_kits：delete 查父行归属", () => {
  const fn = () => handlerOf(loadHook(f), "onRecordDeleteRequest", "mod_part_kits");

  it("删自己改件的链接 → 放行", () => {
    const { e, nextCount } = makeRecordEvent({ app: kitApp(), record: kitRow(MY_PART), auth: authOf({}, { id: ME }) });
    fn()(e);
    expect(nextCount()).toBe(1);
  });

  it("删别人改件的链接 → 拒绝且不续链", () => {
    const { e, nextCount } = makeRecordEvent({ app: kitApp(), record: kitRow(THEIR_PART), auth: authOf({}, { id: ME }) });
    expect(() => fn()(e)).toThrow();
    expect(nextCount()).toBe(0);
  });
});

/* ============================================================
 * 职责四：建改件行 = 给加工队列入队（M1 审查 A1）
 *   这一环缺了整条链就是死的：upload_jobs.createRule=null ⇒ 浏览器建不了任务行，
 *   worker 只 PATCH 不 CREATE ⇒ 没人入队就永远空转。
 *   离线能断言的：入队条件（前缀 + 有主）、任务字段、失败不上抛、恒续链。
 *   真库行为已由 scripts/verify-m1.mjs 的三条断言覆盖（本地 pb_data 16/16 实测）。
 * ============================================================ */
describe("AfterCreate×mod_parts：建行即入队", () => {
  const fn = () => handlerOf(loadHook(f), "onRecordAfterCreateSuccess", "mod_parts");
  const partRow = (glbKey: string, authorId = ME) =>
    new MockRecord({ id: "part_1", collection: "mod_parts", data: { glbKey, authorId, status: "draft" } });
  /** app.findCollectionByNameOrId 抛错 = upload_jobs 迁移没应用到这个库 */
  const brokenApp = () => {
    const app = makeApp();
    app.findCollectionByNameOrId = () => {
      throw new Error("mock: 集合不存在 upload_jobs");
    };
    return app;
  };

  it("本人前缀下的 glbKey → 入队一条 pending 任务，五个字段全对", () => {
    const app = makeApp();
    const { e, nextCount } = makeRecordEvent({ app, record: partRow("mod-parts/" + ME + "/abc.glb") });
    fn()(e);
    expect(app.saved).toHaveLength(1);
    const job = app.saved[0];
    expect(job.collection).toBe("upload_jobs");
    expect(job.data).toMatchObject({
      partId: "part_1",
      ownerId: ME,
      status: "pending",
      stage: "download",
      inputKey: "mod-parts/" + ME + "/abc.glb",
      attempts: 0,
    });
    expect(nextCount()).toBe(1);
  });

  it("没有 glbKey → 不入队（草稿可以先不带文件，别造注定失败的任务）", () => {
    const app = makeApp();
    const { e, nextCount } = makeRecordEvent({ app, record: partRow("") });
    fn()(e);
    expect(app.saved).toHaveLength(0);
    expect(nextCount()).toBe(1);
  });

  it("非 mod-parts/ 前缀的键 → 不入队（运营/种子行的 lm01/parts.glb 不在业务桶里）", () => {
    const app = makeApp();
    const { e, nextCount } = makeRecordEvent({ app, record: partRow("lm01/parts.glb") });
    fn()(e);
    expect(app.saved).toHaveLength(0);
    expect(nextCount()).toBe(1);
  });

  it("authorId 为空 → 不入队（任务行的 ownerId 是设计师查进度的唯一凭据，不能是空串）", () => {
    const app = makeApp();
    const { e, nextCount } = makeRecordEvent({ app, record: partRow("mod-parts/x/a.glb", "") });
    fn()(e);
    expect(app.saved).toHaveLength(0);
    expect(nextCount()).toBe(1);
  });

  it("入队失败（集合缺失/save 抛错）→ 不上抛、只记日志、仍续链：改件行已入库，不能让它凭空消失", () => {
    const h = loadHook(f);
    const { e, nextCount } = makeRecordEvent({ app: brokenApp(), record: partRow("mod-parts/" + ME + "/abc.glb") });
    expect(() => handlerOf(h, "onRecordAfterCreateSuccess", "mod_parts")(e)).not.toThrow();
    expect(nextCount()).toBe(1);
    expect(h.logs.join("\n")).toContain("入队失败");
  });

  it("早退路径也续链（finally 覆盖 return，铁律④）", () => {
    for (const key of ["", "lm01/parts.glb", "mod-parts/" + ME + "/a.glb"]) {
      const { e, nextCount } = makeRecordEvent({ app: makeApp(), record: partRow(key) });
      fn()(e);
      expect(nextCount()).toBe(1);
    }
  });
});

/* ============================================================
 * 职责五：删改件行 → 级联清 mod_part_kits，**保留** upload_jobs（M1 审查 B7）
 *   保留任务行是刻意的：它是 PLAN §6「上传→发布转化率」的分母真相源
 *   （迁移 1793770000 头注），删父行就抹掉"传了又撤稿"这段供给数据。
 * ============================================================ */
describe("AfterDelete×mod_parts：级联清链接、保留任务行", () => {
  const fn = () => handlerOf(loadHook(f), "onRecordAfterDeleteSuccess", "mod_parts");
  const deletedPart = () => new MockRecord({ id: "part_1", collection: "mod_parts", data: { authorId: ME } });

  it("链接行逐条 app.delete（走 PB 删除路径才有它自己的 After 钩子与广播）", () => {
    const l1 = new MockRecord({ id: "link_1", collection: "mod_part_kits", data: { partId: "part_1" } });
    const l2 = new MockRecord({ id: "link_2", collection: "mod_part_kits", data: { partId: "part_1" } });
    const app = makeApp({ byFilter: (collection) => collection === "mod_part_kits" ? [l1, l2] : [] });
    const { e, nextCount } = makeRecordEvent({ app, record: deletedPart() });
    fn()(e);
    expect(app.deleted).toEqual([l1, l2]);
    expect(nextCount()).toBe(1);
  });

  it("清作品关联记录并保留 upload_jobs（转化率分母）", () => {
    const seen: string[] = [];
    const app = makeApp({
      byFilter: (coll) => {
        seen.push(coll);
        return [];
      },
    });
    const { e, nextCount } = makeRecordEvent({ app, record: deletedPart() });
    fn()(e);
    expect(seen).toEqual(["mod_part_kits", "mod_part_likes", "mod_part_favorites"]);
    expect(app.deleted).toHaveLength(0);
    expect(nextCount()).toBe(1);
  });

  it("关联查询以绑定参数限定作品", () => {
    // 用数组收集而不是 let 变量：闭包里赋值会让 TS 把读取点收窄成 never
    const seen: Array<{ filter: string; params: Record<string, unknown>; limit: number }> = [];
    const app = makeApp({
      byFilter: (_c, filter, _s, limit, _o, params) => {
        seen.push({ filter, params, limit });
        return [];
      },
    });
    const { e } = makeRecordEvent({ app, record: deletedPart() });
    fn()(e);
    expect(seen[0]?.filter).toBe("partId = {:pid}");
    expect(seen[0]?.params).toEqual({ pid: "part_1" });
    expect(seen.every((query) => query.filter === "partId = {:pid}" && query.params.pid === "part_1")).toBe(true);
  });

  it("单行删除抛错（并发已删）→ 跳过继续，不中断整批", () => {
    const l1 = new MockRecord({ id: "link_1", collection: "mod_part_kits" });
    const l2 = new MockRecord({ id: "link_2", collection: "mod_part_kits" });
    const app = makeApp({ byFilter: (collection) => collection === "mod_part_kits" ? [l1, l2] : [] });
    app.delete = (rec: MockRecord) => {
      if (rec.id === "link_1") throw new Error("mock: 已被删");
      app.deleted.push(rec);
    };
    const { e, nextCount } = makeRecordEvent({ app, record: deletedPart() });
    expect(() => fn()(e)).not.toThrow();
    expect(app.deleted.map((r) => r.id)).toEqual(["link_2"]);
    expect(nextCount()).toBe(1);
  });

  it("查询整体抛错 → 不上抛、仍续链（父行已删，级联失败只留孤儿不留 500）", () => {
    const app = makeApp({
      byFilter: () => {
        throw new Error("mock: 查询失败");
      },
    });
    const h = loadHook(f);
    const { e, nextCount } = makeRecordEvent({ app, record: deletedPart() });
    expect(() => handlerOf(h, "onRecordAfterDeleteSuccess", "mod_parts")(e)).not.toThrow();
    expect(nextCount()).toBe(1);
    expect(h.logs.join("\n")).toContain("级联清理失败");
  });
});

describe("AfterUpdate×upload_jobs：succeeded 回写产物键到 processedKey（职责六）", () => {
  const load = () => {
    const h = loadHook(f);
    return { h, fn: handlerOf(h, "onRecordAfterUpdateSuccess", "upload_jobs") };
  };
  const job = (data: Record<string, unknown>) => new MockRecord({ collection: "upload_jobs", data });
  const OUT = "mod-parts/u/1.processed.v1.glb";

  it("succeeded + outputKey → 盖到父行 processedKey 并 save、续链", () => {
    const part = new MockRecord({ collection: "mod_parts", id: "mp1", data: { processedKey: "", pieceCount: 0 } });
    const app = makeApp({ byId: (c, id) => (c === "mod_parts" && id === "mp1" ? part : null) });
    const { h, fn } = load();
    const { e, nextCount } = makeRecordEvent({
      app,
      record: job({ status: "succeeded", outputKey: OUT, partId: "mp1", pieces: 234 }),
    });
    fn(e);
    expect(part.getString("processedKey")).toBe(OUT);
    // 11-16 分件数同批回写（卡片「N 分件」读 mod_parts.pieceCount）
    expect(part.getInt("pieceCount")).toBe(234);
    expect(app.saved).toEqual([part]);
    expect(nextCount()).toBe(1);
    expect(h.logs.join(" ")).toContain("产物键/分件数已回写");
  });

  it("status 非 succeeded（running/failed）→ 不查父行不写（重跑失败不动旧值）", () => {
    const app = makeApp({
      byId: () => {
        throw new Error("不该查父行");
      },
    });
    const { fn } = load();
    const { e, nextCount } = makeRecordEvent({
      app,
      record: job({ status: "running", outputKey: OUT, partId: "mp1" }),
    });
    fn(e);
    expect(app.saved).toHaveLength(0);
    expect(nextCount()).toBe(1);
  });

  it("succeeded 但 outputKey 空 → 不写（不把 processedKey 清成空串）", () => {
    const app = makeApp({
      byId: () => {
        throw new Error("不该查父行");
      },
    });
    const { fn } = load();
    const { e, nextCount } = makeRecordEvent({
      app,
      record: job({ status: "succeeded", outputKey: "", partId: "mp1" }),
    });
    fn(e);
    expect(app.saved).toHaveLength(0);
    expect(nextCount()).toBe(1);
  });

  it("值没变 → 不 save（worker 回写 stage 也触发本事件，别空写）", () => {
    const part = new MockRecord({ collection: "mod_parts", id: "mp1", data: { processedKey: OUT } });
    const app = makeApp({ byId: () => part });
    const { fn } = load();
    const { e, nextCount } = makeRecordEvent({
      app,
      record: job({ status: "succeeded", outputKey: OUT, partId: "mp1" }),
    });
    fn(e);
    expect(app.saved).toHaveLength(0);
    expect(nextCount()).toBe(1);
  });

  it("父行已删（findRecordById 抛错）→ 不上抛、只记日志、仍续链（任务行刻意比改件行活得久）", () => {
    const app = makeApp(); // byId 未配 → harness 按 PB 语义 throw
    const { h, fn } = load();
    const { e, nextCount } = makeRecordEvent({
      app,
      record: job({ status: "succeeded", outputKey: OUT, partId: "gone" }),
    });
    fn(e);
    expect(app.saved).toHaveLength(0);
    expect(h.logs.join(" ")).toContain("产物键/分件数回写失败");
    expect(nextCount()).toBe(1);
  });

  it("save 抛错 → 不上抛、仍续链（回写失败的最坏后果是播放端回落原始件）", () => {
    const part = new MockRecord({ collection: "mod_parts", id: "mp1", data: { processedKey: "" } });
    const app = makeApp({ byId: () => part, saveShouldThrow: () => true });
    const { h, fn } = load();
    const { e, nextCount } = makeRecordEvent({
      app,
      record: job({ status: "succeeded", outputKey: OUT, partId: "mp1" }),
    });
    fn(e);
    expect(h.logs.join(" ")).toContain("产物键/分件数回写失败");
    expect(nextCount()).toBe(1);
  });
});

describe("create：每人配额闸（M1-h，20 件 / 640MB，与 config.modQuota 两处同步）", () => {
  const fn = () => handlerOf(loadHook(f), "onRecordCreateRequest", "mod_parts");
  const rec = () =>
    new MockRecord({
      collection: "mod_parts",
      data: { title: "探针", authorId: ME, status: "draft", license: "online", glbKey: `mod-parts/${ME}/ticket-000000000000001.glb` },
    });

  it("已有 20 行 → 400 拒（含草稿：草稿也占桶字节）", () => {
    const app = makeApp({
      byFilter: (coll) => (coll === "mod_parts" ? Array.from({ length: 20 }, () => new MockRecord({ collection: coll })) : []),
    });
    const { e } = makeRecordEvent({ app, record: rec(), auth: authOf({}, { id: ME }) });
    expect(() => fn()(e)).toThrow(/20 件/);
  });

  it("succeeded 任务合计 ≥640MB → 400 拒（保守口径：换件重传旧件也计入）", () => {
    const big = new MockRecord({ collection: "upload_jobs", data: { originalBytes: 640 * 1024 * 1024 } });
    const app = makeApp({
      byFilter: (coll) => (coll === "upload_jobs" ? [big] : []),
    });
    const { e } = makeRecordEvent({ app, record: rec(), auth: authOf({}, { id: ME }) });
    expect(() => fn()(e)).toThrow(/640MB/);
  });

  it("配额内 → 放行且续链（闸不能截钩子链，铁律④）", () => {
    const small = new MockRecord({ collection: "upload_jobs", data: { originalBytes: 1024 } });
    const app = makeApp({
      byFilter: (coll) => (coll === "upload_jobs" ? [small] : coll === "mod_parts" ? [new MockRecord({ collection: coll })] : []),
    });
    const { e, nextCount } = makeRecordEvent({ app, record: rec(), auth: authOf({}, { id: ME }) });
    fn()(e);
    expect(nextCount()).toBe(1);
  });

  it("模型字节用满不影响仅保存图文草稿", () => {
    const big = new MockRecord({ collection: "upload_jobs", data: { originalBytes: 640 * 1024 * 1024 } });
    const app = makeApp({ byFilter: (coll) => coll === "upload_jobs" ? [big] : [] });
    const record = rec();
    record.set("glbKey", "");
    const { e, nextCount } = makeRecordEvent({ app, record, auth: authOf({}, { id: ME }) });
    fn()(e);
    expect(nextCount()).toBe(1);
  });

  it("超管豁免配额（运营代建/身份重建通道不能被闸死）", () => {
    const app = makeApp({
      byFilter: (coll) => (coll === "mod_parts" ? Array.from({ length: 20 }, () => new MockRecord({ collection: coll })) : []),
    });
    const { e, nextCount } = makeRecordEvent({ app, record: rec(), auth: authOf({}, { id: ADMIN_ID, superuser: true }) });
    fn()(e);
    expect(nextCount()).toBe(1);
  });
});

describe("update：B3 旧名历史（titleHistory 改名追加）", () => {
  const fn = () => handlerOf(loadHook(f), "onRecordUpdateRequest", "mod_parts");
  const row = (data: Record<string, unknown>, original: Record<string, unknown>) =>
    new MockRecord({ id: "part000000001", collection: "mod_parts", data, original });

  it("改名 → 旧标题进 titleHistory，续链", () => {
    const rec = row(
      { title: "新名", authorId: ME, status: "published" },
      { title: "旧名", authorId: ME, status: "published", titleHistory: "" }
    );
    const { e, nextCount } = makeRecordEvent({ app: makeApp(), record: rec, auth: authOf({}, { id: ME }) });
    fn()(e);
    expect(rec.getString("titleHistory")).toBe("旧名");
    expect(nextCount()).toBe(1);
  });

  it("再改 → 换行累积；连续同值不叠", () => {
    const rec = row(
      { title: "三名", authorId: ME, status: "published" },
      { title: "二名", authorId: ME, status: "published", titleHistory: "旧名\n二名" }
    );
    const { e } = makeRecordEvent({ app: makeApp(), record: rec, auth: authOf({}, { id: ME }) });
    fn()(e);
    expect(rec.getString("titleHistory")).toBe("旧名\n二名");
  });

  it("留最近 8 条（防爆列）", () => {
    const hist = Array.from({ length: 8 }, (_, i) => `名${i}`).join("\n");
    const rec = row(
      { title: "新名", authorId: ME, status: "published" },
      { title: "名8", authorId: ME, status: "published", titleHistory: hist }
    );
    const { e } = makeRecordEvent({ app: makeApp(), record: rec, auth: authOf({}, { id: ME }) });
    fn()(e);
    const lines = rec.getString("titleHistory").split("\n");
    expect(lines).toHaveLength(8);
    expect(lines[0]).toBe("名1");
    expect(lines[7]).toBe("名8");
  });

  it("标题没变 → 不写 titleHistory（补图/状态切换不误伤）", () => {
    const rec = row(
      { title: "同名", authorId: ME, status: "published" },
      { title: "同名", authorId: ME, status: "draft", titleHistory: "旧名" }
    );
    const { e } = makeRecordEvent({ app: makeApp(), record: rec, auth: authOf({}, { id: ME }) });
    fn()(e);
    expect(rec.sets.some(([k]) => k === "titleHistory")).toBe(false);
  });

  it("超管改名同样留痕（运营代改名也进旧名搜索）", () => {
    const rec = row(
      { title: "运营改", authorId: ME, status: "published" },
      { title: "作者名", authorId: ME, status: "published", titleHistory: "" }
    );
    const { e, nextCount } = makeRecordEvent({ app: makeApp(), record: rec, auth: authOf({}, { id: ADMIN_ID, superuser: true }) });
    fn()(e);
    expect(rec.getString("titleHistory")).toBe("作者名");
    expect(nextCount()).toBe(1);
  });
});

/* 单挂商品链接（迁移 1800012000，R-14 同口径）：https 白名单 + 复核位只由服务端写。 */
describe("商品链接：https 白名单与复核位", () => {
  const createFn = () => handlerOf(loadHook(f), "onRecordCreateRequest", "mod_parts");
  const updateFn = () => handlerOf(loadHook(f), "onRecordUpdateRequest", "mod_parts");
  const appWith = (isAdmin = false) =>
    makeApp({
      byId: (coll, id) =>
        coll === "users" ? new MockRecord({ id, collection: "users", data: { isAdmin } }) : null,
    });
  const createRec = (data: Record<string, unknown> = {}) =>
    new MockRecord({
      collection: "mod_parts",
      data: { title: "探针", authorId: ME, status: "draft", license: "online", ...data },
    });
  const row = (data: Record<string, unknown> = {}, original: Record<string, unknown> = {}) =>
    new MockRecord({
      collection: "mod_parts",
      data: { title: "探针", authorId: ME, status: "draft", license: "online", ...data },
      original: { title: "探针", authorId: ME, status: "draft", license: "online", ...original },
    });

  it("作者新建带合法 https → 待复核，链接/说明 trim 后落库", () => {
    const rec = createRec({ buyUrl: "  https://shop.example.com/item/1  ", buyLabel: " 淘宝现货 " });
    const { e, nextCount } = makeRecordEvent({ app: appWith(false), record: rec, auth: authOf({}, { id: ME }) });
    createFn()(e);
    expect(rec.getString("buyUrl")).toBe("https://shop.example.com/item/1");
    expect(rec.getString("buyLabel")).toBe("淘宝现货");
    expect(rec.getBool("buyNeedsReview")).toBe(true);
    expect(nextCount()).toBe(1);
  });

  it.each([
    ["javascript:", "javascript:alert(1)"],
    ["http 明文", "http://shop.example.com/item"],
    ["userinfo", "https://user:pass@shop.example.com/item"],
    ["反斜杠", "https://shop.example.com\\@evil.com"],
    ["空 host", "https:///item"],
  ])("create 拒绝 %s → 400 不续链", (_label, buyUrl) => {
    const rec = createRec({ buyUrl });
    const { e, nextCount } = makeRecordEvent({ app: appWith(false), record: rec, auth: authOf({}, { id: ME }) });
    expect(() => createFn()(e)).toThrow();
    expect(nextCount()).toBe(0);
  });

  it("管理员新建 → 视为已复核", () => {
    const rec = createRec({ buyUrl: "https://shop.example.com/item" });
    const { e } = makeRecordEvent({ app: appWith(true), record: rec, auth: authOf({ isAdmin: true }, { id: ADMIN_ID }) });
    createFn()(e);
    expect(rec.getBool("buyNeedsReview")).toBe(false);
  });

  it("作者改链 → 回待复核（客户端自带 false 无效）", () => {
    const rec = row(
      { buyUrl: "https://shop.example.com/new", buyNeedsReview: false },
      { buyUrl: "https://shop.example.com/old", buyNeedsReview: false }
    );
    const { e, nextCount } = makeRecordEvent({ app: appWith(false), record: rec, auth: authOf({}, { id: ME }) });
    updateFn()(e);
    expect(rec.getBool("buyNeedsReview")).toBe(true);
    expect(nextCount()).toBe(1);
  });

  it("作者只改说明 → 复核位保持原值", () => {
    const rec = row(
      { buyUrl: "https://shop.example.com/x", buyLabel: "新说明", buyNeedsReview: true },
      { buyUrl: "https://shop.example.com/x", buyLabel: "旧", buyNeedsReview: true }
    );
    const { e } = makeRecordEvent({ app: appWith(false), record: rec, auth: authOf({}, { id: ME }) });
    updateFn()(e);
    expect(rec.getBool("buyNeedsReview")).toBe(true);
  });

  it("作者清空链接 → 复核位跟着清掉", () => {
    const rec = row(
      { buyUrl: "", buyNeedsReview: true },
      { buyUrl: "https://shop.example.com/x", buyNeedsReview: true }
    );
    const { e } = makeRecordEvent({ app: appWith(false), record: rec, auth: authOf({}, { id: ME }) });
    updateFn()(e);
    expect(rec.getBool("buyNeedsReview")).toBe(false);
  });

  it("运营核准（只改复核位）→ false；运营改链 → 已复核", () => {
    const rec = row(
      { buyUrl: "https://shop.example.com/x", buyNeedsReview: false },
      { buyUrl: "https://shop.example.com/x", buyNeedsReview: true }
    );
    const { e } = makeRecordEvent({ app: appWith(true), record: rec, auth: authOf({ isAdmin: true }, { id: ADMIN_ID }) });
    updateFn()(e);
    expect(rec.getBool("buyNeedsReview")).toBe(false);

    const rec2 = row(
      { buyUrl: "https://shop.example.com/admin-new", buyNeedsReview: false },
      { buyUrl: "https://shop.example.com/x", buyNeedsReview: true }
    );
    const ev2 = makeRecordEvent({ app: appWith(true), record: rec2, auth: authOf({ isAdmin: true }, { id: ADMIN_ID }) });
    updateFn()(ev2.e);
    expect(rec2.getBool("buyNeedsReview")).toBe(false);
  });

  it("作者改链为 javascript: → 400 不续链", () => {
    const rec = row({ buyUrl: "javascript:alert(1)" }, { buyUrl: "https://shop.example.com/x" });
    const { e, nextCount } = makeRecordEvent({ app: appWith(false), record: rec, auth: authOf({}, { id: ME }) });
    expect(() => updateFn()(e)).toThrow();
    expect(nextCount()).toBe(0);
  });
});
