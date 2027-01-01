type Page<T> = { totalItems:number; totalPages:number; entries:T[] };

// 单页只读一次。跨批没有数据库快照，须连续两次得到相同的有序前缀与总数。
// 若列表持续变化，交给面板显示重试，避免将错位或不完整的结果当作末页。
export async function communityPrefix<T extends {href:string}>(
  limit:number, read:(page:number, size:number) => Promise<Page<T>>, active:() => boolean,
) {
  const size = Math.min(limit,100);
  let previous: string | undefined;
  for (let pass=0; pass<3 && active(); pass++) {
    const entries:T[] = [];
    let total:number | undefined;
    for (let page=1; active(); page++) {
      const result = await read(page,size);
      if (!active()) return;
      total ??= result.totalItems;
      if (total !== result.totalItems) break;
      entries.push(...result.entries);
      if (page >= result.totalPages || page * size >= limit) {
        const prefix = entries.slice(0,limit);
        const keys = prefix.map(row => row.href);
        if (new Set(keys).size !== keys.length || (page > 1 && keys.length !== Math.min(limit,total))) break;
        const signature = JSON.stringify([total, keys]);
        if (page === 1 || signature === previous) return {entries:prefix,total};
        previous = signature;
        break;
      }
    }
  }
  if (active()) throw Error("同款内容正在更新，请重试");
}
