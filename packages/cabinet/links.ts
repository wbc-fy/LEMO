// 无前缀的是本地目录。异站关系只允许由已经读取过的关系行保留或解除。
export const unavailable = "该关联在国内版无法查看";
export const siteLink = (id: string) => /^(part|kit):[a-z0-9]{15}$/.test(id);
export const retainedLink = (id: string) => /^(hidden|hidden-kit|local):[a-zA-Z0-9_-]{1,64}$/.test(id);
export const siteKit = (id: string) => id.startsWith("kit:");
export const kitReference = (id: string) => siteKit(id) || id.startsWith("hidden-kit:");
// 共享目录与本站专属型号互斥，换型号不清理其他改件或市场选品。
export const withoutKit = (ids: string[]) => ids.filter(id => !kitReference(id));
export function selectSiteKit(ids: string[], id: string) {
  const parts = withoutKit(ids);
  return { kitId: "", modPartIds: id ? [...parts, id] : parts };
}
// 主表字段只接受原库编号。离线旧任务无法判断标题和图片来源时保留现场，不自动改写。
export function validModelLinks(kitId: string | undefined, ids: readonly string[]) {
  return !kitId?.includes(":") && ids.filter(kitReference).length + Number(!!kitId) <= 1 &&
    ids.every(id => !kitReference(id) || siteLink(id) || retainedLink(id));
}

export const partCountOf = (ids: string[]) => withoutKit(ids).length;

export function relationKey(row: { id: string; siteRef?: string; modPartId?: string }, paired: boolean) {
  if (row.siteRef) return paired && siteLink(row.siteRef) ? row.siteRef : (siteKit(row.siteRef) ? "hidden-kit:" : "hidden:") + row.id;
  if (row.modPartId) return paired ? "local:" + row.modPartId : row.modPartId;
  return "";
}

export function changes(rows: {id:string; modPartId:string; note:string}[], selected: string[], note: string,
  baseline?: readonly string[]) {
  const want = new Set(selected);
  const remove: string[] = [];
  let addNote = note.trim();
  for (const row of rows) {
    if (!row.modPartId) {
      if (addNote && row.note === addNote) addNote = "";
      else remove.push(row.id);
    } else if (!want.delete(row.modPartId)) {
      // 不能把另一个标签页刚增加的关联或旧客户端不认识的关联当作主动解除。
      if (baseline ? baseline.includes(row.modPartId) : !retainedLink(row.modPartId) && !siteLink(row.modPartId)) remove.push(row.id);
    }
  }
  if ([...want].some(retainedLink)) throw Error("关联已变化，请刷新");
  return { add: [...want], remove, addNote };
}

/** 快捷选择只添加关联，不执行完整编辑中的替换和解除。 */
export function quickBinding(id: string, paired: boolean, current: unknown, parts: string[]) {
  if (id.includes(":") && !(paired && siteKit(id) && siteLink(id))) throw Error("无效的型号关联");
  if (id && parts.some(key => kitReference(key) && key !== id)) throw Error("关联已变化，请刷新");
  if (!siteKit(id)) return "catalog";
  if (current) throw Error("关联已变化，请刷新");
  return parts.includes(id) ? "unchanged" : "add";
}
