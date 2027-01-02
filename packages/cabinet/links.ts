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

export type KitChange = { expected: string[]; next: string; keep: string };
type Link = { id: string; modPartId: string };

// 完整编辑中的型号替换随主记录一起提交。旧关联只能用读取时的行号确认，不能
// 根据提交时的最新关系推断解除意图。单条显式解除继续用原 DELETE ?unlink=行号。
export function kitChangeForEdit(rows: readonly Link[], kitId: string | undefined, selected: readonly string[], verifyCurrent = false): KitChange | undefined {
  if (!validModelLinks(kitId, selected)) throw Error("请重新选择型号");
  const previous = rows.filter(link => kitReference(link.modPartId));
  const target = selected.find(kitReference);
  const kept = previous.find(link => link.modPartId === target);
  // 照片或封面重试需核对刚确认的行号，即便型号未再变化。不能让另一个设备的替换被旧表单覆盖。
  if (!verifyCurrent) {
    if (previous.length <= 1 && (kept || (!target && !kitId))) return;
    if (!target && !previous.length) return;
  }
  if (target && !kept && !siteKit(target)) throw Error("关联已变化，请刷新");
  return { expected: previous.map(link => link.id), next: kept ? "" : target ?? "", keep: kept?.id ?? "" };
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
  if (current && current !== id) throw Error("关联已变化，请刷新");
  if (!siteKit(id)) return "catalog";
  if (current) throw Error("关联已变化，请刷新");
  return parts.includes(id) ? "unchanged" : "add";
}

// 只允许打开时的自由文本行和本次已写入的目标。新增成功、删除前断网可以继续对账。
type NoteRow = { id:string; modPartId:string; note:string };
// 两端不依赖分页顺序。历史多行只有完整显示且用户实际改动后才合并。
export function noteText(rows: readonly NoteRow[]) {
  return rows.filter(r => !r.modPartId).sort((a,b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
    .map(r => r.note.trim()).join(" / ");
}

export function noteCompatible(before: readonly NoteRow[], current: readonly NoteRow[], target: string) {
  const old = before.filter(r => !r.modPartId);
  const now = current.filter(r => !r.modPartId);
  const desired = target.trim();
  if (now.length === (desired ? 1 : 0) && (!desired || now[0].note === desired)) return true;
  // 中断时可能已删除部分旧行。只有目标已写入或明确清空，才允许缺行。
  return (desired === "" || now.some(n => n.note === desired) ||
    old.every(o => now.some(n => n.id === o.id && n.note === o.note))) &&
    now.every(n => (desired && n.note === desired) || old.some(o => o.id === n.id && o.note === n.note));
}
