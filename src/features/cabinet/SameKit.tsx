"use client";
import { useCallback, useContext, useEffect, useState } from "react";
import { useAuth } from "@/features/auth/useAuth";
import { sharedAccount } from "@/lib/api/core/site-routing";
import { siteKit, siteLink } from "@lemo/cabinet/links";
import { kitHref } from "@/lib/siteTags";
import { useKitWatch } from "@/features/kits/useKitWatch";
import { useSiteCatalog } from "@/features/kits/useSiteCatalog";
import { cabinetKitReferences } from "@/lib/api/cabinet";
import { kitsByIds } from "@/lib/api/kits/search";
import { IconBook, IconPlus, IconHeart, IconChevronRight } from "@/components/ui/Icons";
import Sheet from "@/components/ui/Sheet";
import type { Kit } from "@/lib/types";
import { JournalContext } from "./JournalContext";
import AddItemSheet from "./AddItemSheet";
import s from "./journal.module.css";

function useExact(id: string) {
  const [item, set] = useState<Kit | null>();
  const load = useCallback(async () => (await kitsByIds([id])).find(k => k.id === id) ?? null, [id]);
  const scoped = siteKit(id);
  const allowed = scoped && sharedAccount && siteLink(id);
  const authorized = useSiteCatalog(allowed ? load : null);
  useEffect(() => {
    if (!id || scoped) return;
    let active = true;
    kitsByIds([id])
      .then((rows) => {
        if (active) set(rows.find((k) => k.id === id) ?? null);
      })
      .catch(() => {
        if (active) set(null);
      });
    return () => {
      active = false;
    };
  }, [id, scoped]);
  if (scoped) return allowed ? authorized : null;
  return item?.id === id ? item : item === null ? null : undefined;
}
export function SameKit({ id }: { id: string }) {
  const kit = useExact(id);
  return kit ? <SameKitActions kit={kit} /> : null;
}

// 私有型号心愿仅保存在当前账号的本站清单，不能写入共享展柜日志。
function LocalWish({kit}: {kit:Kit}) {
  const {watch,key,toggle} = useKitWatch();
  if (watch.wishes.some(row=>row.id===kit.id)) return <a className={s.line} href="/kits/watch">查看想买清单<IconChevronRight size={16} /></a>;
  return <button type="button" className={s.line} disabled={!key || key.endsWith(".guest")} onClick={()=>toggle(kit)}>
    <IconHeart size={18} />加入本机想买清单<IconChevronRight size={16} />
  </button>;
}

export function SameKitActions({kit}: {kit:Kit}) {
  const { user, ready } = useAuth();
  const key = encodeURIComponent(kit.id);
  function target(action: string) {
    const path = "/cabinet?" + action + "=" + key;
    return user ? path : "/login?returnTo=" + encodeURIComponent(path);
  }
  return (
    <div className={s.sameKit}>
      <a className={s.line} href={kitHref(kit.id)}>
        <IconBook size={18} />
        <div>
          查看模型资料<small>{[kit.name, kit.version, kit.productNo].filter(Boolean).join(" · ")}</small>
        </div>
        <IconChevronRight size={16} />
      </a>
      {ready && (
        <>
          <a className={s.line} href={target("collectKit")}>
            <IconPlus size={18} />
            我也有这款
            <IconChevronRight size={16} />
          </a>
          {siteKit(kit.id) ? <LocalWish kit={kit} /> : <a className={s.line} href={target("wishKit")}>
            <IconHeart size={18} />
            加入心愿单
            <IconChevronRight size={16} />
          </a>}
        </>
      )}
    </div>
  );
}

// 回跳只携带型号主键。重新查库，禁止把来源展柜的图文、档案或价格当作入柜初值。
export function CollectIntent() {
  const c = useContext(JournalContext)!;
  const [intent, set] = useState<{ id: string; wish: boolean }>();
  const [adding, add] = useState(false);
  useEffect(() => {
    const url = new URL(location.href);
    const collect = url.searchParams.get("collectKit");
    const id = collect || url.searchParams.get("wishKit");
    if (!id || id.length > 128) return;
    // 抽屉会新增一条历史记录。先清掉展柜原页的一次性参数，否则关闭回退后刷新会重开。
    url.searchParams.delete("collectKit");
    url.searchParams.delete("wishKit");
    history.replaceState(history.state, "", url.pathname + url.search + url.hash);
    set({ id, wish: !collect });
  }, []);
  const kit = useExact(intent?.id ?? "");
  const owner = c.owner.id;
  const loadLinks = useCallback(() => cabinetKitReferences(owner), [owner]);
  const refs = useSiteCatalog(kit && siteKit(kit.id) ? loadLinks : null);
  function close() {
    set(undefined);
  }
  if (!intent) return null;
  const linked = refs?.find(row=>row.kitId===intent.id);
  const existing = c.data.models.find(m => m.kitId === intent.id || linked?.id === m.id);
  if (kit && adding)
    return (
      <AddItemSheet
        open
        initialKit={kit}
        ownerId={c.owner.id}
        author={c.owner.name}
        onAdded={c.data.onAdded}
        onClose={close}
      />
    );
  const wished = !!c.state.plans[intent.id];
  return (
    <Sheet open title={intent.wish ? "加入心愿单" : "同款入柜"} onClose={close}>
      <div className={s.body}>
        {!kit ? (
          <p role="status">{kit === null ? "无法确认这个版本，请返回原展柜重试。" : "正在核对型号…"}</p>
        ) : (
          <>
            <h3>{kit.name}</h3>
            <small>
              {[kit.brand, kit.grade, kit.scale, kit.version, kit.productNo].filter(Boolean).join(" · ")}
            </small>
            {existing ? (
              <>
                <p>已入柜，可在藏品档案中管理同款多盒。</p>
                <button
                  className={s.line}
                  onClick={() => {
                    close();
                    c.data.setDetailModel(existing);
                  }}
                >
                  查看我的藏品
                  <IconChevronRight size={16} />
                </button>
              </>
            ) : intent.wish && siteKit(kit.id) ? <LocalWish kit={kit} /> : intent.wish ? (
              wished ? (
                <p>已在你的心愿单中。</p>
              ) : (
                <button
                  className={s.line}
                  disabled={!c.ready || !["local", "synced"].includes(c.status)}
                  onClick={() => {
                    c.save({
                      plans: { ...c.state.plans, [kit.id]: { rank: "很想要", budget: "", pre: false } },
                    });
                    close();
                    c.data.setSection("sets");
                  }}
                >
                  <IconHeart size={18} />
                  确认加入私人心愿单
                </button>
              )
            ) : (
              <>
                <p>{siteKit(kit.id) ? "仅关联本站型号，请自行填写藏品名称和照片。" : "从模型库带入型号和可用的图片，也可以换成自己的照片。"}</p>
                <button className={s.line} onClick={() => add(true)}>
                  <IconPlus size={18} />
                  填写入柜资料
                  <IconChevronRight size={16} />
                </button>
              </>
            )}
          </>
        )}
      </div>
    </Sheet>
  );
}
