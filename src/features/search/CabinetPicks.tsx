import { useEffect, useState } from "react";
import Link from "next/link";
import Button from "@/components/ui/Button";
import { useAuth } from "@/features/auth/useAuth";
import { readLinks } from "@/features/cabinet/kitLinks";
import ModPartCard from "@/features/modparts/ModPartCard";
import { cabinetKitReferences } from "@/lib/api/cabinet";
import { kitsByIds } from "@/lib/api/kits/search";
import { listModPartsPage } from "@/lib/api/modparts";
import { activeKitIds, kitUrl } from "@/lib/kitMarket";
import { cabinetPicks } from "@/lib/cabinetPicks";
import { displayKitTitle } from "@/lib/kitText";
import type { Kit } from "@/lib/types";

export default function CabinetPicks() {
  const { user, ready, isLoggedIn } = useAuth();
  if (!ready) return <p role="status">正在确认登录状态…</p>;
  if (!user || !isLoggedIn) return <p>登录后，可按展柜里的型号找改件。 <Link className="lm-product-link" href="/login?returnTo=%2Fsearch">去登录</Link></p>;
  return <Owned key={user.id} uid={user.id} />;
}

function Owned({ uid }: { uid: string }) {
  const [ids, setIds] = useState<string[]>();
  const [page, setPage] = useState(0);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    setFailed(false);
    cabinetKitReferences(uid).then(models => {
      if (!active) return;
      const links = readLinks(uid);
      for (const model of models) if (model.kitId) links.set(model.id, model.kitId);
      setIds([...activeKitIds(links, models)].filter(id => /^[a-z0-9]{15}$/.test(id)));
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [uid, attempt]);
  if (failed) return <Retry onClick={() => retry(attempt + 1)} />;
  if (!ids) return <p role="status">正在读取展柜型号…</p>;
  if (!ids.length) return <p>还没有关联模型档案的实体藏品。 <Link className="lm-product-link" href="/cabinet">去展柜关联型号</Link></p>;
  const start = page * 12;
  return <>
    <div className="lm-kit-query-tools">
      <span>展柜型号 {start + 1}–{Math.min(start + 12, ids.length)} / {ids.length}</span>
      {page > 0 && <button type="button" className="lm-product-link" onClick={() => setPage(page - 1)}>上一组</button>}
      {start + 12 < ids.length && <button type="button" className="lm-product-link" onClick={() => setPage(page + 1)}>下一组</button>}
    </div>
    <Batch key={page} ids={ids.slice(start, start + 12)} />
  </>;
}

function Retry({ onClick }: { onClick: () => void }) {
  return <>
    <p role="status">读取适配资料失败。</p>
    <Button variant="soft" block type="button" onClick={onClick}>重试</Button>
  </>;
}

function Batch({ ids }: { ids: string[] }) {
  const [kits, setKits] = useState<Kit[]>();
  const [selected, select] = useState("");
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const key = ids.join(",");
  useEffect(() => {
    let active = true;
    setFailed(false);
    kitsByIds(key.split(","), { titles: "page" }).then(rows => {
      if (active) setKits(rows);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [key, attempt]);
  if (failed) return <Retry onClick={() => retry(attempt + 1)} />;
  if (!kits) return <p role="status">正在查询型号…</p>;
  if (!kits.length) return <p>这组型号暂无公开档案。</p>;
  return <>
    <div className="lm-kit-query-tools" role="group" aria-label="我的展柜型号">
      {[{ id: "", name: "本组全部" }, ...kits].map(kit => <button type="button" key={kit.id}
        className={"lm-chip" + (selected === kit.id ? " lm-chip--active" : "")}
        aria-pressed={selected === kit.id} onClick={() => select(kit.id)}>
        {kit.id ? displayKitTitle(kit) : kit.name}
      </button>)}
    </div>
    <Matches key={selected} kits={selected ? kits.filter(k => k.id === selected) : kits} />
  </>;
}

function Matches({ kits }: { kits: Kit[] }) {
  const [attempt, retry] = useState(0);
  const [rows, setRows] = useState<ReturnType<typeof cabinetPicks>>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    setFailed(false);
    const filter = kits.length === 1 ? { kitId: kits[0].id, currentKit: kits[0] } : { kitIds: kits.map(k => k.id) };
    listModPartsPage({ ...filter, perPage: 48, strict: true }).then(result => {
      if (active) setRows(cabinetPicks(kits, result.parts).slice(0, 8));
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [kits, attempt]);
  if (failed) return <Retry onClick={() => retry(attempt + 1)} />;
  if (!rows) return <p role="status">正在匹配改件…</p>;
  return <>
    {!rows.length && <p role="status">所选型号暂无明确适配的公开改件。</p>}
    <div className="lm-grid-2col">
      {rows.map(({ part, kit, exact }) => <ModPartCard key={part.id}
        part={{ ...part, searchFit: (exact ? "指定型号" : "系列通用") + " · " + displayKitTitle(kit) }} />)}
    </div>
    {kits.length === 1 && <Link className="lm-product-link" href={kitUrl(kits[0].id)}>查看这款模型的全部改件</Link>}
  </>;
}
