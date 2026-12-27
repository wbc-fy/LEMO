// 旧版本把机体关联按账号存在本机，只有云端绑定成功后才能清理对应的那一件。
const storageKey = (uid: string) => "lemo.cabinet.kits.v1." + uid;

export function readLinks(uid: string): Map<string, string> {
  try {
    const entries = JSON.parse(localStorage.getItem(storageKey(uid)) ?? "[]");
    return new Map(entries.filter((pair: unknown) => Array.isArray(pair) && pair.length === 2 && pair.every(v => typeof v === "string")));
  } catch {
    return new Map();
  }
}

export function clearKitLink(ownerId: string, modelId: string) {
  const links = readLinks(ownerId);
  if (links.delete(modelId)) localStorage.setItem(storageKey(ownerId), JSON.stringify([...links]));
}
