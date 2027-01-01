/** 旧版设备级键没有归属证据，不把它们归给第一个登录的人。 */
export function assemblyKey(base: string, owner: string | null) {
  return base + (owner ? ":user:" + encodeURIComponent(owner) : ":guest");
}

type Session = { modelId: string; updatedAt?: string };

export function recentSessions<T extends Session>(rows: T[], saved: T) {
  return [saved, ...rows.filter(row => row.modelId !== saved.modelId)].slice(0, 20);
}

/** 版本只按变更时间前进，不能取最大步骤。退回、重置和换排列都是有效修改。 */
export function version(row?: Session | null) {
  const time = Date.parse(row?.updatedAt ?? "");
  return Number.isFinite(time) ? time : -Infinity;
}

/** 即使本机时间慢于刚恢复的设备，也能在它的版本上继续编辑。 */
export function nextVersion(previous?: Session | null) {
  return new Date(Math.max(Date.now(), version(previous) + 1)).toISOString();
}

/** 单独文件可能不在最近 20 条中。未知版本的旧档只补缺，待提交的修改由写入队列核对。 */
export function mergeSessions<T extends Session>(
  local: T[], remote: T[], file: (id: string) => T | boolean | null, pending: ReadonlySet<string> = new Set(),
) {
  const index = new Map(local.map(row => [row.modelId, row]));
  const fresh: T[] = [];
  for (const row of remote) {
    if (pending.has(row.modelId)) continue;
    const saved = file(row.modelId);
    if (saved === true || (saved && !Number.isFinite(version(saved)))) continue;
    const existing = index.get(row.modelId);
    if ((saved || existing) && version(row) <= Math.max(version(saved || null), version(existing))) continue;
    index.set(row.modelId, row);
    fresh.push(row);
  }
  return { fresh, index: [...index.values()].sort((a, b) => version(b) - version(a)).slice(0, 20) };
}

export function sessionKeys(owner: string | null, buildConfig: { indexStorageKey: string; sessionStoragePrefix: string }) {
  return {
    pending: assemblyKey(buildConfig.indexStorageKey + ":pending", owner),
    index: assemblyKey(buildConfig.indexStorageKey, owner),
    file: (id: string) => assemblyKey(buildConfig.sessionStoragePrefix, owner) + ":" + encodeURIComponent(id),
  };
}
