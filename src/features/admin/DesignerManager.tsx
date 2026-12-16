"use client";

import { useEffect, useState } from "react";
import { confirmAction } from "@/components/ui/ActionDialog";
import SearchInput from "@/components/ui/SearchInput";
import Sheet from "@/components/ui/Sheet";
import { ErrorBox, SkeletonRows } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { type Honor, honors, Insignia, titles } from "@/features/modparts/DesignerBadges";
import styles from "@/features/modparts/Honors.module.css";
import { pb } from "@/lib/pocketbase";
import type { User } from "@/lib/types";

type Work = { id: string; title: string; rev: number; updated: string; approved: number };
type Review = { codes: Honor[]; works: Work[]; more: boolean };
const path = "/api/lemo/admin/honors";

export function usePrimaryAdmin() {
  const [primary, setPrimary] = useState(false);
  useEffect(() => {
    let live = true;
    pb().send<{primary: boolean}>(path, { method: "GET", requestKey: null })
      .then(data => { if (live) setPrimary(data.primary); }).catch(() => {});
    return () => { live = false; };
  }, []);
  return primary;
}

export default function DesignerManager({ user, close }: { user: User; close: () => void }) {
  const [data, setData] = useState<Review>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [q, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [version, refresh] = useState(0);
  const toast = useToast();
  const owner = user.id;
  useEffect(() => {
    let live = true;
    setFailed(false);
    setData(undefined);
    const timer = setTimeout(() => {
      pb().send<Review>(path, {method: "GET", query: {owner, page, q}, requestKey: null})
        .then(review => { if (live) setData(review); }).catch(() => { if (live) setFailed(true); });
    }, q ? 250 : 0);
    return () => { live = false; clearTimeout(timer); };
  }, [owner, page, q, version]);

  async function change(code: Honor | "work", on: boolean, work?: Work) {
    const action = code === "work" ? on ? "收录" : "移出" : on ? "颁发" : "撤销";
    const label = code === "work" ? work?.title : titles[code];
    const message = code === "certified" && !on ? "撤销后，该设计师的全部作品将移出认证区。再次认证需重新收录。" :
      "确认" + action + " @" + user.handle + " 的「" + label + "」？";
    if (!await confirmAction(action + (work ? "作品" : "头衔"), message)) return;
    setBusy(true);
    try {
      await pb().send(path, {method: "POST", body: {owner, code, on, part: work?.id, rev: work?.rev, updated: work?.updated}});
      toast.show("已" + action + "「" + label + "」", "success");
      if (code === "certified") { setQuery(""); setPage(1); }
    } catch {
      toast.show("操作失败，请核对权限和作品状态后重试", "error");
    } finally {
      setBusy(false);
      refresh(i => i+1);
    }
  }

  return <Sheet open onClose={close} title={"荣誉与认证 · @" + user.handle}>
    {failed ? <ErrorBox onRetry={() => refresh(i => i+1)} /> : <>
      {data ? honors.map(code => {
        const active = data.codes.includes(code);
        return <div className={styles.row} key={code}>
          <Insignia code={code} />
          <button className={styles.action} disabled={busy || (!active && user.isBanned)} onClick={() => change(code,!active)}>
            {active ? "撤销" : "颁发"}<span className="lm-sr-only">{titles[code]}</span>
          </button>
        </div>;
      }) : <SkeletonRows count={2} />}
      <h3 className={styles.heading}>作品收录</h3>
      <SearchInput value={q} onChange={v => { setQuery(v); setPage(1); }} placeholder="搜索已发布的改件" ariaLabel="搜索已发布的改件" />
      {data && (!data.codes.includes("certified") ? <p className="lm-meta">认证设计师后可收录作品</p> : <>
        {!data.works.length && <p className="lm-meta">没有匹配的公开作品</p>}
        {data.works.map(work => <div key={work.id} className={styles.row}>
          <a className={styles.work} href={"/mod-parts/"+work.id} target="_blank" rel="noopener noreferrer">{work.title} ↗</a>
          <button className={styles.action} disabled={busy || (!work.approved && user.isBanned)} onClick={() => change("work",!work.approved,work)}>
            {work.approved ? "移出" : "收录"}
          </button>
        </div>)}
        {(page > 1 || data.more) && <div className={styles.row}>
          <button className={styles.action} disabled={page===1} onClick={() => setPage(page-1)}>上一页</button>
          <span>{page}</span>
          <button className={styles.action} disabled={!data.more} onClick={() => setPage(page+1)}>下一页</button>
        </div>}
      </>)}
    </>}
  </Sheet>;
}
