// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";
import { listAlbums, removeAlbum, setAlbumLead, uploadAlbum } from "@/lib/api/cabinet/albums";
import { getGuestbookRecord, setGuestbookClosed } from "@/lib/api/cabinet/guestbook";
import { readJournal, writeJournal } from "@/lib/api/cabinet/journal";

const db = vi.hoisted(() => ({
  current: "a", persisted: "a",
  send: vi.fn(), getOne: vi.fn(), getFullList: vi.fn(), getFirstListItem: vi.fn(),
  create: vi.fn(), update: vi.fn(), delete: vi.fn(),
}));
vi.mock("@/lib/pocketbase", () => ({
  sessionUserId: () => db.current, persistedUserId: () => db.persisted,
  pb: () => ({ send: db.send, collection: () => db }),
}));
vi.mock("@/lib/api/core", () => ({ q: JSON.stringify, rk: () => "key" }));

const job = { id: "batch1", owner: "a", model: "item1", title: "图集", published: false, files: [] };
const append = { ...job, append: "album1", base: ["original.jpg"] };
const row = { model: job.model, ownerId: job.owner, published: false, photo: append.base };

beforeEach(() => {
  vi.resetAllMocks();
  db.current = db.persisted = "a";
});

it("追加成功后丢了回包，重试认出该批次，不重复上传", async () => {
  db.getOne.mockResolvedValueOnce(row).mockResolvedValueOnce({ ...row, photo: [...row.photo, "abatch1_0.jpg"] });
  db.update.mockRejectedValueOnce(Error("offline"));
  await expect(uploadAlbum(append, new FormData())).rejects.toThrow("offline");
  await expect(uploadAlbum(append, new FormData())).resolves.toBe(true);
  expect(db.update).toHaveBeenCalledTimes(1);
});

it.each([{ ownerId: "b" }, { model: "other" }, { published: true }, { photo: ["changed"] }])(
  "追加前发现图集改变 %j，保留任务且不覆盖", async patch => {
    db.getOne.mockResolvedValue({ ...row, ...patch });
    await expect(uploadAlbum(append, new FormData())).rejects.toThrow("changed");
    expect(db.update).not.toHaveBeenCalled();
  },
);

it("读取图集期间另一标签切号，不再追加", async () => {
  db.getOne.mockImplementation(async () => { db.persisted = "b"; return row; });
  await expect(uploadAlbum(append, new FormData())).resolves.toBe(false);
  expect(db.update).not.toHaveBeenCalled();
});

it("新图集用固定编号，只有同人同藏品的记录可确认丢失回包", async () => {
  db.create.mockRejectedValue({ status: 400 });
  db.getOne.mockResolvedValueOnce({ ...row, ownerId: "b" }).mockResolvedValueOnce(row);
  const form = new FormData();
  await expect(uploadAlbum(job, form)).rejects.toMatchObject({ status: 400 });
  expect(form.get("id")).toBe(job.id);
  expect(form.get("ownerId")).toBe("a");
  await expect(uploadAlbum(job, form)).resolves.toBe(true);
  expect(db.getOne).toHaveBeenLastCalledWith(job.id, { requestKey: "key" });
});

it("访客只查已发布图集，留言簿状态缺失不能当成开放", async () => {
  await listAlbums("id", false);
  expect(db.getFullList).toHaveBeenCalledWith({ filter: 'model="id" && published=true', sort: "-created,-id", requestKey: "key" });
  db.getFirstListItem.mockResolvedValue({ id: "row" });
  await expect(getGuestbookRecord("a", "model")).rejects.toThrow();
});

it("切号后不能用旧页面发起图集、留言或日志写入", async () => {
  db.current = "b";
  await expect(setGuestbookClosed("a", "row", true)).rejects.toThrow();
  await expect(setAlbumLead("a", job.model, [])).rejects.toThrow();
  await expect(removeAlbum("a", "album")).rejects.toThrow();
  await expect(writeJournal("a", 4, {})).rejects.toThrow();
  expect(db.send).not.toHaveBeenCalled();
  expect(db.update).not.toHaveBeenCalled();
  expect(db.delete).not.toHaveBeenCalled();
});

it("日志保留已知版本 0，忽略切号后返回的内容", async () => {
  db.send.mockImplementation(async () => { db.current = "b"; return { owner: "a", version: 0 }; });
  await expect(readJournal("a", 0)).rejects.toThrow();
  expect(db.send).toHaveBeenCalledWith("/api/lemo/cabinet/journal", {
    method: "GET", query: { known: 0 }, cache: "no-store", requestKey: null,
  });
});

it("日志仅接受同账号且版本递增一步的写入回执", async () => {
  db.send.mockResolvedValueOnce({ owner: "b", version: 5 }).mockResolvedValueOnce({ owner: "a", version: 6 })
    .mockResolvedValueOnce({ owner: "a", version: 5 });
  await expect(writeJournal("a", 4, {})).rejects.toThrow();
  await expect(writeJournal("a", 4, {})).rejects.toThrow();
  await expect(writeJournal("a", 4, {})).resolves.toMatchObject({ version: 5 });
});
