import "server-only";
import { catalogVersion, pages, publicBase, readMaster, type MasterRow } from "../kitData/master.server";
import { cleanKitField as clean, indexKit, type Kit } from "../kitData/search.server";

export { hash, pages, publicBase } from "../kitData/master.server";
export { cleanKitField, compact, indexKit, type Kit } from "../kitData/search.server";

export type Snapshot = {
  kits: Map<string, Kit>;
  version: string;
  changed: number;
  removed: number;
};
export class PublicIndex {
  private current?: Snapshot;
  private pending?: Promise<Snapshot>;
  constructor(private base: string) {}
  // 同时到达的请求共享同步。只更新变化行，旧快照永不原地修改，失败不向模型注入陈旧数据。
  refresh() {
    return (this.pending ??= this.sync().finally(() => {
      this.pending = undefined;
    }));
  }
  private async sync(): Promise<Snapshot> {
    const previous = this.current?.kits;
    const signal = AbortSignal.timeout(previous ? 4500 : 10000);
    const rows = await readMaster(this.base, "knowledge", signal, previous ? "revisions" : "full");
    const kits = new Map<string, Kit>();
    const dirty = new Map<string, string>();
    for (const row of rows) {
      const old = previous?.get(row.id);
      if (old && old.updated === row.updated) kits.set(row.id, old);
      else dirty.set(row.id, row.updated);
    }
    const changed = dirty.size;
    const apply = (row: MasterRow) => {
      if (dirty.get(row.id) !== row.updated)
        throw Error("档案在同步过程中变化");
      kits.set(row.id, indexKit(row));
      dirty.delete(row.id);
    };
    if (!previous) rows.forEach(apply);
    else if (changed > 50) {
      const full = await readMaster(this.base, "knowledge", signal);
      if (full.length !== rows.length) throw Error("批量更新未完成");
      for (const row of full) {
        if (dirty.has(row.id)) apply(row);
        else if (kits.get(row.id)?.updated !== row.updated)
          throw Error("批量更新未完成");
      }
    } else if (changed) {
      const changedRows = await readMaster(this.base, "knowledge", signal, [...dirty.keys()]);
      changedRows.forEach(apply);
    }
    if (dirty.size || kits.size !== rows.length) throw Error("档案缺失");
    const removed = previous
      ? [...previous.keys()].filter((id) => !kits.has(id)).length
      : 0;
    const version = catalogVersion(rows);
    return (this.current = { kits, version, changed, removed });
  }
}

let index: PublicIndex | undefined;
export const refreshCatalog = () =>
  (index ??= new PublicIndex(publicBase())).refresh();

export async function publishedParts() {
  const rows = await pages(
    publicBase("site"),
    "mod_parts",
    "id,updated,title,fitText,status",
    'status="published"',
    AbortSignal.timeout(3000),
  );
  return rows
    .filter((r) => r.status === "published")
    .map((r) => ({
      id: r.id,
      updated: r.updated,
      title: clean(r.title),
      fit: clean(r.fitText),
    }));
}
