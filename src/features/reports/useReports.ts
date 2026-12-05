"use client";

/**
 * 举报记录数据态（指南 34）：身份门控 → 拉取 → 筛选切换。
 * 失败走 error 态（getMyReportsStrict 不吞异常），保证「加载失败可重试」。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/features/auth/useAuth";
import { filterReports, reportCounts, type ReportFilter } from "@/features/reports/reportsModel";
import { getMyReportsStrict } from "@/lib/api";
import type { ReportRecord } from "@/lib/types";

export type ReportsStatus = "login" | "loading" | "error" | "ready";

export default function useReports() {
  const { user, loggedOut, ready } = useAuth();
  const myId = user?.id ?? null;

  const [items, setItems] = useState<ReportRecord[]>([]);
  const [status, setStatus] = useState<ReportsStatus>("loading");
  const [filter, setFilter] = useState<ReportFilter>("all");
  const [attempt, setAttempt] = useState(0);
  const seq = useRef(0);

  useEffect(() => {
    if (!ready) return;
    if (!myId) {
      setItems([]);
      setStatus("login");
      return;
    }
    const my = ++seq.current;
    setStatus("loading");
    getMyReportsStrict()
      .then((list) => {
        if (my !== seq.current) return;
        setItems(list);
        setStatus("ready");
      })
      .catch(() => {
        if (my !== seq.current) return;
        setItems([]);
        setStatus("error");
      });
  }, [myId, ready, loggedOut, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const counts = useMemo(() => reportCounts(items), [items]);
  const visible = useMemo(() => filterReports(items, filter), [items, filter]);

  return { status, items, visible, counts, filter, setFilter, retry };
}
