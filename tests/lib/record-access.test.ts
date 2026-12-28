import { beforeEach, describe, expect, it, vi } from "vitest";
import { countRows, getById, listPage, listPreview, listRows } from "@/lib/api/core/records";
import { pbPublic } from "@/lib/pocketbase";

const { member, guest } = vi.hoisted(() => {
  function client() {
    const getList = vi.fn();
    const getOne = vi.fn();
    return { collection: vi.fn((_name: string) => ({ getList, getOne })), getList, getOne };
  }
  return { member: client(), guest: client() };
});

vi.mock("@/lib/pocketbase", () => ({ pb: () => member, pbPublic: () => guest }));

beforeEach(() => {
  vi.clearAllMocks();
});

describe("数据访问契约", () => {
  it("详情按真实主键读取，保留投影、展开、缓存、取消信号与显式请求键", async () => {
    const row = { id: "row1", items: ["model1"] };
    const signal = new AbortController().signal;
    const options = { fields: "id,items", expand: "items", cache: "no-store", signal, requestKey: "detail" } as const;
    member.getOne.mockResolvedValueOnce(row);

    expect(await getById("cabinet_stages", row.id, options)).toEqual(row);
    expect(member.collection).toHaveBeenCalledWith("cabinet_stages");
    expect(member.getOne).toHaveBeenCalledWith(row.id, expect.objectContaining(options));
    expect(member.getOne.mock.calls[0][1].signal).toBe(signal);
    expect(guest.collection).not.toHaveBeenCalled();
  });

  it("分页保留服务端元数据，空页不重算总数，也不覆盖显式的 null 请求键", async () => {
    const page = { page: 4, perPage: 12, totalItems: 29, totalPages: 3, items: [] };
    const options = { filter: 'ownerId="alice"', sort: "-created,id", fields: "id,ownerId", requestKey: null };
    guest.getList.mockResolvedValueOnce(page);

    expect(await listPage("owned_models", 4, 12, options, pbPublic())).toEqual(page);
    expect(guest.collection).toHaveBeenCalledWith("owned_models");
    expect(guest.getList).toHaveBeenCalledWith(4, 12, expect.objectContaining(options));
    expect(guest.getList.mock.calls[0][2].skipTotal).not.toBe(true);
    expect(member.collection).not.toHaveBeenCalled();
  });

  it("同一集合的并发分页请求各自拥有独立请求键", async () => {
    const page = { page: 1, perPage: 20, totalItems: 0, totalPages: 0, items: [] };
    member.getList.mockResolvedValueOnce(page).mockResolvedValueOnce(page);
    await Promise.all([listPage("posts", 1, 20), listPage("posts", 1, 20)]);

    const keys = member.getList.mock.calls.map(([, , options]) => options.requestKey);
    expect(keys).toEqual([expect.any(String), expect.any(String)]);
    expect(keys[0]).not.toBe(keys[1]);
  });

  it("预览只取指定条数的第一页，跳过总数且只返回行", async () => {
    const items = [{ id: "p1" }];
    const options = { filter: "isPublic=true", sort: "-created,id", requestKey: null };
    member.getList.mockResolvedValueOnce({ items, totalItems: -1 });

    expect(await listPreview("collection_sets", 4, options)).toEqual(items);
    expect(member.collection).toHaveBeenCalledWith("collection_sets");
    expect(member.getList).toHaveBeenCalledWith(1, 4, expect.objectContaining({ ...options, skipTotal: true }));
    expect(member.getList).toHaveBeenCalledTimes(1);
  });

  it("计数只请求一个主键，返回服务端总数", async () => {
    const filter = "status='published'";
    member.getList.mockResolvedValueOnce({ items: [{ id: "p1" }], totalItems: 235 });

    expect(await countRows("posts", filter)).toBe(235);
    expect(member.collection).toHaveBeenCalledWith("posts");
    expect(member.getList).toHaveBeenCalledWith(1, 1, expect.objectContaining({ filter, fields: "id" }));
    expect(member.getList.mock.calls[0][2].skipTotal).not.toBe(true);
  });

  it("显式匿名读取详情、预览和计数时不借用登录态", async () => {
    guest.getOne.mockResolvedValueOnce({ id: "p1" });
    guest.getList.mockResolvedValueOnce({ items: [] }).mockResolvedValueOnce({ totalItems: 0 });
    const client = pbPublic();
    await getById("posts", "p1", {}, client);
    await listPreview("posts", 4, {}, client);
    expect(await countRows("posts", "", client)).toBe(0);
    expect(guest.getOne).toHaveBeenCalledTimes(1);
    expect(guest.getList).toHaveBeenCalledTimes(2);
    expect(member.collection).not.toHaveBeenCalled();
  });

  it("底层保留原错误，交给各业务决定降级或重试", async () => {
    const missing = { status: 404 };
    const unavailable = { status: 503 };
    member.getOne.mockRejectedValueOnce(missing);
    member.getList.mockRejectedValueOnce(unavailable).mockRejectedValueOnce(unavailable).mockRejectedValueOnce(unavailable);
    await expect(getById("posts", "missing")).rejects.toBe(missing);
    await expect(listPage("posts", 1, 24)).rejects.toBe(unavailable);
    await expect(listPreview("posts", 4)).rejects.toBe(unavailable);
    await expect(countRows("posts")).rejects.toBe(unavailable);
  });

  it("兼容旧 listRows 的位置参数及首批 200 条上限", async () => {
    const items = [{ id: "p1" }];
    member.getList.mockResolvedValueOnce({ items });
    const filter = "status='published'";
    expect(await listRows("posts", filter, "-time", "id,title")).toEqual(items);
    expect(member.getList).toHaveBeenCalledWith(1, 200, expect.objectContaining({
      filter, sort: "-time", fields: "id,title", skipTotal: true,
    }));
    expect(member.getList).toHaveBeenCalledTimes(1);
  });
});
