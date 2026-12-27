// 保留展柜和应用外壳的原导入地址，离线存储不依赖上传流程。
export { transaction } from "./offline/db";
export { demoPhotos, localItem, mock, pendingRows, readSnapshot, saveSnapshot } from "./offline/store";
export type { Pending, Snapshot } from "./offline/store";
export { addOrQueue, enqueue, flushCabinet, syncEvent } from "./offline/sync";
export type { CabinetSyncDetail } from "./offline/sync";
