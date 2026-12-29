import { reader, readOwner, siteRow, cabinetOwner } from "./identity";
import { sharedAccount } from "../core/site-routing";
import { requirePhone } from "@/lib/phoneGate";
import { findPublicModel, publicModelRows, saveStage, showcaseRows } from "./repository";
import { ownedModelSchema, parseRow, virtualCollectibleSchema } from "../../schemas";
import type { OwnedModel, VirtualCollectible } from "../../types";
import { currentOwnerId, derivePhotoList, q, remoteBoot, withId } from "../core";
import type { Row } from "../core";
import { listPreview } from "../core/records";
import { withPhotos, mapOwned, mapRows } from "./mapper";
import { getOwnedModels } from "./queries";

/** 只为分享页补齐跨页引用。服务器不带柜主会话，归属与业务 ID 同时匹配。 */
export async function getShowcaseReferences(owner: string, keys: string[]) {
  const refs: (OwnedModel | VirtualCollectible)[] = [];
  const ids = [...new Set(keys)];
  if (typeof window !== "undefined") return refs;
  for (let i = 0; i < ids.length; i += 24) {
    const batch = ids.slice(i, i + 24);
    for (const table of ["owned_models", "virtual_collectibles"] as const) {
      const rows = await showcaseRows(table, owner, batch);
      for (const row of rows) {
        if (table === "owned_models") {
          const item = parseRow(ownedModelSchema, withId(siteRow(row)));
          if (item) refs.push(withPhotos(row,item));
        } else {
          const item = parseRow(virtualCollectibleSchema, withId(siteRow(row)));
          if (item) refs.push(withPhotos(row,item));
        }
      }
    }
  }
  return refs;
}

/** R-10：收藏集详情只按引用 id 取藏品，不再拉用户全量展柜。 */
export async function getOwnedModelsByIds(ownerId: string, ids: string[]): Promise<OwnedModel[]> {
  if (!ids.length) return [];
  if (!(await remoteBoot())) {
    const references = new Set(ids);
    return (await getOwnedModels(ownerId)).filter(m => references.has(m.id) && m.isPublic && !m.reviewKey);
  }
  const unique = [...new Set(ids.filter((id) => /^[a-zA-Z0-9]{15}$/.test(id)))];
  if (!unique.length) return [];
  const out: OwnedModel[] = [];
  for (let i = 0; i < unique.length; i += 50) {
    const chunk = unique.slice(i, i + 50);
    try {
      const rows = await publicModelRows(ownerId, chunk);
      out.push(...mapRows(rows, mapOwned));
    } catch {
      /* 单块失败不阻塞其余；页面按缺失处理 */
    }
  }
  return out;
}

/**
 * 服务器单件实体藏品（分享页 /u/[handle]/collectibles/[id] 与分享前置探测的唯一读取口）。
 *
 * 与 getOwnedModels 的关键差别——**只讲服务器事实**：不并 localStorage 本机副本、
 * 不垫 om1-om11 演示种子、不走 result() 的 250ms 演示延迟。理由：分享页的读者是访客，
 * 本机独有的件与演示种子在访客端根本不存在；页面若给本地演示垫 mock，就会出现
 * 「探测说没同步、页面却渲染得出来」的自相矛盾。查无 → undefined → 页面 notFound，
 * 就是诚实语义（同 getCollectionSet 生产远程无此集返回 undefined 的先例）。
 *
 * 按柜主和公开状态筛选。与 withId 一致，仅 legacyId 为空的旧记录按真实 id 匹配，
 * 绑上 handle 解析出的 ownerId 才能杜绝「拿别人的 handle 拼别人的展品 id 也能开」。
 */
async function fetchServerOwnedModel(
  ownerId: string,
  legacyId: string
): Promise<OwnedModel | undefined> {
  if (!(await remoteBoot())) return undefined;
  try {
    const row = await findPublicModel(ownerId, legacyId);
    if (!row) return undefined;
    const parsed = parseRow(ownedModelSchema, withId(siteRow(row)));
    return parsed ? withPhotos(row, parsed) : undefined;
  } catch {
    return undefined; // 查无行（getFirstListItem 无匹配即抛）与网络失败同口径：当作"没有"
  }
}

/** 分享页读取端（RSC 可直接调：不读 localStorage，匿名访客按公开规则读） */
export async function getPublicOwnedModel(
  ownerId: string,
  legacyId: string
): Promise<OwnedModel | undefined> {
  return fetchServerOwnedModel(ownerId, legacyId);
}

/**
 * 分享前置探测：这件在服务器上到底有没有行（批次14）。
 * 假阳性的代价是「链接发出去对方看到 404」，所以分享按钮必须先探再复制；
 * 与页面共用同一个 fetchServerOwnedModel，绝不另写一条 filter（防两侧判定漂移）。
 */
export async function isOwnedModelOnServer(ownerId: string, legacyId: string): Promise<boolean> {
  return (await fetchServerOwnedModel(ownerId, legacyId)) !== undefined;
}

/** 通过关联单独取展台，避免首屏分页截断。排序按关联键，图片与隐私走原有记录 API。 */
export async function getCabinetStage(owner: string): Promise<OwnedModel[]> {
  if (!(await remoteBoot())) return [];
  try {
    const [stage] = await listPreview<{ items: string[]; expand?: { items?: Row[] } }>("cabinet_stages", 1, {
      filter: "owner=" + q(readOwner(owner)), expand: "items", cache: "no-store",
    }, sharedAccount ? reader(owner) : undefined);
    if (!stage || !Array.isArray(stage.items)) return [];
    const rows = new Map(stage.expand?.items?.map(row => [row.id, row]));
    return stage.items.flatMap(id => {
      const row = rows.get(id);
      if (!row || row.ownerId !== readOwner(owner) || !derivePhotoList(row).length) return [];
      const model = parseRow(ownedModelSchema, withId(siteRow(row)));
      return model ? [withPhotos(row, model)] : [];
    });
  } catch {
    // 旧后端或网络中断时仍可浏览。写入时服务端会核对旧顺序，防止意外覆盖。
    return [];
  }
}

export async function saveCabinetStage(owner: string, previous: string[], ids: string[]) {
  if (!(await remoteBoot()) || currentOwnerId() !== owner) throw new Error("登录后才能同步展台");
  if (ids.some(id => !previous.includes(id))) await requirePhone();
  if (sharedAccount) cabinetOwner(owner);
  await saveStage(previous, ids);
}
