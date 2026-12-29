import { reader, readOwner } from "./identity";
import { sharedAccount } from "../core/site-routing";
import { apiConfig } from "../../config";
import { sessionUserId } from "../../pocketbase";
import type { CoverStyle } from "../../types";
import { q, remoteBoot } from "../core";
import { addTag, removeTag } from "./repository";
import { ownerFilter, ownerRecord } from "../core/owner-record";
import { listAllRows, listPreview, listRowsByIds } from "../core/records";

/* ---------- M2-b 改件标签（owned_model_parts，迁移 1794700000） ----------
 * 关系链接表：藏品 × 改件（relation 字段，PB 保证目标存在 + cascadeDelete 防孤儿）；
 * 归属靠跨集合规则 ownedModelId.ownerId = 本人（零钩子）；读全公开（条目页反向展要游客可读）。
 * 自由文本兜底行 = modPartId 空 + note 非空（D4：未收录改件也能记一句）。 */
export interface OwnedModTag {
  id: string;
  modPartId: string;
  note: string;
}

export async function listModTagsByRow(rowId: string, strict = false): Promise<OwnedModTag[]> {
  try {
    // 对账需要全部标签，不能把预览上限当作已有关系总数。
    const rows = await listAllRows("owned_model_parts", "ownedModelId=" + q(rowId));
    // 国内关联 ID 不能拿到站点解释为同号改件。对账同样只看本端可修改的自由文本行。
    const visible = sharedAccount ? rows.filter(row => !row.modPartId) : rows;
    return visible.map((r) => ({
      id: String(r.id ?? ""),
      modPartId: String(r.modPartId ?? ""),
      note: String(r.note ?? ""),
    }));
  } catch (error) {
    if (strict) throw error;
    return [];
  }
}

export async function listModTagsByLegacy(legacyId: string, strict = false, owner = sessionUserId()): Promise<OwnedModTag[]> {
  if (!owner || apiConfig.backend === "mock") return [];
  if (strict) {
    const row = await ownerRecord("owned_models", owner, legacyId);
    return row ? listModTagsByRow(row.id, true) : [];
  }
  try {
    const items = await listPreview<{ id: string }>("owned_models", 2, {
      filter: ownerFilter(readOwner(owner), legacyId), fields: "id",
    }, sharedAccount ? reader(owner) : undefined);
    return items.length === 1 ? listModTagsByRow(items[0].id) : [];
  } catch { return []; }
}

/** 提交后对账同步：想要的 = modPartIds 各一行 + note 非空时一行自由文本。
 *  失败不抛（主记录已保存成功，标签缺了编辑态可补——与效果图补传同纪律），返回布尔供 toast。 */
export async function syncOwnedModTags(legacyId: string, modPartIds: string[], note: string, owner = sessionUserId()): Promise<boolean> {
  // 没有跨站改件映射，整批拒绝，不能先删除原关联再尝试写入站点 ID。
  if (sharedAccount && modPartIds.length) return false;
  const remote = await remoteBoot();
  if (!remote) return false;
  try {
    if (!owner) return false;
    const row = await ownerRecord("owned_models", owner, legacyId);
    if (!row) return false;
    const wantNote = note.trim();
    const want = new Set(modPartIds);
    const existing = await listModTagsByRow(row.id, true);
    let noteRowKept = false;
    for (const t of existing) {
      const isNote = !t.modPartId;
      const keep = isNote ? wantNote !== "" && t.note === wantNote : want.has(t.modPartId);
      if (!keep) {
        await removeTag(owner, t.id);
        continue;
      }
      if (isNote) noteRowKept = true;
      else want.delete(t.modPartId);
    }
    if (wantNote && !noteRowKept) {
      await addTag(owner, row.id, { note: wantNote });
    }
    for (const mp of want) {
      await addTag(owner, row.id, { modPartId: mp });
    }
    return true;
  } catch {
    return false;
  }
}

/** M2-c 反向展：某改件被哪些藏品挂了标签（游客可读面，含自由文本行外的结构化行） */
export interface ModPartInstance {
  id: string;
  name: string;
  cover: CoverStyle | null;
  ownerHandle: string;
  ownerName: string;
}

export async function getModPartInstances(partId: string): Promise<ModPartInstance[]> {
  if (sharedAccount) return [];
  const remote = await remoteBoot();
  // 无 mock 形态：标签是玩家真实行为数据，离线/演示期就是空，不垫假数据
  if (!remote) return [];
  try {
    const tags = await listPreview("owned_model_parts", 50, { filter: "modPartId=" + q(partId), sort: "-created" });
    const rowIds = tags.map((t) => String(t.ownedModelId ?? "")).filter(Boolean);
    if (rowIds.length === 0) return [];
    const models = await listPreview("owned_models", 50, { filter: rowIds.map(id => "id=" + q(id)).join(" || "), sort: "-created" });
    const ownerIds = [...new Set(models.map((m) => String(m.ownerId ?? "")))].filter(Boolean);
    const users = await listRowsByIds("users", ownerIds, "id,handle,name");
    const userById = new Map(users.map((u) => [String(u.id), u]));
    return models.map((m) => {
      const owner = userById.get(String(m.ownerId ?? ""));
      const coverRaw = m.cover as CoverStyle | string | null;
      const cover = typeof coverRaw === "string" ? (JSON.parse(coverRaw || "null") as CoverStyle | null) : coverRaw;
      return {
        id: String(m.id ?? ""),
        name: String(m.name ?? m.modelName ?? "藏品"),
        cover: cover ?? null,
        ownerHandle: String(owner?.handle ?? ""),
        ownerName: String(owner?.name ?? ""),
      };
    });
  } catch {
    return [];
  }
}
