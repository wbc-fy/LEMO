"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { pb, sessionUserId } from "@/lib/pocketbase";
import { growth, type GrowthCounts } from "@/lib/growth";

export default function GrowthCard({ owner }: { owner: string }) {
  const [data, setData] = useState<ReturnType<typeof growth>>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setError(false);
    void pb().send<GrowthCounts>("/api/lemo/growth", { method: "GET", requestKey: null })
      .then(result => {
        if (active && sessionUserId() === owner) setData(growth(result));
      })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [owner, attempt]);
  if (error) return <div className="lm-flow-row"><span className="lm-meta">暂时无法读取成长记录</span>
    <button onClick={() => setAttempt(n => n + 1)}>重试</button></div>;
  if (!data) return <p className="lm-meta">正在读取成长记录…</p>;
  return <details className="lm-growth">
    <summary>
      <span className="lm-growth__line"><b>Lv.{data.level} · {data.name}</b><span>成长记录 ›</span></span>
      <progress aria-label="等级进度" value={data.score} max={data.next?.min ?? data.score} />
      <span className="lm-meta">{data.score} 成长值 · {data.next ?
        "再积累 " + (data.next.min - data.score) + " 点成为" + data.next.name : "已达最高等级"}</span>
    </summary>
    {data.tasks.map(task => <Link className="lm-growth__line" key={task.key} href={task.href}>
      <span>{task.label} · {task.count}<small className="lm-meta">每项 {task.value} 点，最多 {task.limit} 项</small></span>
      <b>{task.points} 点 ›</b>
    </Link>)}
    <p className="lm-meta">按当前有效作品和藏品计算，删除或下架会相应扣减。等级用于展示，不影响权限或收益。</p>
  </details>;
}
