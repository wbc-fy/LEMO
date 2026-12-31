import type { Row } from "./records";
import type { ModelPhoto } from "./domain";

export type PostBatch = {
  coverIndex?: number | null;
  progress?: (message: string) => void;
  prepared: WeakMap<File, File>;
};

export interface PhotoEdit {
  postBatch?: PostBatch;
  /** 保留的既有图（REPLACE 语义下需 fetch-blob 重传，见 applyPhotoEdit） */
  keep: string[];
  /** 删除的既有图（无新增时走 photo- 文本值轻量路径） */
  remove: string[];
  /** 新增本地图（有新增时 keep 一并重传，remove 自然被替换语义排除） */
  add: File[];
  /** 纯重排（无 add/remove 时按 keep 顺序重传；改件「首图=封面」设封面用，
   *  管理端内容编辑批新增；不传=false，既有调用方零回归） */
  reorder?: boolean;
}

/** 投稿和笔记共用原站的上传与保留图编辑通道。具体网络实现由网页注入。 */
export interface PhotoOperations {
  derivePhotoList(row: Row, field?: string): ModelPhoto[];
  uploadPhotoMulti(collection: string, id: string, files: File[], field?: string, batch?: PostBatch):
    Promise<{ photos: ModelPhoto[]; cover?: string; row?: Row } | null>;
  applyPhotoEdit(collection: string, id: string, edit: PhotoEdit, field?: string, base?: string, rev?: number): Promise<Row | null>;
}
