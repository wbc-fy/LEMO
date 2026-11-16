"use client";

/**
 * 预拼装列表（规范 §05.2 + M0-c 改件并入）
 * - 顶部五枚并列互斥：`全部 / 改件 / 品牌 / 看过 / 我的收藏`（状态机见 filter.ts）
 *   「全部」有两层：顶层那枚 = 两库全部混排；库内面板那枚 = 本库全部（清细分档，不回混排）
 * - 改件与品牌各带一套品类分类（同一根品类轴）；选完细分档面板自收、chip 不被档名顶替
 * - 「看过」= 本机有拼装存档的型号；「我的收藏」= 点亮星标的型号（改件没有这两条轴）
 * - 上传投稿入口只出现在改件模块内（M1-e 起指向 /publish/mod-part 真表单；未登录时表单自己会拒）
 * - ?cat=<品类>&lib=改件 深链：直接落到该库该档（改件条目页"分类"chip 的落点）
 * - 会话存档只在客户端读取（避免 SSR/CSR 数据不一致导致水合错误）
 */
import { useEffect, useMemo, useReducer, useState } from "react";
import Button from "@/components/ui/Button";
import ChipRow from "@/components/ui/Chips";
import SearchInput from "@/components/ui/SearchInput";
import { IconGrid, IconPlus, IconWrench } from "@/components/ui/Icons";
import { EmptyState } from "@/components/ui/States";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import ModelCard from "@/features/build/ModelCard";
import ModPartBuildCard from "@/features/build/ModPartBuildCard";
import {
  ALL,
  BRAND,
  FAVORITES,
  MINE,
  PANEL_ALL,
  PARTS,
  activeCat,
  filterReducer,
  initialFilter,
  modelsVisible,
  panelActiveKey,
  partsVisible,
} from "@/features/build/filter";
import { useModelFavorites } from "@/features/build/favorites";
import { loadAllSessions } from "@/lib/api";
import { buildConfig, featureFlags } from "@/lib/config";
import type { BuildModelSummary, BuildSessionState, Kit, ModPart } from "@/lib/types";
import { cn } from "@/lib/utils";

/** 体验浮层按需加载：three.js 全家桶约 1MB raw，静态 import 会让列表页首屏
 *  移动端多 parse 约半秒（2026-11-13 王睿报「点进预拼装卡半秒」实测chunkdiff）。
 *  浮层只在点卡后挂载，ssr:false 无渲染差异。 */
const ModPartExperience = dynamic(() => import("@/features/modparts/ModPartExperience"), {
  ssr: false,
});

interface ModelListProps {
  models: BuildModelSummary[];
  /** M0-c：改件目录（flag 关闭时传空数组） */
  parts: ModPart[];
  kits: Kit[];
}

/** 品类轴选项（改件与品牌共用同一根轴，11-03 王睿定） */
const CATEGORY_ITEMS = buildConfig.categories
  .filter((c) => c !== ALL)
  .map((c) => ({ key: c, label: c }));

