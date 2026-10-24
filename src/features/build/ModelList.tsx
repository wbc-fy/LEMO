"use client";

/**
 * 预拼装型号列表（规范 §05.2）
 * - 搜索 + 筛选行（并列三入口）：「分类」（全部/各品类，点开才展开）、
 *   「我的」（所有开始拼过的型号，最近在前）、「我的收藏」（星标型号）
 * - 型号卡右上角星标收藏（favorites.ts 本地优先 + 事件联动）
 * - 列表页不加载完整 3D 资源（轻量化，§01.1）
 * - 会话存档只在客户端读取（避免 SSR/CSR 数据不一致导致水合错误）
 */
import { useEffect, useMemo, useState } from "react";
import ChipRow from "@/components/ui/Chips";
import SearchInput from "@/components/ui/SearchInput";
import { IconSliders, IconWrench } from "@/components/ui/Icons";
import { EmptyState } from "@/components/ui/States";
import ModelCard from "@/features/build/ModelCard";
import { useModelFavorites } from "@/features/build/favorites";
import { loadAllSessions } from "@/lib/api";
import { buildConfig } from "@/lib/config";
import type { BuildModelSummary, BuildSessionState } from "@/lib/types";
import { cn } from "@/lib/utils";

const MINE = "我的";
const FAVORITES = "我的收藏";

interface ModelListProps {
  models: BuildModelSummary[];
}

export default function ModelList({ models }: ModelListProps) {
  const [keyword, setKeyword] = useState("");
  const [category, setCategory] = useState<string>("全部");
  /* 分类选项面板：默认收起，选中任一档后自动收回（下拉菜单语义） */
  const [catOpen, setCatOpen] = useState(false);
  const [sessions, setSessions] = useState<BuildSessionState[]>([]);
  const { favorites, isFavorite, toggle } = useModelFavorites();

  /* 挂载后读取本地进度存档（服务端渲染阶段无 localStorage） */
  useEffect(() => {
    setSessions(loadAllSessions());
  }, []);

  /* 本地进度存档按 modelId 建索引：型号卡据此显示底部进度条 */
  const sessionByModel = useMemo(() => {
    const map: Record<string, BuildSessionState> = {};
    for (const s of sessions ?? []) {
      if (s?.modelId) map[s.modelId] = s;
    }
    return map;
  }, [sessions]);

  /* 名称/系列/品类三字段模糊搜索（空关键词不过滤） */
  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    const hit = (m: BuildModelSummary) =>
      !kw ||
      m.name.toLowerCase().includes(kw) ||
      m.series.toLowerCase().includes(kw) ||
      m.category.toLowerCase().includes(kw);
    const result = (models ?? []).filter((m) => {
      if (category === MINE) return !!sessionByModel[m.id] && hit(m);
      if (category === FAVORITES) return favorites.includes(m.id) && hit(m);
      if (category !== "全部" && m.category !== category) return false;
      return hit(m);
    });
    if (category === MINE) {
      /* 「我的」= 所有开始拼过的（有存档即算），最近拼过的排前 */
      result.sort(
        (a, b) =>
          (sessionByModel[b.id]?.updatedAt ?? "").localeCompare(sessionByModel[a.id]?.updatedAt ?? "")
      );
    }
    return result;
  }, [models, keyword, category, sessionByModel, favorites]);

  /* 收起状态下也看得出筛的是哪一档：按钮长出当前分类名＝非颜色状态信号（红线） */
  const isPlainCategory = category !== "全部" && category !== MINE && category !== FAVORITES;
  const catLabel = !catOpen && isPlainCategory ? category : "分类";

  return (
    <div className="lm-col" style={{ gap: 12 }}>
      <SearchInput value={keyword} onChange={setKeyword} placeholder="搜索型号 / 系列…" ariaLabel="搜索预拼装型号" />
      {/* 筛选行：分类（下拉）/ 我的 / 我的收藏 三入口并列；点激活中的独立 chip 可回「全部」 */}
      <div className="lm-row" style={{ gap: 8, flexWrap: "wrap" }}>
        <button
          type="button"
          className={cn("lm-chip", catOpen && "lm-chip--active")}
          /* 全局 reset 把 svg 设为 display:block（globals.css）——图标与文字
             并排必须 flex 化，否则文字被块级 svg 挤到下一行 */
          style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
          aria-expanded={catOpen}
          aria-label={catOpen ? "收起分类筛选" : `分类筛选${isPlainCategory ? `，当前：${category}` : ""}`}
          onClick={() => setCatOpen((v) => !v)}
        >
          <IconSliders size={14} strokeWidth={2} /> {catLabel}
        </button>
        {[MINE, FAVORITES].map((key) => (
          <button
            key={key}
            type="button"
            className={cn("lm-chip", category === key && "lm-chip--active")}
            aria-pressed={category === key}
            onClick={() => setCategory(category === key ? "全部" : key)}
          >
            {key}
            {key === FAVORITES && favorites.length > 0 ? `（${favorites.length}）` : ""}
          </button>
        ))}
      </div>
      {catOpen ? (
        <ChipRow
          items={[{ key: "全部", label: "全部" }, ...buildConfig.categories.filter((c) => c !== "全部").map((c) => ({ key: c, label: c }))]}
          activeKey={isPlainCategory ? category : "全部"}
          onChange={(k) => {
            setCategory(k);
            setCatOpen(false);
          }}
          ariaLabel="型号分类筛选"
        />
      ) : null}
      {/* 空态文案须解释"为什么少"，避免用户误判为数据丢失；各筛选模式另有专属引导 */}
      {filtered.length === 0 ? (
        <EmptyState
          icon={<IconWrench size={40} strokeWidth={1.5} />}
          text={
            category === MINE
              ? "还没有开始拼过的型号：进入任意型号工作台开工，就会出现在这里。"
              : category === FAVORITES
                ? "还没有收藏的型号：点亮卡片右上角的星标，收藏会出现在这里。"
                : "没有符合条件的型号。首版仅收录少量已授权/自制模型，更多型号将随授权推进逐步上架。"
          }
        />
      ) : (
        <div className="lm-grid-2col">
          {filtered.map((m) => (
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
    </div>
  );
}
