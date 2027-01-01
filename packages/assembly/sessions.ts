/** 旧版设备级键没有归属证据，不把它们归给第一个登录的人。 */
export function assemblyKey(base: string, owner: string | null) {
  return base + (owner ? ":user:" + encodeURIComponent(owner) : ":guest");
}

type Session = { modelId: string };

export function recentSessions<T extends Session>(rows: T[], saved: T) {
  return [saved, ...rows.filter(row => row.modelId !== saved.modelId)].slice(0, 20);
}

/** 单独存档可能比最近 20 条索引更完整，远端只补缺。 */
export function mergeSessions<T extends Session>(local: T[], remote: T[], hasFile: (id: string) => boolean) {
  const known = new Set(local.map(row => row.modelId));
  const fresh = remote.filter(({ modelId }) => {
    if (known.has(modelId) || hasFile(modelId)) return false;
    known.add(modelId);
    return true;
  });
  return { fresh, index: [...local, ...fresh].slice(0, 20) };
}

export function sessionKeys(owner: string | null, buildConfig: { indexStorageKey: string; sessionStoragePrefix: string }) {
  return {
    index: assemblyKey(buildConfig.indexStorageKey, owner),
    file: (id: string) => assemblyKey(buildConfig.sessionStoragePrefix, owner) + ":" + encodeURIComponent(id),
  };
}
