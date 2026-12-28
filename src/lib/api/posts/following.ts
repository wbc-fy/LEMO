import { overlayAuthors, q, rk, type Row } from "@/lib/api/core";
import { postFeedFilters } from "@/lib/api/posts/queries";
import { parsePostRows } from "@/lib/api/posts/photos";
import { pb } from "@/lib/pocketbase";
import type { Post } from "@/lib/types";

const PAGE_SIZE = 20;
const AUTHOR_BATCH_SIZE = 80;

interface Cursor {
  time: string;
  id: string;
}

export interface FeedPage {
  items: Post[];
  next: Cursor | null;
}

export interface FollowingFilters {
  keyword: string;
  category: string;
}

export async function listFollowingNotes(
  authorIds: string[],
  { keyword, category }: FollowingFilters,
  cursor?: Cursor
): Promise<FeedPage> {
  const batches = [];
  const feedFilters = postFeedFilters(keyword, category);
  for (let offset = 0; offset < authorIds.length; offset += AUTHOR_BATCH_SIZE) {
    const ids = authorIds.slice(offset, offset + AUTHOR_BATCH_SIZE);
    const authors = ids.map((id) => `authorId=${q(id)}`).join(" || ");
    const filters = ["status='published'", "isAd!=true", `(${authors})`, ...feedFilters];
    if (cursor) {
      filters.push(`(time<${q(cursor.time)} || (time=${q(cursor.time)} && id<${q(cursor.id)}))`);
    }
    batches.push(pb().collection("posts").getList<Row & Cursor>(1, PAGE_SIZE + 1, {
      filter: filters.join(" && "),
      sort: "-time,-id",
      skipTotal: true,
      requestKey: rk(),
    }));
  }
  // 用与各批次相同的顺序取全局最新一页，同一时刻的记录以行 id 确定顺序。
  const rows = (await Promise.all(batches)).flatMap(({ items }) => items);
  rows.sort((a, b) => (
    a.time === b.time ? (a.id === b.id ? 0 : a.id < b.id ? 1 : -1) : a.time < b.time ? 1 : -1
  ));
  const page = rows.slice(0, PAGE_SIZE);
  const last = page.at(-1);
  return {
    items: await overlayAuthors(parsePostRows(page)),
    next: last && rows.length > PAGE_SIZE ? { time: last.time, id: last.id } : null,
  };
}
