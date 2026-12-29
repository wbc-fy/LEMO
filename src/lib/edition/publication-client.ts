import { z } from "zod";
import { favoritePage, publicationReader, publicNoteCard, publicNoteId } from "./publication-query";
import { publicationTransport } from "./session";

const detailReceipt = z.object({
  item: publicNoteCard,
  canReport: z.boolean().optional(),
  images: z.number().int().min(0).max(9),
  coverIndex: z.number().int().nonnegative().nullable(),
}).strict();
const imageReceipt = z.object({
  id: publicNoteId,
  slot: z.number().int().min(0).max(8),
  jpeg: z.string().max(2_000_000),
}).strict();

// 服务只输出首帧静态 JPEG。拒收外部地址及其他 data 类型，不缓存撤销前的图片。
function jpegSource(jpeg: string) {
  if (jpeg.length % 4 === 0 && /^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(jpeg) &&
      atob(jpeg).endsWith("\xff\xd9")) return "data:image/jpeg;base64," + jpeg;
  throw Error("图片不可用");
}

export function openPublicationReader() {
  const transport = publicationTransport();
  if (!transport) return null;
  const { current, send } = transport;
  return {
    ...publicationReader(query => send("query", { query }), current),
    async favorites(page: number, perPage: number) {
      if (!transport.favorites || !current()) throw Error("收藏暂不可用");
      const data = await favoritePage(request => send("favorites", request), page, perPage);
      if (!current()) throw Error("收藏暂不可用");
      return data;
    },
    async detail(id: string) {
      if (!publicNoteId.safeParse(id).success) throw Error("图文编号无效");
      const receipt = detailReceipt.safeParse(await send("detail", { id }));
      if (!current() || !receipt.success || receipt.data.item.id !== id) throw Error("图文不可用");
      const { images, coverIndex } = receipt.data;
      if (images ? coverIndex === null || coverIndex >= images : coverIndex !== null)
        throw Error("封面位置无效");
      return {
        ...receipt.data,
        async photo(slot: number) {
          if (!Number.isInteger(slot) || slot < 0 || slot >= images) throw Error("图片位置无效");
          const image = imageReceipt.safeParse(await send("image", { id, slot }));
          if (!current() || !image.success || image.data.id !== id || image.data.slot !== slot)
            throw Error("图片不可用");
          return jpegSource(image.data.jpeg);
        },
      };
    },
  };
}
