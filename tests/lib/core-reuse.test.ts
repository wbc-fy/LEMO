import { afterEach, expect, it, vi } from "vitest";
import PocketBase, { BaseAuthStore } from "pocketbase";
import { createMessages } from "@lemo/community/messages";
import { createModCatalog } from "@lemo/mod-parts/catalog";

afterEach(() => vi.unstubAllGlobals());

function harness(domestic = false) {
  const client = new PocketBase("https://site.invalid", new BaseAuthStore());
  const owner = { id: "one" };
  client.authStore.save("ticket-a", null);
  const change = () => { owner.id = "two"; client.authStore.save("ticket-b", null); };
  const remoteBoot = vi.fn(async () => true);
  const archive = vi.fn(async (): Promise<never> => { throw Error("不应调用独立社区"); });
  const network = vi.fn(async () => Response.json({ ok: true, message: {} }));
  vi.stubGlobal("fetch", network);
  const parseMessage = vi.fn(() => null);
  const api = createMessages({
    pb: () => client, pbUrl: () => client.baseUrl, persistedToken: () => null,
    sessionUserId: () => owner.id, remoteBoot, sharedAccount: () => !domestic,
    domesticEdition: () => domestic, internationalEdition: () => false, internationalMail: archive,
    q: JSON.stringify, rk: () => "test", parseMessage, parseMessages: () => [],
    mapUserRow: () => { throw Error(); }, requirePhone: async () => {},
  });
  return { api, network, change, remoteBoot, archive, parseMessage, client };
}

it("国内工具端不启动发信，完整站等待启动时换号不读写新账号", async () => {
  const cn = harness(true);
  await expect(cn.api.sendMessage("peer", "text")).rejects.toThrow("不被支持");
  expect(cn.remoteBoot).not.toHaveBeenCalled();
  expect(cn.network).not.toHaveBeenCalled();
  const f = harness();
  const send = f.api.sendMessage("peer", "text");
  const hide = f.api.hideMessage("id");
  const mark = f.api.markMessagesRead("peer");
  f.change();
  await expect(send).rejects.toThrow("登录状态");
  await expect(hide).rejects.toThrow("登录状态");
  expect(await mark).toBe(0);
  expect(f.network).not.toHaveBeenCalled();
  expect(f.archive).not.toHaveBeenCalled();
});

it("配对站发信只用本站凭证，回包前换票不能把旧消息交给新会话", async () => {
  const f = harness();
  f.network.mockImplementationOnce(async () => {
    f.client.authStore.save("renewed", null);
    return Response.json({ ok: true, message: {} });
  });
  await expect(f.api.sendMessage("peer", "内容", "nonce")).rejects.toThrow("登录状态");
  expect(f.network).toHaveBeenCalledExactlyOnceWith("https://site.invalid/api/lemo/messages/send",
    expect.objectContaining({ redirect: "error", credentials: "omit", headers: expect.objectContaining({ Authorization: "Bearer ticket-a" }) }));
  expect(f.archive).not.toHaveBeenCalled();
  expect(f.parseMessage).not.toHaveBeenCalled();
});

it("改件增加新型号失败就保留原关联，不尝试在另一端写入", async () => {
  const f = harness();
  f.network.mockImplementationOnce(async () => { throw Error("写入中断"); });
  const repo = createModCatalog({
    pb: () => f.client, remoteBoot: f.remoteBoot, q: JSON.stringify, rk: () => "key",
    listRows: async () => [{ id: "relation", kitId: "old" }], offlinePart: () => null,
    mapPartRow: () => null, buildPartsFilter: () => "", cardFields: "id",
  });
  expect(await repo.syncModPartKits("item", ["new"])).toBe(false);
  expect(f.network).toHaveBeenCalledTimes(1);
  expect(f.network).toHaveBeenCalledWith("https://site.invalid/api/collections/mod_part_kits/records",
    expect.objectContaining({ method: "POST" }));
});
