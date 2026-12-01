import { pb } from "../pocketbase";
import type { CoverStyle, ModPart } from "../types";
import { deriveAvatarCover, remoteBoot, rk, type Row } from "./core";
import { listModPartsPage } from "./modparts/catalog";

export type DesignerSort = "recommended" | "recent" | "works";
interface DesignerEntry {
  id: string;
  handle: string;
  name: string;
  bio: string;
  official: number;
  workCount: number;
  avatar?: CoverStyle;
  parts: ModPart[];
}

export async function listDesigners(opts: { keyword?: string; sort?: DesignerSort; page?: number; perPage?: number }) {
  if (!(await remoteBoot())) throw new Error("设计师索引暂不可用");
  const { keyword = "", sort = "recommended", page = 1, perPage = 12 } = opts;
  const data = await pb().send<{ items: Omit<DesignerEntry, "avatar" | "parts">[]; totalItems: number; totalPages: number }>(
    "/api/lemo/designers",
    { query: { q: keyword, sort, page, perPage }, requestKey: rk() },
  );
  const items = await Promise.all(data.items.map(async (designer): Promise<DesignerEntry> => {
    const [works, author] = await Promise.all([
      listModPartsPage({ authorId: designer.id, perPage: 3, strict: true }),
      pb().collection("users").getOne<Row>(designer.id, { requestKey: rk() }).catch(() => null),
    ]);
    return { ...designer, avatar: author ? deriveAvatarCover(author) : undefined, parts: works.parts };
  }));
  return { ...data, items };
}
