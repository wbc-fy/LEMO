"use client";

/**
 * 指南 03「改件发现」容器（/mod-parts 恢复独立页）
 *
 * 分层对齐既有页面（MessagesLoader / FollowLists 同构）：
 * - 本文件 = 容器：开关门控 + 数据 hook + 空/错/骨架分支
 * - ModPartDiscoveryFilters = 筛选区（搜索 / 排序 / 筛选抽屉）
 * - ModPartDiscoveryList = 作品网格 + 加载更多
 * - ModPartDiscoverySkeleton = 发现页骨架（全端 4:5，与正式卡同版式）
 * - useModPartDiscovery = 服务端分页、竞态、返回保持（含纯函数快照解析）
 *
 * 口径：
 * - 3D 体验用 `canPreviewModPart` 同一判据（列表说有、点进去没有 = 不合格）；
 *   图文展示 = 没有模型文件（加工中的件不进图文，避免误标可下载）
 * - 列表不请求 GLB：卡片只吃效果图（模型文件只在详情页/体验浮层按需加载）
 * - 抽屉内单选：全部作品 / 3D 体验 / 图文展示 / 设计师
 * - 设计师是指南 03 的发现入口（公开作品数降序 → 进公开主页）；
 *   完整的设计师索引页仍属指南 04
 */
import { useMemo, useState } from "react";
import { usePullBar } from "@/components/ui/usePullBar";
import PartChannels from "./PartChannels";
import ExploreHeader from "@/components/ui/ExploreHeader";
import MarketParts, { filterMarket, MARKET_BATCH } from "./MarketParts";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { kitUrl } from "@/lib/kitMarket";
import KitSelector, { useKitRecords } from "./KitSelector";
import { useCabinetKits } from "./KitMarket";
import Button from "@/components/ui/Button";
import { EmptyState, SkeletonRows } from "@/components/ui/States";
import ModPartDesignerList from "@/features/modparts/ModPartDesignerList";
import ModPartDiscoveryFilters from "@/features/modparts/ModPartDiscoveryFilters";
import ModPartDiscoveryList from "@/features/modparts/ModPartDiscoveryList";
import ModPartDiscoverySkeleton from "@/features/modparts/ModPartDiscoverySkeleton";
import { useModPartDiscovery } from "@/features/modparts/useModPartDiscovery";
import { featureFlags } from "@/lib/config";

