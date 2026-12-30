type Row = Record<string, unknown>;
type Cached = {
  id: string; status?: string; likes?: number; views?: number; repliesCount?: number;
  photos?: unknown[]; covers: { url?: string }[]; photoFull?: string; photoLg?: string;
};
type PostCache<Post extends Cached> = {
  split(): boolean;
  readPending(): string;
  storageKeys: { localPosts: string; pendingLocalPosts: string; staleLocalPosts: string };
  storageGet<T>(key: string, fallback: T): T;
  storageSet(key: string, value: unknown): unknown;
  list(ids: string[]): Promise<{ items: Row[] }>;
  remoteBoot(): Promise<boolean>;
  withPostPhoto(row: Row, post: Post): Post;
};

export function createPostCache<Post extends Cached>({ split, readPending, storageKeys,
  storageGet, storageSet, list, remoteBoot, withPostPhoto }: PostCache<Post>) {
  function getLocalPosts(): Post[] {
    return storageGet<Post[]>(storageKeys.localPosts, []);
  }

  /* ---------- 本机副本对账（管理员删帖后首页残留修复） ----------
     缺陷形态：管理员删帖走 admin.deleteAnyPost = 服务器硬删，碰不到作者浏览器里的
     本机副本；而副本是被无条件前置合并进首页流的（ForumFeedLoader/PlazaFeedLoader），
     于是作者首页永远挂着一张点进去 404 的卡（副本只有作者本人在同一浏览器自删才清）。
     对账 = 远程可达时批量核对服务器是否仍有该行，把「已写穿却查无行」的记为失效。
     两条安全边界：
     ① **只隐藏不删除**——万一误判，内容还在 localPosts 里，没被销毁；
     ② **离线暂存豁免**——publishPost 的 mode="local" 回落路径写下的副本同样「查无行」，
        但那是用户唯一的一份内容，靠 pendingLocalPosts 白名单排除在失效判定之外。 */

  /** 从未写穿服务器的本机帖 id（离线/网络级失败回落路径登记） */
  function getPendingLocalPostIds(): string[] {
    return storageGet<string[]>(storageKeys.pendingLocalPosts, []);
  }

  /** 登记「这条副本还没上服务器」——对账时不得判其失效 */
  function markLocalPostPending(id: string): void {
    if (!id) return;
    const list = getPendingLocalPostIds();
    if (!list.includes(id)) storageSet(storageKeys.pendingLocalPosts, [...list, id]);
  }

  /** 撤销登记（远程行已确证存在：补传成功 / 编辑写穿 / 对账查到活行） */
  function unmarkLocalPostPending(ids: string[]): void {
    if (!ids.length) return;
    const drop = new Set(ids);
    const next = getPendingLocalPostIds().filter((x) => !drop.has(x));
    storageSet(storageKeys.pendingLocalPosts, next);
  }

  // 本机缓存跨账号共用。双版的待发布原稿既不能进公开流，也不能把编号送到原站对账。
  // 清单损坏时保留现场，只用服务器结果。
  function publicCopies() {
    const all = getLocalPosts();
    if (!split()) return all;
    if (!Array.isArray(all) || !all.length) return [];
    try {
      const ids: unknown = JSON.parse(readPending());
      if (!Array.isArray(ids) || !ids.every(id => typeof id === "string" && id.length)) return [];
      const hidden = new Set(ids);
      return all.filter(p => p && !hidden.has(p.id) && (!p.status || p.status === "published"));
    } catch { return []; }
  }

  /**
   * 对账本机副本：返回「不该再出现在公开流里」的失效 id 列表——服务器查无行，
   * 或行还在但状态已不是 published（退回草稿箱 / 移入回收站 / 待审）。
   * 远程不可达/查询失败返回 null（= 本次未对账，维持现状，绝不在拿不到服务器真相时
   * 隐藏用户内容）。分批 25 条一次 OR 查询（取 legacyId,status + 三个权威计数列），
   * 避免副本多时 filter 串过长；活行顺带回刷副本计数（见函数内注释）。
   */
  async function reconcileLocalPosts(): Promise<string[] | null> {
    const all = publicCopies();
    if (!all.length) return null;
    if (!(await remoteBoot())) return null;
    const pending = new Set(getPendingLocalPostIds());
    try {
      const alive = new Set<string>();
      const liveRows = new Map<string, Row>();
      for (let i = 0; i < all.length; i += 25) {
        const chunk = all.slice(i, i + 25);
        const res = await list(chunk.map(p => p.id));
        // 「活着」= 行在**且**仍是 published。被退回草稿箱 / 移入回收站 / 待审的帖子行还在，
        // 但对公开首页流而言与"查无行"同义——不看 status 就会把管理员刚退回的稿件
        // 继续挂在作者自己的首页上（迁移 1793132800 引入状态机后必须补这一层）
        for (const r of res.items) {
          if (typeof r.legacyId !== "string") continue;
          const st = typeof r.status === "string" && r.status ? r.status : "published";
          if (st === "published") {
            alive.add(r.legacyId);
            liveRows.set(r.legacyId, r);
          }
        }
      }
      // 计数回刷（2026-11-20 帖内外点赞数不一致根因②）：副本是发布时刻的快照
      // （likes/views=0），首页合并去重保留靠前者 → 服务端真值被丢弃。对账既然
      // 已查到活行，顺带把三个服务端权威计数写回副本。
      // 封面回刷（2026-11-24 王睿手机报障根因③）：副本 covers 只有 gradient+photo 文件名、
      // 无读取端派生 url → 合并保留靠前者时首页卡落渐变占位（详情 remote-first 正常）。
      // 活行经 withPostPhoto 现派生三档直链回刷副本（顺带联动服务端改封面/多图）。
      // 写回时重读当前存储按 id 合并：对账有网络窗口，期间用户可能新发帖/编辑，
      // 用开头快照整表覆写会吞掉这些写入
      const patches = new Map<string, Partial<Post>>();
      for (const p of all) {
        const r = liveRows.get(p.id);
        if (!r) continue;
        const patch: Partial<Post> = {};
        const likes = typeof r.likes === "number" ? r.likes : p.likes;
        const views = typeof r.views === "number" ? r.views : p.views;
        const repliesCount = typeof r.repliesCount === "number" ? r.repliesCount : p.repliesCount;
        if (likes !== p.likes || views !== p.views || repliesCount !== p.repliesCount) {
          Object.assign(patch, { likes, views, repliesCount });
        }
        const refreshed = withPostPhoto(r, p);
        // 派生 url 为空（投影缺列等量具故障）绝不回刷——宁保副本旧值不覆空
        if (refreshed.photos?.length && refreshed.covers?.[0]?.url && JSON.stringify(refreshed.covers) !== JSON.stringify(p.covers)) {
          Object.assign(patch, {
            covers: refreshed.covers,
            photos: refreshed.photos,
            photoFull: refreshed.photoFull,
            photoLg: refreshed.photoLg,
          });
        }
        if (Object.keys(patch).length) patches.set(p.id, patch);
      }
      if (patches.size) {
        storageSet(
          storageKeys.localPosts,
          getLocalPosts().map((p) => (patches.has(p.id) ? { ...p, ...patches.get(p.id) } : p))
        );
      }
      // 服务器有行 = 已写穿，从豁免名单摘掉（否则该帖日后被删会漏判、残留复现）
      if (!split()) unmarkLocalPostPending([...alive]);
      const stale = all.map((p) => p.id).filter((id) => !alive.has(id) && !pending.has(id));
      storageSet(storageKeys.staleLocalPosts, stale);
      return stale;
    } catch {
      return null;
    }
  }

  /** 首页流合并用的本机副本：剔除已对账为失效的（服务器查无行，或状态已非 published） */
  function getVisibleLocalPosts(): Post[] {
    const all = publicCopies();
    const stale = storageGet<string[]>(storageKeys.staleLocalPosts, []);
    if (!stale.length) return all;
    const drop = new Set(stale);
    return all.filter((p) => !drop.has(p.id));
  }
  return { getLocalPosts, markLocalPostPending, unmarkLocalPostPending, reconcileLocalPosts, getVisibleLocalPosts };
}
