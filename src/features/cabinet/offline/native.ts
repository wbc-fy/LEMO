import { apiConfig } from "@/lib/config";
import { cabinetBridge } from "@/lib/nativeCabinet";
import { sharedAccount, configuredRoutes } from "@/lib/api/core/site-routing";
import { cabinetOwner } from "@/lib/api/cabinet/identity";
import { persistedToken, toolToken } from "@/lib/pocketbase";
import { serializeOwnedModel } from "@/lib/api/core";
import { canSync, mock, type Pending } from "./store";

// 凭据只用于本次原生调用，不写入 IndexedDB 或事件。
function credentials(owner: string, id: string) {
  if (sharedAccount) {
    const token = toolToken();
    if (!token) throw Error("请登录后同步展柜");
    return { owner: cabinetOwner(owner), id, api: configuredRoutes()!.pb.tools, token };
  }
  return { owner, id, api: apiConfig.pbUrl.replace(/\/+$/, ""), token: persistedToken() };
}

// 返回 true 后仍需核对云端记录和改件标签，不能只凭原生传输完成就清队列。
export async function nativeTransfer(job: Pending, retry: boolean) {
  const bridge = cabinetBridge();
  if (!bridge || !job.files.length || mock) return true;
  const { ownerId: owner, id } = job.item;
  if (!canSync(owner)) throw Error();
  const auth = credentials(owner, id);
  const status = await bridge(retry ? "retry" : "status", auth);
  if (!canSync(owner) || cabinetOwner(owner) !== auth.owner) throw Error();
  if (status?.state === "done") return true;
  if (status?.state === "missing") {
    // 每次只跨桥一张，返回展柜不等待照片编码和网络。
    for (const [index, file] of job.files.entries()) {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1]);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      if (!canSync(owner)) throw Error();
      if (cabinetOwner(owner) !== auth.owner) throw Error();
      await bridge("file", { owner: auth.owner, id, index, base64 });
    }
    if (!canSync(owner)) throw Error();
    const current = credentials(owner, id);
    if (current.owner !== auth.owner) throw Error();
    await bridge("commit", { ...current, job: {
      row: { ...serializeOwnedModel(job.item), ownerId: current.owner }, types: job.files.map(file => file.type),
      coverIndex: Math.max(0, job.coverIndex),
    } });
  }
  return false;
}

export async function acknowledgeNative(job: Pending) {
  const { ownerId, id } = job.item;
  if (!mock && job.files.length && canSync(ownerId)) {
    await cabinetBridge()?.("ack", credentials(ownerId, id));
  }
}
