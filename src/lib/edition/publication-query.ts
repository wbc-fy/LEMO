import { z } from "zod";
import { contentGroups } from "../kitQuery";

type Pagination = { page: number; perPage: number };
type KitFilter = { kind: "kit"; kitIds: string[]; tutorial: boolean | null };
export type PublicationQuery = Pagination & (
  | { kind: "search"; keyword: string; groups: string[][] }
  | KitFilter
);

// 不使用旧帖解析器的状态默认值。任何私有字段、未知稿态或异常编号都会使整页失效。
export const publicNoteId = z.string().regex(/^pub_[0-9a-f]{32}$/);
export const publicNoteCard = z.object({
  id: publicNoteId,
  status: z.literal("published"),
  title: z.string().max(40).refine(value => !!value.trim()),
  excerpt: z.string().max(1000),
  tags: z.array(z.string().max(100)).max(64),
  kitId: z.string().max(180).nullable(),
  publishedAt: z.number().int().positive().safe(),
}).strict();
export type PublicNote = z.infer<typeof publicNoteCard>;
const response = z.object({
  page: z.number().int().positive(),
  perPage: z.number().int().min(1).max(50),
  totalItems: z.number().int().nonnegative().safe(),
  items: z.array(publicNoteCard).max(50),
}).strict();

const favoriteResponse = response.extend({ totalPages: z.number().int().nonnegative().safe() }).strict();

export async function favoritePage(read: (request: Pagination) => Promise<unknown>, page: number, perPage: number) {
  checkPage(page, perPage);
  const parsed = favoriteResponse.safeParse(await read({ page, perPage }));
  ensure(parsed.success);
  ensure(parsed.data.totalPages === Math.ceil(parsed.data.totalItems / perPage));
  validatePage(parsed.data, page, perPage);
  return parsed.data;
}

function validatePage(data: z.infer<typeof response>, page: number, perPage: number) {
  const { items, totalItems } = data;
  ensure(data.page === page && data.perPage === perPage);
  ensure(items.length === Math.min(perPage, Math.max(0, totalItems - (page - 1) * perPage)));
  ensure(new Set(items.map(item => item.id)).size === items.length);
}

function ensure(valid: unknown): asserts valid {
  if (!valid) throw Error("国际图文查询无效，请刷新重试");
}

function checkPage(page: number, perPage: number) {
  ensure(Number.isInteger(page) && page >= 1 && page <= 1_000_000);
  ensure(Number.isInteger(perPage) && perPage >= 1 && perPage <= 50);
}

function validTerm(term: string, limit: number) {
  return term.length > 0 && term.length <= limit && term === term.trim() &&
    !/[\u0000-\u001f\u007f\ud800-\udfff]/u.test(term);
}

// 和 PostPageReader 一样只传结构化条件。先鉴权、过滤、排序再分页由服务端负责。
// current 必须返回包含换票版本的会话标识。回包校验失败不回退原站，也不读本机缓存。
export function publicationReader(read: (query: PublicationQuery) => unknown, current: () => string) {
  async function load(query: PublicationQuery) {
    const { page, perPage } = query;
    const session = current();
    ensure(session);
    let result: unknown;
    try {
      result = await read(query);
    } catch {
      throw Error("国际图文暂时不可用");
    }
    ensure(session === current());
    const parsed = response.safeParse(result);
    ensure(parsed.success);
    const { items, totalItems } = parsed.data;
    validatePage(parsed.data, page, perPage);
    if (query.kind === "kit") {
      ensure(items.every(item => item.kitId && query.kitIds.includes(item.kitId) &&
        (query.tutorial === null || item.tags.includes("教程") === query.tutorial)));
    }
    return { items, totalItems, totalPages: Math.ceil(totalItems / perPage) };
  }

  return {
    async searchPostsPaged({ keyword, page = 1, perPage = 10 }: { keyword: string } & Partial<Pagination>) {
      checkPage(page, perPage);
      const trimmed = keyword.trim();
      if (!trimmed) return { posts: [], page, totalItems: 0, totalPages: 0 };
      ensure(validTerm(trimmed, 128));
      const groups = contentGroups(trimmed);
      ensure(groups.length && groups.length <= 16 && groups.flat().length <= 64 &&
        groups.every(group => group.length && group.every(term => validTerm(term, 128))));
      const { items, ...counts } = await load({ kind: "search", keyword: trimmed, groups, page, perPage });
      return { posts: items, page, ...counts };
    },
    async kitPosts(kitId: string | string[], tutorial: boolean | null, page: number, perPage: number) {
      checkPage(page, perPage);
      const kitIds = [...new Set((Array.isArray(kitId) ? kitId : [kitId]).filter(Boolean))];
      if (!kitIds.length) return { items: [], totalItems: 0, totalPages: 0 };
      ensure(kitIds.length <= 100 && kitIds.every(id => validTerm(id, 180)));
      ensure(tutorial === null || typeof tutorial === "boolean");
      return load({ kind: "kit", kitIds, tutorial, page, perPage });
    },
  };
}
