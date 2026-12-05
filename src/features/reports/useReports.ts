"use client";

/**
 * 举报记录数据态（指南 34）：身份门控 → 拉取 → 筛选切换。
 * 失败走 error 态（getMyReportsStrict 不吞异常），保证「加载失败可重试」。
 *
 * V3.1.1 身份隔离：登出/换号分支必须 invalidate 在途请求（见 requestGate），
 * 否则上一个账号的举报列表会在登出后写回；详情弹层由页面按 myId 变化清空。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/features/auth/useAuth";
import { filterReports, reportCounts, type ReportFilter } from "@/features/reports/reportsModel";
import { getMyReportsStrict } from "@/lib/api";
import { createRequestGate } from "@/lib/requestGate";
import type { ReportRecord } from "@/lib/types";

export type ReportsStatus = "login" | "loading" | "error" | "ready";

export default function useReports() {
  const { user, loggedOut, ready } = useAuth();
  const myId = user?.id ?? null;

  const [items, setItems] = useState<ReportRecord[]>([]);
  const [status, setStatus] = useState<ReportsStatus>("loading");
  const [filter, setFilter] = useState<ReportFilter>("all");
  const [attempt, setAttempt] = useState(0);
  const gate = useRef(createRequestGate());

  /* 身份一变就清场（与 ready 无关）：新账号资料在路上时，旧账号的举报记录不能留在屏上 */
  const identityRef = useRef<string | null>(myId);
  useEffect(() => {
    if (identityRef.current === myId) return;
    identityRef.current = myId;
    gate.current.invalidate();
    setItems([]);
    setStatus(myId ? "loading" : "login");
  }, [myId]);

  useEffect(() => {
    if (!ready) return;
    if (!myId) {
      // 首次解析出"未登录"：identity effect 不会触发，这里补清场
      gate.current.invalidate();
      setItems([]);
      setStatus("login");
      return;
    }
    const my = gate.current.begin();
    setStatus("loading");
    getMyReportsStrict()
      .then((list) => {
        if (!gate.current.isCurrent(my)) return;
        setItems(list);
        setStatus("ready");
      })
      .catch(() => {
        if (!gate.current.isCurrent(my)) return;
        setItems([]);
        setStatus("error");
      });
  }, [myId, ready, loggedOut, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  /* 统计与筛选都只针对**属于当前会话**的记录派生：任何来源混入的他人数据
     都不能进入 counts（否则换号后旧账号统计会残留在「共 N 条」里）。 */
  const owned = useMemo(
    () => (myId ? items.filter((item) => item.reporterId === myId) : []),
    [items, myId]
  );
  const counts = useMemo(() => reportCounts(owned), [owned]);
  const visible = useMemo(() => filterReports(owned, filter), [owned, filter]);

  return { status, items, visible, counts, filter, setFilter, retry, myId };
}
