import { pb, sessionUserId } from "@/lib/pocketbase";

type Wire = { owner: string; version: number; payload: string };
const endpoint = "/api/lemo/cabinet/journal";

// 日志按当前会话读取。只有服务端确认了同一账号，调用方才能接纳回执。
export async function readJournal(id: string, known?: number) {
  const result = await pb().send<Wire>(endpoint, {
    method: "GET",
    query: known === undefined ? {} : { known },
    cache: "no-store",
    requestKey: null,
  });
  if (result.owner !== id || sessionUserId() !== id) throw Error();
  return result;
}

export async function writeJournal(id: string, version: number, state: object) {
  if (sessionUserId() !== id) throw Error();
  const result = await pb().send<Wire>(endpoint, {
    method: "PUT",
    requestKey: null,
    body: { owner: id, version, payload: JSON.stringify(state) },
  });
  if (result.owner !== id || result.version !== version + 1) throw Error();
  return result;
}