export default function ModelList({ models, parts, kits }: ModelListProps) {
  /* 改件域总开关（flag=false → 页面回到纯型号形态，改件模块整块不存在） */
  const modPartsOn = featureFlags.modPartsIndex;
  /* M2-a 改件体验浮层：列表页内全屏支架形态（信标口径在 ModPartExperience 头注） */
  const [expPart, setExpPart] = useState<ModPart | null>(null);
  /* 深链品类必须是品类轴上的值，否则不锁档（避免落进空分类的死角）；
     flag=false 时改件 chip 整枚不渲染，且 initialFilter 收到 partsEnabled=false
     → view 不可能落到 PARTS（编译期常量，无需运行时再兜一道） */
  const knownCat = (v?: string) => (v && CATEGORY_ITEMS.some((c) => c.key === v) ? v : undefined);
  const [f, dispatch] = useReducer(filterReducer, initialFilter(undefined, BRAND, modPartsOn));

  const [keyword, setKeyword] = useState("");
  const [sessions, setSessions] = useState<BuildSessionState[]>([]);
  const { favorites, isFavorite, toggle } = useModelFavorites();
  const router = useRouter();

  /* 挂载后读取本地进度存档（服务端渲染阶段无 localStorage） */
  useEffect(() => {
    setSessions(loadAllSessions());
  }, []);

  /* 深链 ?cat=<品类>&lib=改件 挂载时读 URL（2026-11-14 ISR 化后 HTML 是共享缓存，
     服务端不再读 searchParams）。两段 dispatch 顺序不可换：pick-category 有
     view===lib 守卫，先把 view 切到目标库再投档。ISR 缓存命中时深链会有一帧
     默认视图再切档——可接受，换的是首屏 TTFB 从 0.3–0.5s 到毫秒级。 */
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const cat = knownCat((sp.get("cat") ?? "").trim() || undefined);
    if (!cat) return;
    const lib = (sp.get("lib") ?? "").trim() === PARTS && modPartsOn ? PARTS : BRAND;
    dispatch({ type: "pick-view", view: lib });
    dispatch({ type: "pick-category", lib, value: cat });
    // 仅挂载一次：深链语义是"落点"，不是"跟随地址栏"
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* 本地进度存档按 modelId 建索引：型号卡据此显示底部进度条 */
  const sessionByModel = useMemo(() => {
    const map: Record<string, BuildSessionState> = {};
    for (const s of sessions ?? []) {
      if (s?.modelId) map[s.modelId] = s;
    }
    return map;
  }, [sessions]);

  const kitNameById = useMemo(() => new Map(kits.map((k) => [k.id, k.name])), [kits]);
  const kw = keyword.trim().toLowerCase();

  /* 型号：品牌模块吃品类档；看过/收藏走本机存档与收藏轴；改件模块内不出型号 */
  const filteredModels = useMemo(() => {
    if (!modelsVisible(f)) return [];
    const hit = (m: BuildModelSummary) =>
      !kw ||
      m.name.toLowerCase().includes(kw) ||
      m.series.toLowerCase().includes(kw) ||
      m.category.toLowerCase().includes(kw);
    const result = models.filter((m) => {
      if (f.view === MINE) return !!sessionByModel[m.id] && hit(m);
      if (f.view === FAVORITES) return favorites.includes(m.id) && hit(m);
      if (f.view === BRAND && f.brandCat && m.category !== f.brandCat) return false;
      return hit(m);
    });
    if (f.view === MINE) {
      /* 「看过」= 所有开始拼过的（有本地存档即算），最近拼过的排前 */
      result.sort(
        (a, b) =>
          (sessionByModel[b.id]?.updatedAt ?? "").localeCompare(sessionByModel[a.id]?.updatedAt ?? "")
      );
    }
    return result;
  }, [models, kw, f, sessionByModel, favorites]);

  /* 改件：改件模块吃品类档（与型号同一条品类轴）；品牌/看过/收藏模块内不出改件 */
  const filteredParts = useMemo(() => {
    if (!modPartsOn || !partsVisible(f)) return [];
    return parts.filter((p) => {
      if (f.view === PARTS && f.partsCat && p.category !== f.partsCat) return false;
      if (!kw) return true;
      return (
        p.title.toLowerCase().includes(kw) ||
        (p.intro ?? "").toLowerCase().includes(kw) ||
        (p.category ?? "").toLowerCase().includes(kw) ||
        (p.authorName ?? "").toLowerCase().includes(kw) ||
        (p.fitText ?? "").toLowerCase().includes(kw) ||
        p.kitIds.some((id) => (kitNameById.get(id) ?? "").toLowerCase().includes(kw))
      );
    });
  }, [modPartsOn, parts, kw, f, kitNameById]);

  /* chip 恒显示模块名（细分档不顶替库名，11-03 第七轮定稿）；筛选位由面板高亮承载 */
  const panelLib = f.view === PARTS ? PARTS : f.view === BRAND ? BRAND : null;
  const cat = activeCat(f);

  const nothing = filteredParts.length === 0 && filteredModels.length === 0;

  /* 空态文案跟着当前模块走，各档说各自的话 */
  const emptyText =
    f.view === PARTS
      ? cat
        ? `「${cat}」这一档还没有收录改件：换个档看看，或从上方「上传我的改件」投稿。`
        : "改件库里还没有收录：设计师入驻与收录正在推进，可从上方「上传我的改件」投稿。"
      : f.view === MINE
        ? "还没有看过的型号：进入任意型号工作台开拼，就会出现在这里。"
        : f.view === FAVORITES
          ? "还没有收藏的型号：点亮卡片右上角的星标，收藏会出现在这里。"
          : f.view === BRAND
            ? cat
              ? `「${cat}」这一档还没有收录型号。`
              : "品牌库里还没有符合条件的型号。"
            : "没有符合条件的内容，换个分类档或换个模块试试。";

  return (
    <div className="lm-col" style={{ gap: 12 }}>
      <SearchInput value={keyword} onChange={setKeyword} placeholder="搜索型号 / 系列 / 改件…" ariaLabel="搜索预拼装内容" />
      {/* 筛选行（11-03 王睿第七轮定稿）：全部 / 改件 / 品牌 / 看过 / 我的收藏 五枚并列互斥；
          顶层「全部」= 两库全部混排，面板里的「全部」= 本库全部（不回混排）；
          细分档只筛选、不顶替 chip 上的库名 */}
      <div className="lm-row" style={{ gap: 8, flexWrap: "wrap" }}>
        <button
          type="button"
          className={cn("lm-chip", f.view === ALL && "lm-chip--active")}
          aria-pressed={f.view === ALL}
          onClick={() => dispatch({ type: "pick-view", view: ALL })}
        >
          {ALL}
        </button>
        {modPartsOn ? (
          <button
            type="button"
            className={cn("lm-chip", f.view === PARTS && "lm-chip--active")}
            aria-expanded={f.view === PARTS && f.panel}
            aria-pressed={f.view === PARTS}
            aria-label={f.view === PARTS && f.panel ? "收起改件分类" : `改件分类：品类${f.partsCat ? `，当前：${f.partsCat}` : ""}`}
            onClick={() => dispatch({ type: "pick-view", view: PARTS })}
          >
            {PARTS}
          </button>
        ) : null}
        <button
          type="button"
          className={cn("lm-chip", f.view === BRAND && "lm-chip--active")}
          aria-expanded={f.view === BRAND && f.panel}
          aria-pressed={f.view === BRAND}
          aria-label={f.view === BRAND && f.panel ? "收起品牌筛选" : `品牌分类：品类${f.brandCat ? `，当前：${f.brandCat}` : ""}`}
          onClick={() => dispatch({ type: "pick-view", view: BRAND })}
        >
          {BRAND}
        </button>
        {[MINE, FAVORITES].map((key) => (
          <button
            key={key}
            type="button"
            className={cn("lm-chip", f.view === key && "lm-chip--active")}
            aria-pressed={f.view === key}
            onClick={() => dispatch({ type: "pick-view", view: key as typeof MINE | typeof FAVORITES })}
          >
            {key}
            {key === FAVORITES && favorites.length > 0 ? `（${favorites.length}）` : ""}
          </button>
        ))}
      </div>
      {panelLib && f.panel ? (
        <ChipRow
          items={[{ key: PANEL_ALL, label: ALL }, ...CATEGORY_ITEMS]}
          activeKey={panelActiveKey(f)}
          onChange={(k) => dispatch({ type: "pick-category", lib: panelLib, value: k })}
          ariaLabel={panelLib === PARTS ? "改件分类：品类" : "品牌筛选：品类"}
        />
      ) : null}
      {f.view === PARTS || f.view === ALL ? (
        <Button
          variant="soft"
          block
          icon={<IconPlus size={16} strokeWidth={2} />}
          onClick={() => router.push("/publish/mod-part")}
        >
          上传我的改件（投稿）
        </Button>
      ) : null}
      {/* 空态文案须解释"为什么少"，避免用户误判为数据丢失；各筛选模式另有专属引导 */}
      {nothing ? (
        <EmptyState
          icon={f.view === PARTS ? <IconGrid size={40} strokeWidth={1.5} /> : <IconWrench size={40} strokeWidth={1.5} />}
          text={emptyText}
        />
      ) : (
        <div className="lm-grid-2col">
          {filteredParts.map((p) => (
            <ModPartBuildCard
              key={p.id}
              part={p}
              kits={kits}
              onExperience={(id) => setExpPart(parts.find((x) => x.id === id) ?? null)}
            />
          ))}
          {filteredModels.map((m) => (
            <ModelCard
              key={m.id}
              model={m}
              session={sessionByModel[m.id] ?? null}
              favorite={isFavorite(m.id)}
              onToggleFavorite={() => toggle(m.id)}
            />
          ))}
        </div>
      )}
      <p className="lm-meta" style={{ textAlign: "center" }}>
        数据精度说明：「已验证」= 官方资料核验；「测试版」= 扫描重建中，不作精确承诺
      </p>
      {expPart ? <ModPartExperience part={expPart} onClose={() => setExpPart(null)} /> : null}
    </div>
  );
}
