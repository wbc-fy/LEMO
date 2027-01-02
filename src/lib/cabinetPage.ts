/** R-10：公开展柜分页（服务端 getList；离线/本地演示保留原全量合并语义）。 */
export type CabinetPage<T> = {
  items: T[];
  page: number;
  perPage: number;
  totalItems: number;
  totalPages: number;
  paged: boolean;
};

export function cabinetPage<T>(items: T[], page: number, perPage: number, totalItems: number): CabinetPage<T> {
  return {
    items,
    page,
    perPage,
    totalItems,
    totalPages: Math.max(1, Math.ceil(totalItems / perPage)),
    paged: true,
  };
}

// 按稳定排序逐批读取，内存仅保留当前结果页。失败必须整页重试，不能用不完整的总数。
export async function filteredPage<T, Row>(
  page: number, perPage: number,
  read: (batch: number, size: number) => Promise<{ items: Row[]; totalPages: number }>,
  parse: (row: Row) => T | null,
  include: (item: T) => boolean,
) {
  const items: T[] = [];
  const start = (page - 1) * perPage;
  let total = 0;
  for (let batch = 1; ; batch++) {
    const result = await read(batch, 200);
    if (!Number.isSafeInteger(result.totalPages) || result.totalPages < 0) throw Error("展柜分页信息不完整");
    for (const row of result.items) {
      const item = parse(row);
      if (!item || !include(item)) continue;
      if (total >= start && items.length < perPage) items.push(item);
      total++;
    }
    if (batch >= result.totalPages) return cabinetPage(items, page, perPage, total);
  }
}
