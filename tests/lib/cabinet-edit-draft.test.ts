// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { ADD_ITEM_DEFAULT } from "@/lib/formSchemas";
import type { OwnedModel } from "@/lib/types";
import { editKeyFor, makeEditDraft, readEditDraft, restoreValues, writeEditDraft } from "@/features/cabinet/editDraft";

const item = { ownerId: "alice", id: "same", baseUpdated: "v1" } as OwnedModel;
const key = editKeyFor(item.ownerId, item.id);
const values = { ...ADD_ITEM_DEFAULT, name: "原名", note: "私人内容", isPublic: false };
const edit = { ...values, brand: "新品牌", modNote: "加装", modPartIds: ["a"], isPublic: true };
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

it("恢复只修改用户动过的字段，旧稿不扩大可见范围，不覆盖新版本的标签", () => {
  const draft = makeEditDraft(item, values, edit, true, "保留");
  const cloud = { ...values, name: "云端名称", modPartIds: ["b"], modNote: "已更新" };
  expect(restoreValues(draft, cloud, "v2", true)).toEqual({ ...cloud, brand: edit.brand });
  expect(restoreValues(draft, cloud, "v1", true)).toMatchObject({ modNote: "加装", modPartIds: ["a"], isPublic: false });
  expect(restoreValues(draft, cloud, "v1", false)).toMatchObject({ modNote: "已更新", modPartIds: ["b"] });
  const privateEdit = makeEditDraft(item, edit, values, true, "");
  expect(restoreValues(privateEdit, edit, "v1", true).isPublic).toBe(false);
});

it("旧版文字草稿可恢复，换账号、换藏品不会串稿，存储失败不抹掉原稿", async () => {
  const legacy = { base: "v1", values: edit, changed: ["brand"], tagsLoaded: false };
  localStorage.setItem(key, JSON.stringify(legacy));
  vi.stubGlobal("indexedDB", { open() { throw Error("空间不足"); } });
  expect(await readEditDraft(key)).toEqual(legacy);
  await expect(readEditDraft(editKeyFor("bob", item.id))).rejects.toThrow("空间不足");
  await expect(readEditDraft(editKeyFor("alice", "different"))).rejects.toThrow("空间不足");
  await expect(writeEditDraft(key, makeEditDraft(item, values, edit, false, ""))).rejects.toThrow("空间不足");
  expect(await readEditDraft(key)).toEqual(legacy);
});

it("拒绝把丢失或损坏的文件当作可恢复的照片", async () => {
  localStorage.setItem(key, JSON.stringify({
    values, changed: [], album: { original: [], keep: [], files: [{}], coverIndex: 0 },
  }));
  vi.stubGlobal("indexedDB", { open() { throw Error("不可读"); } });
  await expect(readEditDraft(key)).rejects.toThrow("草稿不完整");
});
