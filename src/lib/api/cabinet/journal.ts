import { cabinetOwner, cabinetClient } from "./identity";
import { sessionUserId } from "@/lib/pocketbase";

type Wire = { owner: string; version: number; payload: string };
const endpoint = "/api/lemo/cabinet/journal";

// 日志按当前会话读取。只有服务端确认了同一账号，调用方才能接纳回执。
export async function readJournal(id: string, known?: number) {
  const owner = cabinetOwner(id);
  const result = await cabinetClient().send<Wire>(endpoint, {
    method: "GET",
    query: known === undefined ? {} : { known },
    cache: "no-store",
    requestKey: null,
  });
  if (result.owner !== owner || cabinetOwner(id) !== owner || sessionUserId() !== id) throw Error();
  return { ...result, owner: id };
}

export async function writeJournal(id: string, version: number, state: object) {
  if (sessionUserId() !== id) throw Error();
  const owner = cabinetOwner(id);
  const result = await cabinetClient().send<Wire>(endpoint, {
    method: "PUT",
    requestKey: null,
    body: { owner, version, payload: JSON.stringify(state) },
  });
  if (result.owner !== owner || cabinetOwner(id) !== owner || sessionUserId() !== id || result.version !== version + 1) throw Error();
  return { ...result, owner: id };
}
