"use client";

/**
 * 预拼装型号列表（规范 §05.2）
 * - 搜索、品类筛选、数据完整度提示、继续上次进度
 * - 列表页不加载完整 3D 资源（轻量化，§01.1）
 * - 会话存档只在客户端读取（避免 SSR/CSR 数据不一致导致水合错误）
 */
import { useEffect, useMemo, useState } from "react";
import ChipRow from "@/components/ui/Chips";
import SearchInput from "@/components/ui/SearchInput";
import { IconWrench } from "@/components/ui/Icons";
import { EmptyState } from "@/components/ui/States";
import ModelCard from "@/features/build/ModelCard";
import { loadAllSessions } from "@/lib/api";
import { buildConfig } from "@/lib/config";
import type { BuildModelSummary, BuildSessionState } from "@/lib/types";

export default function ModelList({ models }: { models: BuildModelSummary[] }) {
  const [keyword, setKeyword] = useState("");
  const [category, setCategory] = useState<string>("全部");
  const [sessions, setSessions] = useState<BuildSessionState[]>([]);

  /* 挂载后读取本地进度存档（服务端渲染阶段无 localStorage） */
  useEffect(() => {
    setSessions(loadAllSessions());
  }, []);

  /* 本地进度存档按 modelId 建索引：型号卡据此显示"继续拼装"进度徽标 */
  const sessionByModel = useMemo(() => {
    const map: Record<string, BuildSessionState> = {};
    for (const s of sessions ?? []) {
      if (s?.modelId) map[s.modelId] = s;
    }
    return map;
  }, [sessions]);

  /* 品类精确匹配 + 名称/系列/品类三字段模糊搜索（空关键词不过滤） */
  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return (models ?? []).filter((m) => {
      if (category !== "全部" && m.category !== category) return false;
      if (!kw) return true;
      return (
        m.name.toLowerCase().includes(kw) ||
        m.series.toLowerCase().includes(kw) ||
        m.category.toLowerCase().includes(kw)
      );
    });
  }, [models, keyword, category]);

  return (
    <div className="lm-col" style={{ gap: 12 }}>
      <SearchInput value={keyword} onChange={setKeyword} placeholder="搜索型号 / 系列…" ariaLabel="搜索预拼装型号" />
      <ChipRow
        items={buildConfig.categories.map((c) => ({ key: c, label: c }))}
        activeKey={category}
        onChange={setCategory}
        ariaLabel="品类筛选"
      />
      {/* 空态文案须解释"为什么少"（授权推进中），避免用户误判为数据丢失 */}
      {filtered.length === 0 ? (
        <EmptyState icon={<IconWrench size={40} strokeWidth={1.5} />} text="没有符合条件的型号。首版仅收录少量已授权/自制模型，更多型号将随授权推进逐步上架。" />
      ) : (
        <div className="lm-grid-2col">
          {filtered.map((m) => (
            <ModelCard key={m.id} model={m} session={sessionByModel[m.id] ?? null} />
          ))}
        </div>
      )}
      <p className="lm-meta" style={{ textAlign: "center" }}>
        数据精度说明：「已验证」= 官方资料核验；「测试版」= 扫描重建中，不作精确承诺
      </p>
    </div>
  );
}
