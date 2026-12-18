"use client";

/** B6 店铺外链治理：失效标记停用/恢复（停用后消费端不渲染，作品详情仍可访问）。
 *  设计师自维规则已开（ownerId=本人），本面板是运营治理面（isAdmin）。
 *  R-14：店主改过 url 的店铺会落 needsReview=true（消费端暂不渲染可点击外链），
 *  本面板是唯一核准通道（核准=清复核位）。 */
import { useCallback, useEffect, useState } from "react";
import Button from "@/components/ui/Button";
import { EmptyState, ErrorBox, SkeletonRows } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { approveBuyLink, approveShopReview, listAllShops, listPendingBuyLinks, setShopStatus } from "@/lib/api";
import type { PendingBuyLink } from "@/lib/api";
import type { DesignerShop } from "@/lib/types";

export default function ShopsPanel() {
  const [shops, setShops] = useState<DesignerShop[] | null>(null);
  const [buys, setBuys] = useState<PendingBuyLink[] | null>(null);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const toast = useToast();

  const load = useCallback(async () => {
    setError("");
    try {
      const [shopList, buyList] = await Promise.all([listAllShops(), listPendingBuyLinks()]);
      setShops(shopList);
      setBuys(buyList);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载失败");
      setShops(null);
      setBuys(null);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const toggle = async (s: DesignerShop) => {
    const next = s.status === "disabled" ? "active" : "disabled";
    setBusyId(s.id);
    try {
      await setShopStatus(s.id, next);
      setShops((list) => list?.map((x) => (x.id === s.id ? { ...x, status: next } : x)) ?? null);
      toast.show(next === "disabled" ? "已停用：改件页不再展示该外链" : "已恢复展示", "success");
    } catch (err) {
      toast.show(err instanceof Error ? err.message : "操作失败", "error", () => void toggle(s));
    } finally {
      setBusyId(null);
    }
  };

  const approve = async (s: DesignerShop) => {
    setBusyId(s.id);
    try {
      await approveShopReview(s.id);
      setShops((list) => list?.map((x) => (x.id === s.id ? { ...x, needsReview: false } : x)) ?? null);
      toast.show("已核准：该外链恢复可点击展示", "success");
    } catch (err) {
      toast.show(err instanceof Error ? err.message : "操作失败", "error", () => void approve(s));
    } finally {
      setBusyId(null);
    }
  };

  const approvePart = async (part: PendingBuyLink) => {
    setBusyId(part.id);
    try {
      await approveBuyLink(part.id);
      setBuys((list) => list?.filter((item) => item.id !== part.id) ?? null);
      toast.show("已核准：作品页的商品链接恢复可点击", "success");
    } catch (err) {
      toast.show(err instanceof Error ? err.message : "操作失败", "error", () => void approvePart(part));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="lm-col" style={{ gap: 12 }}>
      <p className="lm-meta" style={{ margin: 0 }}>
        店铺外链失效标记：停用后改件详情「去哪买」不再渲染该链接，作品页本身不受影响。
        店主改过的链接会进入「待复核」，核准后恢复可点击展示。
      </p>
      {!shops && !error ? (
        <SkeletonRows count={3} />
      ) : error ? (
        <ErrorBox title="店铺列表加载失败" desc={error} onRetry={() => void load()} />
      ) : !shops?.length ? (
        <EmptyState text="还没有收录店铺外链。" />
      ) : (
        <ul className="lm-col" style={{ gap: 8, listStyle: "none", margin: 0, padding: 0 }}>
          {shops.map((s) => (
            <li key={s.id} className="lm-card lm-card--pad lm-row lm-row--between" style={{ gap: 8 }}>
              <span className="lm-col" style={{ gap: 2, minWidth: 0 }}>
                <b style={{ fontSize: 14 }}>{s.label || s.platform}</b>
                <span className="lm-meta lm-ellipsis-1">{s.url}</span>
              </span>
              <span className="lm-row" style={{ gap: 8, alignItems: "center" }}>
                {s.needsReview ? <span className="lm-badge lm-badge--neutral">待复核</span> : null}
                <span className={`lm-badge lm-badge--${s.status === "disabled" ? "neutral" : "success"}`}>
                  {s.status === "disabled" ? "已停用" : "展示中"}
                </span>
                {s.needsReview ? (
                  <Button size="sm" variant="primary" loading={busyId === s.id} disabled={busyId !== null && busyId !== s.id} onClick={() => void approve(s)}>
                    核准外链
                  </Button>
                ) : null}
                <Button size="sm" variant={s.status === "disabled" ? "secondary" : "danger"} loading={busyId === s.id} disabled={busyId !== null && busyId !== s.id} onClick={() => void toggle(s)}>
                  {s.status === "disabled" ? "恢复" : "停用"}
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}

      {error ? null : (
        <>
          <h2 className="lm-section-title" style={{ marginTop: 8 }}>作品商品链接（待复核）</h2>
          <p className="lm-meta" style={{ margin: 0 }}>
            设计师在发布页为单件作品填写的商品链接；核准后作品页才可点击，改链会重新进入本清单。
          </p>
          {!buys ? (
            <SkeletonRows count={2} />
          ) : !buys.length ? (
            <p className="lm-meta" style={{ margin: 0 }}>没有待复核的作品商品链接。</p>
          ) : (
            <ul className="lm-col" style={{ gap: 8, listStyle: "none", margin: 0, padding: 0 }}>
              {buys.map((part) => (
                <li key={part.id} className="lm-card lm-card--pad lm-row lm-row--between" style={{ gap: 8 }}>
                  <span className="lm-col" style={{ gap: 2, minWidth: 0 }}>
                    <b style={{ fontSize: 14 }} className="lm-ellipsis-1">{part.title}</b>
                    <span className="lm-meta lm-ellipsis-1">{part.buyUrl}</span>
                  </span>
                  <Button size="sm" variant="primary" loading={busyId === part.id} disabled={busyId !== null && busyId !== part.id} onClick={() => void approvePart(part)}>
                    核准外链
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