export default function ModPartDiscovery({ kitId, fitScope = "" }: { kitId: string; fitScope?: string }) {
  const target = fitScope || kitId;
  const [searching, setSearching] = useState(false);
  const router = useRouter();
  const owned = useCabinetKits();

  const {
    kind,
    setKind,
    categories,
    setCategories,
    keyword,
    setKeyword,
    sort,
    setSort,
    items,
    designers,
    total,
    loading,
    stale,
    staleError,
    error,
    hasMore,
    loadMore,
    retry,
    clearFilters,
    freezeScroll,
    marketPage,
    moreMarket,
  } = useModPartDiscovery(kitId, fitScope);
  const kits = useKitRecords([kitId, ...items.flatMap(item => item.kitIds)]);
  const catalog = new Map(kits.map(k => [k.id, k]));

  const selected = catalog.get(kitId);
  const market = useMemo(() => kitId && !selected ? [] : filterMarket(keyword, categories, fitScope || selected),
    [keyword, categories, fitScope, kitId, selected]);

  const { barShown, setBarShown } = usePullBar();
  const toolsOpen = barShown || searching || !!keyword || kind === "designers";

  if (!featureFlags.modPartsIndex) {
    return <EmptyState text="改件索引暂未开放。" />;
  }

  const isDesigners = kind === "designers";
  const hasFilters = kind !== "all" || categories.length > 0 || keyword.trim() !== "";
  const emptyText = target && !hasFilters ? "暂无关联改件" : hasFilters ? "没有符合条件的改件" : "还没有公开的改件作品";
  const showMarket = kind === "all" && sort === "comprehensive" && !error && !loading && !hasMore && !stale && !staleError && market.length > 0;
  const limit = marketPage * MARKET_BATCH;
  const firstLoad = loading && !error && (isDesigners ? !designers.length : !items.length);

  return (
    <>
    <ExploreHeader partsHref={kitUrl(target)} open={searching || !!keyword} toggle={() => {
      if (keyword) setKeyword("");
      setSearching(!searching && !keyword);
    }} />
    <div className="lm-page lm-page--discovery">
    <div className="lm-discovery">
      <div className="lm-discovery__head">
        <PartChannels discovery={kitUrl(target)} expanded={toolsOpen}
          toggle={searching || keyword || isDesigners ? undefined : () => setBarShown(value => !value)} />
        <ModPartDiscoveryFilters
          expanded={toolsOpen}
          searchOpen={searching || !!keyword}
          selector={!target && (<KitSelector allowLines label="适配机体" selected={selected} owned={owned} value={target ? [target] : []}
            onChange={ids => router.push(kitUrl(ids[0] ?? ""))} />)}
          keyword={keyword}
          onKeyword={value => { setSearching(true); setKeyword(value); }}
          kind={kind}
          onKind={setKind}
          sort={sort}
          onSort={setSort}
          categories={categories}
          onCategories={setCategories}
        />
      </div>

      {target && !isDesigners && (<KitSelector allowLines label="适配机体" selected={selected} owned={owned} value={target ? [target] : []}
          onChange={ids => router.push(kitUrl(ids[0] ?? ""))} />)}

      {kitId && !isDesigners && <Link className="lm-library-entry" href={"/kits/" + kitId}>查看此型号资料 →</Link>}
      {error ? (
        <div className="lm-discovery__error" role="alert">
          <span className="lm-meta">{error}</span>
          <Button variant="soft" onClick={retry}>
            重试
          </Button>
        </div>
      ) : null}

      {/* 新条件加载失败但旧列表还在：明确说明"看到的是上一次成功结果"，
          不能继续显示"正在按新条件加载"（那会让人以为还在等） */}
      {staleError ? (
        <p className="lm-discovery__stale--error" role="status">
          当前展示的是上一次成功的结果
        </p>
      ) : null}

      {firstLoad ? (
        isDesigners ? <SkeletonRows count={4} /> : <ModPartDiscoverySkeleton count={4} />
      ) : null}

      {/* 归属未确立期间保留的是上一组条件的列表：在列表**上方**给明确标识
          （列表下方还有一条"加载中…"，长列表时可能不在视口内） */}
      {stale ? (
        <p className="lm-discovery__stale" role="status">
          正在按新条件加载…
        </p>
      ) : null}

      {/* 设计师 tab：索引行 + 前端按昵称/乐模号过滤；其余 tab 走作品网格 */}
      {isDesigners ? (
        !loading && !error ? <ModPartDesignerList designers={designers} keyword={keyword} /> : null
      ) : (
        <>
          {!loading && !items.length && !error && !showMarket ? (
            <EmptyState
              text={emptyText}
              action={
                hasFilters ? (
                  <Button variant="soft" onClick={clearFilters}>
                    清除筛选
                  </Button>
                ) : target ? <Link className="lm-library-entry" href="/mod-parts">浏览全部改件 →</Link> : undefined
              }
            />
          ) : null}

          {items.length || showMarket ? (
            <ModPartDiscoveryList
              catalog={catalog}
              owned={owned}
              items={items}
              total={total}
              loading={loading}
              hasMore={hasMore}
              onLoadMore={loadMore}
              marketCount={showMarket ? Math.min(limit, market.length) : 0}
              onNavigate={freezeScroll}
            >
              {showMarket && <MarketParts listings={market.slice(0, limit)} />}
            </ModPartDiscoveryList>
          ) : null}
          {showMarket && limit < market.length && (
            <button type="button" className="lm-market-more" onClick={moreMarket}>
              更多商品（{limit}/{market.length}）
            </button>
          )}
        </>
      )}
    </div>
    </div>
    </>
  );
}
