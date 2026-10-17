"use client";

/**
 * 首页「继续拼装」模块（双核心战略入口之一）
 * - 读取本机预拼装进度存档（loadAllSessions），横向展示进行中的型号
 * - 点击直达工作台断点续拼；无进度时展示引导条
 * - 进度数据在 localStorage：挂载后再读取，避免 SSR/CSR 水合不一致
 */
import Link from "next/link";
import { useEffect, useState } from "react";
import Cover from "@/components/ui/Cover";
import { IconBolt, IconBuild, IconChevronRight, IconWrench } from "@/components/ui/Icons";
import { getBuildModels, loadAllSessions } from "@/lib/api";
import type { BuildModelSummary, BuildSessionState } from "@/lib/types";
import { clamp } from "@/lib/utils";

interface ProgressItem {
  session: BuildSessionState;
  model: BuildModelSummary;
  percent: number;
}

export default function ContinueBuildBar() {
  /* null = 尚未加载（首帧与 SSR 保持一致，避免水合不一致） */
  const [items, setItems] = useState<ProgressItem[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [sessions, models] = await Promise.all([
          Promise.resolve(loadAllSessions()),
          getBuildModels(),
        ]);
        if (cancelled) return;
        /* 只保留"进行中"的存档：stepIndex>0 且未完成；按更新时间倒序 */
        const list: ProgressItem[] = [];
        for (const s of sessions ?? []) {
          if (!s?.modelId || s.completedAt || !(s.stepIndex > 0)) continue;
          const model = (models ?? []).find((m) => m.id === s.modelId);
          if (!model || model.stepsCount <= 0) continue; // 坏数据/不可用型号跳过
          list.push({
            session: s,
            model,
            percent: Math.round(clamp((s.stepIndex / model.stepsCount) * 100, 1, 99)),
          });
        }
        list.sort((a, b) => (a.session.updatedAt < b.session.updatedAt ? 1 : -1));
        setItems(list.slice(0, 4));
      } catch {
        /* 读取失败静默降级：模块显示引导条即可，不影响首页其余内容 */
        if (!cancelled) setItems([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /* 首帧不渲染（等待本地数据），避免布局闪动可接受：模块高度小 */
  if (items === null) return null;

  /* 无进行中进度：轻量引导条（不占大版面） */
  if (items.length === 0) {
    return (
      <Link href="/build" className="lm-card lm-row" style={{ padding: "12px 16px", gap: 12, alignItems: "center", marginBottom: 20 }}>
        <span
          style={{
            width: 40, height: 40, borderRadius: 12, flex: "none",
            background: "var(--lemo-primary-soft, #EAF0FC)", color: "var(--lemo-primary)",
            display: "inline-flex", alignItems: "center", justifyContent: "center",
          }}
        >
          <IconBuild size={22} />
        </span>
        <span className="lm-col" style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <b style={{ fontSize: 14 }}>试试 3D 预拼装</b>
          <span className="lm-meta lm-ellipsis-1">买前先拼一遍：看板件分割、水口位置，心里有数再动手</span>
        </span>
        <IconChevronRight size={18} style={{ color: "var(--lemo-text-muted)", flex: "none" }} />
      </Link>
    );
  }

  return (
    <section style={{ marginBottom: 20 }}>
      <div className="lm-row--between" style={{ marginBottom: 10 }}>
        <h2 className="lm-section-title">继续拼装</h2>
        <Link href="/build" className="lm-meta" style={{ color: "var(--lemo-primary)", fontWeight: 500 }}>
          全部型号 ›
        </Link>
      </div>
      <div className="lm-row" style={{ gap: 12, overflowX: "auto", paddingBottom: 4 }}>
        {items.map(({ session, model, percent }) => (
          <Link
            key={model.id}
            href={`/build/${model.id}`}
            className="lm-card lm-row"
            style={{ flex: "none", width: 250, padding: 10, gap: 10, alignItems: "center" }}
            aria-label={`继续拼装 ${model.name}，进度 ${percent}%`}
          >
            <div style={{ width: 48, height: 48, borderRadius: 10, overflow: "hidden", flex: "none" }}>
              <Cover cover={model.cover} height={48} emojiSize={22} />
            </div>
            <span className="lm-col" style={{ flex: 1, minWidth: 0, gap: 4 }}>
              <span className="lm-ellipsis-1" style={{ fontSize: 13, fontWeight: 600 }}>{model.name}</span>
              {/* 进度条 + 百分比文字（不只靠颜色/长度表达） */}
              <span
                role="progressbar"
                aria-valuenow={percent}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="拼装进度"
                style={{ height: 5, borderRadius: 3, background: "var(--lemo-surface-soft)", overflow: "hidden", display: "block" }}
              >
                <span style={{ display: "block", width: `${percent}%`, height: "100%", borderRadius: 3, background: "var(--lemo-primary)" }} />
              </span>
              <span className="lm-meta">
                {session.mode === "quick" ? (
                  <IconBolt size={12} strokeWidth={2} style={{ verticalAlign: "-2px" }} />
                ) : (
                  <IconWrench size={12} strokeWidth={2} style={{ verticalAlign: "-2px" }} />
                )}{" "}
                {session.mode === "quick" ? "快速" : "自由"} · {percent}%
              </span>
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}
