import type PocketBase from "pocketbase";
import type { Row } from "@lemo/api-client/records";
import type { ModPart } from "@lemo/api-client/domain";
import { kitIndex, linkChanges } from "./links";

export function createModCatalog({ pb, q, rk, remoteBoot, listRows, offlinePart, mapPartRow, buildPartsFilter, cardFields }: {
  pb(): PocketBase;
  q(value: string): string;
  rk(): string;
  remoteBoot(): Promise<boolean>;
  listRows(table: string, filter: string, sort?: string, fields?: string): Promise<Row[]>;
  offlinePart(id: string): ModPart | null;
  mapPartRow(row: Row, kits: Map<string, string[]>, authors: Map<string, Row>): ModPart | null;
  buildPartsFilter(query: { partIds: string[] }): string;
  cardFields: string;
}) {
  /**
   * B3 详情/体验浮层按需取全量：单行 getOne（规则拦草稿/下架/他人私密 → 404 → null）
   * + 本行机体链接 + 作者单行。列表摘要缺的 placement/displayBody/intro 在这里补齐。
   */
  async function getModPartPublic(partId: string): Promise<ModPart | null> {
    const remote = await remoteBoot();
    if (!remote) return offlinePart(partId);
    try {
      const raw = await pb().collection("mod_parts").getOne<Row>(partId, { requestKey: rk() });
      const [links, author] = await Promise.all([
        listRows("mod_part_kits", `partId=${q(partId)}`),
        pb()
          .collection("users")
          .getOne<Row>(String(raw.authorId ?? ""), { requestKey: rk() })
          .catch(() => null),
      ]);
      const authorById = new Map(author ? [[String(author.id), author]] : []);
      return mapPartRow(raw, kitIndex(links), authorById);
    } catch {
      return null;
    }
  }

  /** 收藏列表只读取仍公开的摘要，不向失效条目返回标题或图片。 */
  async function getPublishedModPartsByIds(ids: string[]): Promise<ModPart[]> {
    const parts: ModPart[] = [];
    for (let offset = 0; offset < ids.length; offset += 25) {
      const rows = await listRows("mod_parts", buildPartsFilter({ partIds: ids.slice(offset, offset + 25) }), "", cardFields);
      const authorIds = [...new Set(rows.flatMap((row) => typeof row.authorId === "string" ? [row.authorId] : []))];
      const authors = authorIds.length
        ? await listRows("users", authorIds.map((id) => `id=${q(id)}`).join(" || "), "", "id,name,handle,official,avatar,collectionId,collectionName")
        : [];
      const authorById = new Map(authors.map((row) => [String(row.id), row]));
      for (const row of rows) {
        const part = mapPartRow(row, new Map(), authorById);
        if (part?.status === "published") parts.push(part);
      }
    }
    return parts;
  }

  /**
   * B3 增量关联已收录机体：续编表单机体多选的落库（diff 现有链接增删）。
   * 写规则已放开登录本人 + 钩子校验父行归属（1793770003），无需新写通道；
   * fitText 自填文本不动（保留教义），链接表只承载已收录机体的真关联。
   */
  async function syncModPartKits(partId: string, kitIds: string[]): Promise<boolean> {
    const remote = await remoteBoot();
    if (!remote) return false;
    try {
      const existing = await listRows("mod_part_kits", `partId=${q(partId)}`);
      const changes = linkChanges(existing, kitIds);
      // 新关系成功后才删除旧关系，重试从最新集合继续。
      for (const kitId of changes.create) await pb().collection("mod_part_kits").create({ partId, kitId });
      for (const id of changes.remove) await pb().collection("mod_part_kits").delete(id);
      return true;
    } catch {
      return false;
    }
  }

  return {
    getModPartPublic, getPublishedModPartsByIds, syncModPartKits,
  };
}
