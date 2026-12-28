import { pb } from "@/lib/pocketbase";

export type Part = {
  id: string;
  updated: string;
  title: string;
  intro: string;
  fitText: string;
  effectPhotos: string[];
  glbKey: string;
  processedKey: string;
  buyUrl: string;
  buyLabel: string;
  shopIds: string[];
};

// 两个后台入口共用同一条待审查询。直接读作品状态，历史稿和未派单的稿件也能处理。
export function pendingParts(page: number) {
  return pb().collection("mod_parts").getList<Part>(page, 5, {
    filter: "status='pending'", sort: "updated,id", requestKey: null,
  });
}
