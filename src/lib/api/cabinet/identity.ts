import { pb, pbPublic, sessionUserId, toolOwner, toolPb, toolPublic, toolUserId } from "../../pocketbase";
import { sharedAccount } from "../core/site-routing";
import type { Row } from "../core/records";

// 页面、草稿和离线队列始终使用站点身份。只在访问工具端时转换已核验的本人。
export const cabinetClient = () => sharedAccount ? toolPb() : pb();
export const cabinetPublic = () => sharedAccount ? toolPublic() : pbPublic();
export function cabinetOwner(owner: string) {
  if (!sharedAccount) return owner;
  if (!owner || sessionUserId() !== owner) throw Error("账号已切换，请返回展柜");
  return toolOwner(owner);
}
export function readOwner(owner: string) {
  if (!sharedAccount || !owner) return owner;
  if (owner === sessionUserId()) return cabinetOwner(owner);
  // 上层交入的是站点 ID，不能把恰好等于工具 ID 的访客当成本人。
  if (owner === toolUserId()) throw Error("无法核对展柜归属");
  return owner;
}
export function reader(owner: string) {
  return sharedAccount && (!owner || owner !== sessionUserId()) ? cabinetPublic() : cabinetClient();
}
export function cabinetData(data: Row) {
  if (!sharedAccount || !Object.hasOwn(data, "ownerId")) return data;
  return { ...data, ownerId: cabinetOwner(String(data.ownerId)) };
}
export function siteRow(row: Row): Row {
  if (!sharedAccount || !row.ownerId) return row;
  const site = sessionUserId();
  if (!site) return row;
  if (row.ownerId === toolUserId()) return { ...row, ownerId: site };
  if (row.ownerId === site) throw Error("无法核对展柜归属");
  return row;
}

// 读请求签发后可能已经换号。即使两端恰好有同名记录，也不能接收上一个账号的结果。
export function checkedRead<T>(request: () => Promise<T>): Promise<T> {
  if (!sharedAccount) return request();
  const site = sessionUserId(), tools = toolUserId();
  return request().then(result => {
    if (site !== sessionUserId() || tools !== toolUserId()) throw Error("账号已变化，请刷新展柜");
    return result;
  });
}
