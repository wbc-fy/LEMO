import type PocketBase from "pocketbase";
import { cabinetStatusMeta } from "../config";
import type { CabinetStatus } from "../types";

// 两端共用相同的最小字段集。只读本人同步记录，不向模型传行 ID、价格、照片或私密文字。
export async function readCabinet(
  client: PocketBase,
  uid: string,
  keyword = "",
) {
  const filter = client.filter("ownerId = {:u}", { u: uid });
  const text = (v: unknown) =>
    typeof v === "string" ? v.trim().slice(0, 64) : "";
  async function read(physical: boolean) {
    const search = keyword
      ? client.filter(
          physical
            ? " && (modelName ~ {:q} || brand ~ {:q})"
            : " && modelName ~ {:q}",
          { q: keyword },
        )
      : "";
    const result = await client
      .collection(physical ? "owned_models" : "virtual_collectibles")
      .getList(1, physical ? 40 : 20, {
        filter: filter + search,
        sort: "-created,id",
        fields: physical
          ? "ownerId,brand,modelName,status"
          : "ownerId,modelName",
        requestKey: null,
        signal: AbortSignal.timeout(6000),
      });
    const items = result.items.map((row) => {
      if (row.ownerId !== uid) throw Error("展柜归属不符");
      const name = text(row.modelName);
      if (!physical) return { name };
      const status = Object.hasOwn(cabinetStatusMeta, row.status)
        ? cabinetStatusMeta[row.status as CabinetStatus].label
        : "状态未知";
      return { name, brand: text(row.brand), status };
    });
    return {
      total: result.totalItems,
      truncated: result.totalItems > items.length,
      items,
    };
  }
  const [physical, virtual] = await Promise.all([read(true), read(false)]);
  return { keyword, physical, virtual };
}
