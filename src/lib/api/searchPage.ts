import { contentGroups } from "../kitQuery";
import { pbGroups } from "../searchTerms";
import { q } from "./core";

type Page<T> = { items: T[]; totalItems: number };
type Read<T> = (filter: string, page: number, size: number) => Promise<Page<T>>;

// 分段查询沿用集合权限、原始过滤和稳定排序。每段互斥，跨段翻页按实际总数换算偏移。
// 不下载全部候选，单页结果沿用一次读取。多页只为当前窗口补读相邻页。
export async function searchPage<T>(
  filter: string, keyword: string, page: number, perPage: number,
  read: Read<T>, rank: (items: T[]) => T[],
) {
  const first = await read(filter, page, perPage);
  const totalItems = first.totalItems;
  const totalPages = Math.max(1, Math.ceil(totalItems / perPage));
  const result = (items: T[]) => ({ items, totalItems, totalPages, page, perPage });
  if (totalPages === 1 || page > totalPages) return result(rank(first.items));

  // PB 的 LIKE 发现 % 后不再自动包裹通配符。关键词中的通配符始终按字面处理。
  const escaped = (value: string) => value.replace(/[\\%_]/g, "\\$&");
  const exact = q(keyword.toLowerCase());
  const prefix = q(escaped(keyword) + "%");
  const terms = pbGroups(contentGroups(keyword));
  // 标题里的同义词也优先于只在简介中提及，多个概念须全部满足。
  const title = (negative: boolean) => terms.map(group =>
    "(" + group.map(term => "title" + (negative ? "!~" : "~") + q("%" + escaped(term) + "%"))
      .join(negative ? " && " : " || ") + ")"
  ).join(negative ? " || " : " && ");
  const tiers = [
    "title:lower=" + exact,
    "title:lower!=" + exact + " && title~" + prefix,
    "title!~" + prefix + " && (" + title(false) + ")",
    "title!~" + prefix + " && (" + title(true) + ")",
  ];
  const items: T[] = [];
  let offset = (page - 1) * perPage;
  for (const tier of tiers) {
    const where = "(" + filter + ") && (" + tier + ")";
    const start = Math.floor(offset / perPage) + 1;
    const chunk = await read(where, start, perPage);
    if (offset < chunk.totalItems) {
      const take = Math.min(perPage - items.length, chunk.totalItems - offset);
      const index = offset % perPage;
      const rows = chunk.items.slice(index, index + take);
      if (rows.length < take) {
        const next = await read(where, start + 1, perPage);
        rows.push(...next.items.slice(0, take - rows.length));
      }
      items.push(...rows);
    }
    offset = Math.max(0, offset - chunk.totalItems);
    if (items.length === perPage) break;
  }
  return result(items);
}
