// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { libraryRows } from "@/features/kits/libraryRows";

const state = vi.hoisted(() => ({ generation: 0, enabled: true, read: vi.fn() }));
vi.mock("@/lib/api/modparts/kitSearch", () => ({ KIT_PAGE_SIZE: 30, kitsByIds: state.read }));
vi.mock("@/lib/searchPrivacy", () => ({
  get searchGeneration() { return state.generation; }, savesSearches: () => state.enabled,
}));

const row = (id: string) => ({ id, name: "型号 " + id, sourceUrl: "https://example.org/" + id });
afterEach(() => {
  vi.restoreAllMocks();
  state.read.mockReset();
  state.enabled = true;
  state.generation++;
});

it("两页返回只补缺项，照新顺序显示，到期重新核对", async () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(1000);
  const ids = Array.from({ length: 60 }, (_, i) => String(i));
  const read = (keys: string[]) => libraryRows(keys, "甲", state.generation);
  state.read.mockImplementation(async (keys: string[]) => keys.map(row));
  await read(ids.slice(0, 30));
  await read(ids.slice(30));
  expect(await read(ids)).toEqual(ids.map(row));
  expect(state.read).toHaveBeenCalledTimes(2);
  expect(await read(["新", "12", "新", "1"])).toEqual(["新", "12", "1"].map(row));
  expect(state.read.mock.lastCall?.[0]).toEqual(["新"]);
  now.mockReturnValue(31000);
  await read(["12"]);
  expect(state.read.mock.lastCall?.[0]).toEqual(["12"]);
});

it("公开列表里没有来源链接的型号也能在返回时复用", async () => {
  const kit = { id: "gallery", name: "图库机甲" };
  state.read.mockResolvedValueOnce([kit]);
  await libraryRows([kit.id], "甲", state.generation);
  expect(await libraryRows([kit.id], "甲", state.generation)).toEqual([kit]);
  expect(state.read).toHaveBeenCalledTimes(1);
});

it("限制四页，失败、缺失、切号、清除记录和暂停记录均不会命中旧记录", async () => {
  const read = (owner = "甲") => libraryRows(["0"], owner, state.generation);
  state.read.mockImplementation(async (keys: string[]) => keys.map(row))
    .mockRejectedValueOnce(Error("断网")).mockResolvedValueOnce([]);
  await expect(read()).rejects.toThrow("断网");
  expect(await read()).toEqual([]);
  expect(await read()).toEqual([row("0")]);
  await libraryRows(Array.from({ length: 120 }, (_, i) => String(i + 1)), "甲", state.generation);
  await read();
  await read("乙");
  state.generation++;
  await read("乙");
  state.enabled = false;
  await read("乙");
  await read("乙");
  expect(state.read).toHaveBeenCalledTimes(9);
});

it("切号前的慢响应不会覆盖新账号的档案", async () => {
  let finish!: (value: unknown) => void;
  state.read.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce([row("1")]);
  const old = libraryRows(["1"], "甲", state.generation);
  await libraryRows(["1"], "乙", state.generation);
  finish([{ ...row("1"), name: "旧型号" }]);
  await old;
  expect(await libraryRows(["1"], "乙", state.generation)).toEqual([row("1")]);
  expect(state.read).toHaveBeenCalledTimes(2);
});
