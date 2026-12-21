import { expect, it } from "vitest";
import { authOf, handlerOf, loadHook, makeApp, makeRecordEvent, MockRecord } from "./_harness";

const env = { LEMO_SMS_ENABLED: "1" };
const receipt = "v1." + "x".repeat(80);
const cases = [
  ["moderation", "posts", { status: "published" }],
  ["moderation", "comments", { parentId: "parent" }],
  ["moderation", "comments", { targetKind: "kit" }],
  ["moderation", "private_messages", {}],
  ["interactions", "user_interactions", { kind: "like" }],
  ["commentreactions", "comment_reactions", { emoji: "👍" }],
  ["modlikes", "mod_part_likes", {}],
  ["modparts", "mod_parts", { status: "published" }],
  ["identityguard", "collection_sets", { isPublic: true }],
] as const;

it.each(cases)("未绑定不能通过 %s 直接写 %s", (file, collection, fields) => {
  const hook = loadHook(file + ".pb.js", { env });
  const auth = Object.assign(authOf({ verified: true }), { collection: () => ({ name: "users" }) });
  const record = new MockRecord({ data: { ...fields, smsReceipt: receipt, ownerId: auth.id } });
  const ev = makeRecordEvent({ collection, record, auth, app: makeApp() });
  expect(() => handlerOf(hook, "onRecordCreateRequest", collection)(ev.e)).toThrow(/绑定手机号/);
  expect(ev.nextCount()).toBe(0);
});

it("绑定后可以互动，未绑定可以收藏", () => {
  const fn = handlerOf(loadHook("interactions.pb.js", { env }), "onRecordCreateRequest");
  for (const kind of ["like", "fav"]) {
    const auth = Object.assign(authOf({ smsReceipt: kind === "like" ? receipt : "" }), {
      collection: () => ({ name: "users" }),
    });
    const record = new MockRecord({ data: { kind, postId: "post", ownerId: auth.id } });
    const ev = makeRecordEvent({ collection: "user_interactions", record, auth, app: makeApp() });
    fn(ev.e);
    expect(ev.nextCount()).toBe(1);
  }
});

it.each(["onRecordCreateRequest", "onRecordUpdateRequest"])("%s 按父作品区分适配机体的公开编辑和草稿", event => {
  const fn = handlerOf(loadHook("modparts.pb.js", { env }), event, "mod_part_kits");
  const auth = Object.assign(authOf(), { collection: () => ({ name: "users" }) });
  const record = new MockRecord({ data: { partId: "part" }, original: { partId: "part" } });
  for (const status of ["published", "draft"]) {
    const app = makeApp({ byId: () => new MockRecord({ data: { authorId: auth.id, status } }) });
    const ev = makeRecordEvent({ collection: "mod_part_kits", record, app, auth });
    if (status === "published") expect(() => fn(ev.e)).toThrow(/绑定手机号/);
    else {
      fn(ev.e);
      expect(ev.nextCount()).toBe(1);
    }
  }
});
