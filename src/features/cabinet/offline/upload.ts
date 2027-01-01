import { siteLink, validModelLinks } from "@lemo/cabinet/links";
import { sharedAccount } from "@/lib/api/core/site-routing";
import { addOwnedModel, syncOwnedModTags } from "@/lib/api/cabinet";
import { remoteBoot } from "@/lib/api/core";
import { cabinetBridge } from "@/lib/nativeCabinet";
import { canSync, localItem, mock, type Pending } from "./store";

export function unmappedParts(job: Pending) {
  return !validModelLinks(job.item.kitId, job.parts) || job.parts.some(id => !!sharedAccount !== siteLink(id));
}

// 普通联网新增先直传，原生多图和临时网络故障交给队列。明确拒绝与版本冲突直接上报。
export async function tryAdd(job: Pending) {
  if (unmappedParts(job)) return;
  const { item, files, coverIndex } = job;
  if (!navigator.onLine || (files.length && cabinetBridge())) return;
  try {
    return await addOwnedModel(item, files, coverIndex, !mock);
  } catch (error) {
    const status = (error as { status?: number })?.status;
    if (mock || (status && status >= 400 && status < 500 && status !== 408)) throw error;
  }
}

export async function upload(job: Pending) {
  const { item, files, coverIndex, parts, modNote } = job;
  if (mock) {
    // 演示照片在确认任务时留在本机，临时地址只给当前页面使用。
    await addOwnedModel(item);
    return localItem(job);
  }
  // 未映射的改件不能在国内重放。沿用队列冲突分支保留原任务、照片和标签，不发成功回执。
  if (unmappedParts(job)) {
    throw Object.assign(Error("型号或改件关联需要核对，已保留本机任务"), { status: 409 });
  }
  if (!await remoteBoot() || !canSync(item.ownerId)) throw Error();
  const saved = await addOwnedModel(item, files, coverIndex, true);
  if (!canSync(item.ownerId) || saved.id !== item.id || saved.ownerId !== item.ownerId) throw Error();
  if ((parts.length || modNote) && !await syncOwnedModTags(item.id, parts, modNote, item.ownerId)) throw Error();
  return saved;
}
