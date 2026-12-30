type Wire = { owner: string; version: number; payload: string };
const endpoint = "/api/lemo/cabinet/journal";

type JournalPort = {
  cabinetOwner(id: string): string;
  sessionUserId(): string | null | undefined;
  send(path: string, options: {
    method: "GET" | "PUT"; requestKey: null; cache?: "no-store";
    query?: { known?: number }; body?: { owner: string; version: number; payload: string };
  }): Promise<Wire>;
};

export function createJournal({ cabinetOwner, sessionUserId, send }: JournalPort) {
  // 日志按当前会话读取。只有服务端确认了同一账号，调用方才能接纳回执。
  async function readJournal(id: string, known?: number) {
    if (sessionUserId() !== id) throw Error();
    const owner = cabinetOwner(id);
    const result = await send(endpoint, {
      method: "GET",
      query: known === undefined ? {} : { known },
      cache: "no-store",
      requestKey: null,
    });
    if (result.owner !== owner || cabinetOwner(id) !== owner || sessionUserId() !== id) throw Error();
    return { ...result, owner: id };
  }

  async function writeJournal(id: string, version: number, state: object) {
    if (sessionUserId() !== id) throw Error();
    const owner = cabinetOwner(id);
    const result = await send(endpoint, {
      method: "PUT",
      requestKey: null,
      body: { owner, version, payload: JSON.stringify(state) },
    });
    if (result.owner !== owner || cabinetOwner(id) !== owner || sessionUserId() !== id || result.version !== version + 1) throw Error();
    return { ...result, owner: id };
  }

  return { readJournal, writeJournal };
}
