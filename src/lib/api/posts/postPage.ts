/** 远端帖子分页契约。保留真实主键和旧编号，展示层再做映射及作者覆盖。 */
export interface PlazaQuery {
  keyword: string;
  category: string;
  page: number;
  perPage: number;
}

export interface ForumQuery extends PlazaQuery {
  board: string;
  essenceOnly: boolean;
  sort: string;
}

interface PostRows {
  items: Record<string, unknown>[];
  totalItems: number;
  totalPages: number;
  page: number;
}

export type PostQuery = ({ channel: "plaza" } & PlazaQuery) | ({ channel: "forum" } & ForumQuery);
export type PostPageReader = (query: PostQuery) => Promise<PostRows>;

export const plazaScope = "(isAd=false || featured=true)";

interface PocketBaseSource {
  list(page: number, perPage: number, options: { filter: string; sort: string; fields?: string }): Promise<PostRows>;
  quote(value: string): string;
  feedFilters(keyword: string, category: string): string[];
  fields?: Record<PostQuery["channel"], string>;
}

/** 置顶优先，同值按真实主键升序。最新按展示时间 time，不能改成 created。 */
function forumOrder(sort: string) {
  switch (sort) {
    case "newest": return "-pinned,-time,id";
    case "hot": return "-pinned,-repliesCount,-likes,id";
    default: return "-pinned,-lastReplyTime,id";
  }
}

/** 两个频道都排除作者自己的草稿。仅广场允许已发布的精选广告。 */
export function pocketBasePostReader(source: PocketBaseSource): PostPageReader {
  return query => {
    const { channel, keyword, category, page, perPage } = query;
    const filters = ["status='published'", channel === "plaza" ? plazaScope : "isAd=false"];
    if (channel === "forum") {
      if (query.board && query.board !== "全部") filters.push(`board=${source.quote(query.board)}`);
      if (query.essenceOnly) filters.push("essence=true");
    }
    filters.push(...source.feedFilters(keyword, category));
    return source.list(page, perPage, {
      filter: filters.join(" && "),
      sort: channel === "forum" ? forumOrder(query.sort) : "-time,id",
      ...(source.fields ? { fields: source.fields[channel] } : {}),
    });
  };
}
