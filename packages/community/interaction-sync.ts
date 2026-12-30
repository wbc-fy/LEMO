type InteractionKind = "like" | "fav";
type Options = { headers: { Authorization: string }; requestKey: string };
type Port = {
  sessionUserId(): string | null;
  token(): string;
  allowed(kind: InteractionKind, id: string, active: boolean): boolean;
  q(value: string): string;
  rk(): string;
  isUniqueConflict(error: unknown): boolean;
  records(): {
    getFirstListItem(filter: string, options: Options): Promise<{id: string}>;
    create(data: { ownerId: string; kind: InteractionKind; postId: string }, options: Options): Promise<unknown>;
    delete(id: string, options: Options): Promise<unknown>;
  };
  list(ownerId: string): Promise<Record<string, unknown>[]>;
  completeInteraction(owner: string, kind: InteractionKind, id: string, active: boolean): void;
  readInteractionIds(kind: InteractionKind, owner: string): string[];
  readPendingInteractions(owner: string, kind: InteractionKind): Record<string, boolean>;
  writeInteractionIds(kind: InteractionKind, owner: string, ids: string[]): void;
  notify(): void;
};

export function createInteractionSync({ sessionUserId, token, allowed, q, rk, isUniqueConflict, records, list,
  completeInteraction, readInteractionIds, readPendingInteractions, writeInteractionIds, notify }: Port) {
  /** 互动写穿按发起时的账号鉴权，换号后留在原账号待同步。 */
  async function syncInteraction(kind: InteractionKind, postId: string, active: boolean, ownerId: string): Promise<boolean> {
    if (sessionUserId() !== ownerId) return false;
    if (!allowed(kind, postId, active)) return false;
    const original = token();
    const current = () => sessionUserId() === ownerId && token() === original;
    const options = { headers: { Authorization: original }, requestKey: rk() };
    const filter = `ownerId=${q(ownerId)} && kind=${q(kind)} && postId=${q(postId)}`;
    try {
      const collection = records();
      const existing = await collection.getFirstListItem(filter, options).catch((err: unknown) => {
        if ((err as { status?: number })?.status === 404) return null;
        throw err;
      });
      if (!current()) return false;
      if (active && !existing) {
        await collection.create({ ownerId, kind, postId }, options).catch((err: unknown) => {
          if (!isUniqueConflict(err)) throw err;
        });
      } else if (!active && existing) {
        await collection.delete(existing.id, options).catch((err: unknown) => {
          if ((err as { status?: number })?.status !== 404) throw err;
        });
      }
      if (!current()) return false;
      completeInteraction(ownerId, kind, postId, active);
      return true;
    } catch {
      return false;
    }
  }

  let favoriteReadFailureOwner: string | null = null;

  function hasFavoriteReadFailure(ownerId: string): boolean {
    return favoriteReadFailureOwner === ownerId;
  }

  /** 服务端账号真值与本账号待同步意图合并，取消操作也保留到确认。 */
  async function refreshInteractionIds(ownerId: string, kinds: readonly InteractionKind[]): Promise<boolean> {
    if (sessionUserId() !== ownerId) return false;
    const before = kinds.map((kind) => ({
      ids: new Set(readInteractionIds(kind, ownerId)),
      pending: readPendingInteractions(ownerId, kind),
    }));
    try {
      const rows = await list(ownerId);
      if (sessionUserId() !== ownerId) return false;
      for (const [index, kind] of kinds.entries()) {
        const ids = new Set(rows.flatMap((r) => r.kind === kind && typeof r.postId === "string" ? [r.postId] : []));
        for (const [id, active] of Object.entries(before[index].pending)) {
          if (active) ids.add(id);
          else ids.delete(id);
        }
        // 保留查询期间已经在本机生效的操作，包括刚确认后退出待同步队列的变更。
        const current = new Set(readInteractionIds(kind, ownerId));
        for (const id of before[index].ids) if (!current.has(id)) ids.delete(id);
        for (const id of current) if (!before[index].ids.has(id)) ids.add(id);
        for (const [id, active] of Object.entries(readPendingInteractions(ownerId, kind))) {
          if (active) ids.add(id);
          else ids.delete(id);
        }
        writeInteractionIds(kind, ownerId, [...ids]);
      }
      if (kinds.includes("fav")) favoriteReadFailureOwner = null;
      return true;
    } catch {
      // 拉取失败保留本账号的本地副本。
      if (sessionUserId() === ownerId && kinds.includes("fav")) favoriteReadFailureOwner = ownerId;
      return false;
    } finally {
      if (sessionUserId() === ownerId) notify();
    }
  }

  async function reconcileInteractions(ownerId: string): Promise<void> {
    const kinds = ["like", "fav"] as const;
    await refreshInteractionIds(ownerId, kinds);
    for (const kind of kinds) {
      for (const [id, active] of Object.entries(readPendingInteractions(ownerId, kind))) {
        if (sessionUserId() !== ownerId) return;
        if (readPendingInteractions(ownerId, kind)[id] === active) {
          await syncInteraction(kind, id, active, ownerId);
        }
      }
    }
  }

  return { syncInteraction, refreshInteractionIds, hasFavoriteReadFailure, reconcileInteractions };
}
