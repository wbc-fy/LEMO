export function createPostSearch<Post extends {
  isAd?: boolean; title?: string; excerpt?: string; authorName?: string; tags?: string[];
}>({ contentGroups, pbGroups, q, hasTraits }: {
  contentGroups(keyword: string): string[][];
  pbGroups(groups: string[][]): string[][];
  q(value: string): string;
  hasTraits(groups: string[][]): boolean;
}) {
  /** 同一概念的别名取并集，多个概念跨字段取交集。 */
  function buildSearchPostFilter(keyword: string): string {
    const groups = contentGroups(keyword);
    const tag = (term: string) => "tags~" + q(JSON.stringify(term));
    const filter = pbGroups(groups).map(group => {
      const likes = group.flatMap(term =>
        ["title", "excerpt", "authorName"].map(field => field + "~" + q(term)));
      // 特征词也允许出现在复合话题（如「白毛猫耳」）中。
      const tags = hasTraits([group]) ? group.map(word => "tags~" + q(word)) : group.map(tag);
      return "(" + [...likes, ...tags].join(" || ") + ")";
    }).join(" && ");
    return groups.length > 1 ? "((" + filter + ") || " + tag(keyword.trim()) + ")" : filter;
  }

  function matchSearchPost(post: Post, keyword: string, groups = contentGroups(keyword)): boolean {
    const phrase = keyword.trim().toLowerCase();
    if (!phrase || post.isAd) return false;
    const fields = [post.title, post.excerpt, post.authorName].map(value => (value ?? "").toLowerCase());
    const tags = (post.tags ?? []).map(tag => tag.toLowerCase());
    return tags.includes(phrase) || groups.every(group => {
      const partial = hasTraits([group]);
      return group.some(word => {
        const term = word.toLowerCase();
        return fields.some(value => value.includes(term)) || tags.some(tag => partial ? tag.includes(term) : tag === term);
      });
    });
  }
  return { buildSearchPostFilter, matchSearchPost };
}
