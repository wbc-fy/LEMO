import entries from "./kitCatalogNotes.json" with { type: "json" };
import type { CatalogNote } from "./kitReferences";

// 全库正文仅由服务端读取。页面只传当前 ID 的候选，客户端再核对厂商和原名。
const catalog: Record<string, CatalogNote> = entries;
export function catalogNote(id: string): CatalogNote | undefined {
  return Object.hasOwn(catalog, id) ? catalog[id] : undefined;
}
