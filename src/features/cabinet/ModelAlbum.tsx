"use client";
import ReviewImage from "@/components/ui/ReviewImage";

import { useEffect, useMemo, useRef, useState } from "react";
import type { OwnedModel } from "@/lib/types";
import { useAuth } from "@/features/auth/useAuth";
import { apiConfig, uploadConfig } from "@/lib/config";
import { pb } from "@/lib/pocketbase";
import { formatDate } from "@/lib/utils";
import { q, rk } from "@/lib/api/core";
import { albumEvent, albumStatuses, enqueueAlbum, flushAlbums, type AlbumStatus } from "./albumQueue";
import { useAlbumPhotos } from "./useAlbumPhotos";
import { confirmAction } from "@/components/ui/ActionDialog";
import { useToast } from "@/components/ui/Toast";
import Lightbox from "@/components/ui/Lightbox";
import { IconPlus, IconChevronRight, IconClose } from "@/components/ui/Icons";
import AlbumTiles from "./AlbumTiles";
import { useAlbumLead } from "./AlbumLead";
import s from "./album.module.css";

type Album = { id: string; collectionId: string; title: string; lead: string; photo: string[]; published: boolean; created: string };
const collection = "owned_albums";
const limit = uploadConfig.maxPhotos;
const label = (row: Album) => row.title || "随拍 · " + formatDate(row.created);
const refs = (row: Album) => row.photo.map((_,i) => row.id + ":" + i);

function photoUrl(b: Album, name: string, token: string, thumb = false) {
  return pb().files.getURL(b, name, {
    ...(token ? { token } : {}), ...(thumb ? {thumb:"320x320"} : {}),
  });
}

export default function ModelAlbum({ model, editable, onEdit }: { model: OwnedModel; editable: boolean; onEdit?: (model: OwnedModel) => void }) {
  const { user } = useAuth();
  const { ownerId, id } = model;
  const owner = editable && user?.id === ownerId;
  const replace = useAlbumLead()?.replace;
  const toast = useToast();
  const picker = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<Album[]>([]);
  const [record, setRecord] = useState("");
  const [token, setToken] = useState("");
  const [refresh, reload] = useState(0);
  const [title, setTitle] = useState("");
  const [adding, appendTo] = useState<Album | null>(null);
  const [creating, create] = useState(false);
  const [selection, select] = useState<File[]>([]);
  const prepared = useAlbumPhotos(selection);
  const [queued, setQueued] = useState<AlbumStatus[]>([]);
  const [published, publish] = useState(false);
  const [progress, report] = useState("");
  const [error, fail] = useState("");
  const [expanded, expand] = useState("");
  const [draft, choose] = useState<string[] | null>(null);
  const [slide, show] = useState<number | null>(null);
  const [visibleCount, reveal] = useState(6);
  const busy = !!progress;
  const editing = creating || !!adding;
  const capacity = limit - (adding?.photo.length ?? 0);

  useEffect(() => {
    if (apiConfig.backend === "mock") return;
    let active = true;
    async function read() {
      const row = await pb().collection("owned_models").getFirstListItem(
        "ownerId=" + q(ownerId) + " && legacyId=" + q(id), { fields: "id", requestKey: rk() });
      if (!active) return;
      setRecord(row.id);
      const list = await pb().collection(collection).getFullList<Album>({
        filter: "model=" + q(row.id) + (owner ? "" : " && published=true"),
        sort: "-created,-id", requestKey: rk(),
      });
      const key = owner && list.length ? await pb().files.getToken({ requestKey: rk() }) : "";
      if (!active) return;
      setToken(key);
      setRows(list);
    }
    read().catch(() => { if (active && owner) fail("图集暂不可用，请确认藏品已同步后重试"); });
    return () => { active = false; };
  }, [ownerId, id, owner, refresh]);

  useEffect(() => {
    if (!owner || !record) return;
    let active = true;
    let version = 0;
    const update = () => {
      const tick = ++version;
      void albumStatuses(ownerId, record).then(list => {
        if (active && tick === version) setQueued(list);
      }).catch(() => {});
    };
    const onChange = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (detail.owner !== ownerId || detail.model !== record) return;
      update();
      if (detail.saved) reload(n => n + 1);
    };
    window.addEventListener(albumEvent, onChange);
    update();
    void flushAlbums().catch(() => {});
    return () => { active = false; window.removeEventListener(albumEvent, onChange); };
  }, [owner, ownerId, record]);

  const visible = useMemo(() => rows.filter(b => owner || (b.published && b.photo.length > 0)), [rows, owner]);
  const active = useMemo(() => visible.flatMap(b => b.photo.map((name,i) => {
    const entry = b.lead?.split(",").find(pair => pair.startsWith(i + ":"));
    return { ref: b.id + ":" + i, name, b, rank: b.lead === "all" ? i : entry ? Number(entry.split(":")[1]) : -1 };
  })).filter(f => f.rank >= 0).sort((a,b) => a.rank - b.rank).slice(0,limit), [visible]);
  const current = active.map(f => f.ref);
  useEffect(() => {
    replace?.(active.map(({b,name,ref}) => {
      const full = photoUrl(b,name,token);
      return {filename: ref, url: photoUrl(b,name,token,true), urlLg: full, urlFull: full};
    }));
  }, [replace,active,token]);

  function reset() {
    appendTo(null); select([]); publish(false); setTitle(""); create(false); fail("");
  }
  async function save() {
    if (!owner || !record || busy || (!adding && !title.trim()) || !selection.length || selection.length > capacity) return;
    fail("");
    report("保存到本机…");
    try {
      await enqueueAlbum({
        owner: ownerId, model: record, files: selection, title: adding ? label(adding) : title.trim(),
        published: adding?.published ?? published, append: adding?.id, base: adding?.photo,
      });
      reset();
      expand("");
      toast.show(navigator.onLine ? "已保存到本机，正在后台同步" : "已保存到本机，联网后自动同步", "success");
    } catch (error) {
      fail(error instanceof Error ? error.message : "本机保存失败，请重试");
    } finally { report(""); }
  }

  async function recover(id: string, discard = false) {
    if (discard && !await confirmAction("放弃本次同步", "仅移除本机待同步的照片，已上传的照片不受影响。")) return;
    try { await flushAlbums(id, discard); }
    catch { fail("暂时无法访问待同步照片，请重试"); }
  }

  async function setLead(picks: string[], whole?: string) {
    if (!owner || !record || busy) return;
    report("正在保存…");
    try {
      await pb().send("/api/lemo/cabinet/album-lead",{method:"POST",body:{model:record,picks,whole},requestKey:rk()});
      setRows(old => old.map(b => ({...b, lead: b.id === whole ? "all" : refs(b).map((ref,i) => {
        const n = picks.indexOf(ref);
        return n === -1 ? "" : i + ":" + n + ",";
      }).join("")})));
      choose(null);
      toast.show(picks.length ? "首图集已更新" : model.photos?.length ? "已切换到原图集" : "已使用入柜封面","success");
    } catch { toast.show("首图集未保存，请稍后重试","error"); }
    finally { report(""); }
  }
  async function changePhotos(b: Album, photoOrder: string[]) {
    if (!owner || busy || editing || draft) return;
    const removing = photoOrder.length < b.photo.length;
    report("正在保存…");
    try {
      const saved = await pb().collection(collection).update<Album>(b.id, {
        basePhotos: b.photo, photoOrder,
      }, { requestKey: rk() });
      setRows(old => old.map(r => r.id === saved.id ? saved : r));
      if (removing) toast.show("照片已删除", "success");
    } catch {
      toast.show("未能保存，已重新读取图集，请再试一次", "error");
      reload(n => n + 1);
    } finally { report(""); }
  }
  async function removePhoto(b: Album, index: number) {
    const message = "删除「" + label(b) + "」的第 " + (index+1) + " 张照片" +
      (b.photo.length === 1 ? "，保留空图集。" : "，其余照片不变。");
    if (await confirmAction("删除照片", message)) {
      await changePhotos(b, b.photo.filter((_,i)=>i!==index));
    }
  }
  async function remove(b: Album) {
    if (!await confirmAction("删除图集", "将删除「" + label(b) + "」的 " + b.photo.length + " 张照片，并从首图集移除。")) return;
    try {
      await pb().collection(collection).delete(b.id);
      setRows(old => old.filter(item => item.id !== b.id));
      expand("");
    } catch { fail("未能删除图集，请稍后重试"); }
  }
  function toggle(ref: string) {
    if (!draft) return;
    if (draft.includes(ref)) choose(draft.filter(r=>r!==ref));
    else if (draft.length < limit) choose([...draft,ref]);
    else toast.show("首图集最多 9 张，请先取消一张","error");
  }
  if ((!owner && !visible.length) || apiConfig.backend === "mock") return null;
  const opened = visible.find(b => b.id === expanded);
  const leadLabel = visible.find(b=>b.lead==="all");

  const originals = model.photos ?? [];
  const showOriginal = originals.length > 0 && visible.length > 0;
  const originalOpen = expanded === "original";
  const pending = prepared.map((entry,i)=><button key={entry?.url ?? i} disabled={busy} aria-label={"移除照片 "+(i+1)}
    onClick={()=>{select(old=>old.filter((_,n)=>n!==i));fail("");}}>
    {entry?.url ? <img src={entry.url} decoding="async" alt=""/> : i+1}<span><IconClose size={14}/></span>
  </button>);
  return <section className={s.album} aria-label="藏品图集">
    <header>
      <h3>图集 <small>{(visible.length + Number(showOriginal)) || ""}</small></h3>
      {owner && !editing && !draft && <button className={s.add} disabled={busy || !record} onClick={()=>{expand("");create(true);fail("");}}>
        <IconPlus size={16}/>新建图集
      </button>}
    </header>
    {owner && queued.map(job => <div key={job.id} className={s.line}>
      <small role="status">{job.title} · {job.count} 张 · {job.error || (navigator.onLine ? "后台同步中" : "等待联网")}</small>
      {job.error && <>
        <button onClick={()=>void recover(job.id)}>重试</button>
        <button onClick={()=>void recover(job.id,true)}>放弃</button>
      </>}
    </div>)}
    {owner && <input ref={picker} type="file" hidden accept={uploadConfig.mimeTypes.join(",")} multiple onChange={e=>{
        const files = Array.from(e.target.files || []);
        e.target.value = "";
        if (files.length + selection.length > capacity) {
          fail("每个图集最多 9 张，这次还可选 " + (capacity-selection.length) + " 张");
          return;
        }
        select(old=>[...old,...files]);fail("");
      }} />}
    {owner && creating && <div className={s.form}>
      <input className={s.title} aria-label="图集名称" value={title} maxLength={40} placeholder="图集名称" disabled={busy} onChange={e=>setTitle(e.target.value)} />
      <div className={s.grid}>{pending}
        {selection.length<limit && <button className={s.tile} disabled={busy} onClick={()=>picker.current?.click()}>
          <IconPlus size={23}/>添加照片 {selection.length}/9
        </button>}
      </div>
      <div className={s.buttons} role="group" aria-label="图集可见性">
        <button disabled={busy} aria-pressed={!published} onClick={()=>publish(false)}>仅自己</button>
        <button disabled={busy || !model.isPublic} aria-pressed={published} onClick={()=>publish(true)}>公开</button>
      </div>
      <small>{published ? "图片可送阿里云 AI 审核，通过后访客可见" : "选进首图集后，私密照片仍仅自己可见"}</small>
      <div className={s.buttons}>
        <button disabled={busy} onClick={reset}>取消</button>
        <button className={s.primary} disabled={busy || !title.trim() || !selection.length} onClick={save}>{progress || "创建图集"}</button>
      </div>
    </div>}
    {error && !adding && <small role="status">{error} {!creating && <button onClick={()=>{fail("");reload(n=>n+1);}}>刷新</button>}</small>}
    {!visible.length && !queued.length && !error && !creating && <small>按主题收纳照片，每个图集最多 9 张</small>}
    {owner && !editing && !!visible.length && (draft ?
      <div className={s.toolbar}>
        <div className={s.line}><strong>首图集 · {draft.length}/9</strong>
          <button disabled={busy} onClick={()=>choose([])}>清空</button>
          <button disabled={busy} onClick={()=>choose(null)}>取消</button>
          <button className={s.add} disabled={busy || !draft.length} onClick={()=>setLead(draft)}>保存</button>
        </div>
        <small>按点选顺序展示，私密照片仅自己可见</small>
      </div> :
      <div className={s.line}>
        <small>首图集 · {leadLabel ? label(leadLabel) : current.length ? "自选 "+current.length+" 张" : originals.length ? "原图集" : "入柜封面"}</small>
        {!originals.length && !!current.length && <button disabled={busy} onClick={()=>setLead([])}>使用入柜封面</button>}
        <button className={s.add} disabled={busy} onClick={()=>choose(current)}>跨图集选图</button>
      </div>)}
    {showOriginal && !draft && <div className={s.batch}>
      <button className={s.row} aria-expanded={originalOpen} disabled={editing}
        onClick={()=>expand(originalOpen ? "" : "original")}>
        <ReviewImage src={originals[0].url} loading="lazy" decoding="async" alt=""/>
        <span><strong>原图集</strong>
          <small>{originals.length} 张 · {formatDate(model.addedAt).replaceAll("-", ".")}</small>
        </span>
        {!current.length && <b>主图集</b>}
        <IconChevronRight size={16}/>
      </button>
      {originalOpen && <>
        <div className={s.grid}>
          {originals.map((p,i)=><button key={p.filename} aria-label={"查看原图集第"+(i+1)+"张"} onClick={()=>show(i)}>
            <ReviewImage src={p.url} alt="" loading="lazy" decoding="async"/>
          </button>)}
        </div>
        {owner && <div className={s.line}>
          {onEdit && <button disabled={busy} onClick={()=>onEdit(model)}>编辑入柜照片</button>}
          {!!current.length && <button className={s.add} disabled={busy} onClick={()=>setLead([])}>设为主图集</button>}
        </div>}
        {slide !== null && <Lightbox open onClose={()=>show(null)} images={originals.map(p=>p.urlFull)}
          index={slide} onIndexChange={show} alt="原图集"/>}
      </>}
    </div>}
    {visible.slice(0,visibleCount).map(b => {
      const syncing = queued.some(job => job.append === b.id);
      const isOpen = expanded === b.id;
      const main = leadLabel?.id === b.id;
      return <div className={s.batch} key={b.id}>
        <button className={s.row} aria-expanded={!!draft || isOpen} disabled={!!draft || editing}
          onClick={()=>expand(isOpen ? "" : b.id)}>
          {b.photo.length ? <img src={photoUrl(b,b.photo[0],token,true)} alt="" loading="lazy"/> : <i className={s.emptyAlbum}><IconPlus size={18}/></i>}
          <span><strong>{label(b)}</strong>
          <small>{b.photo.length} 张{owner && (b.published && model.isPublic ? " · 公开" : " · 仅自己")} · {formatDate(b.created).replaceAll("-", ".")}</small></span>
          {main && <b>主图集</b>}
          {!draft && <IconChevronRight size={16}/>}
        </button>
        {(draft || isOpen) && <>
          {owner && !draft && !editing && !syncing && b.photo.length > 1 && <small>长按拖动调整顺序</small>}
          <div className={s.grid} data-album-grid>
            <AlbumTiles names={b.photo} title={label(b)} thumbnail={name=>photoUrl(b,name,token,true)}
              editable={owner && !draft && !editing && !syncing} busy={busy}
              ranks={draft ? refs(b).map(ref=>draft.indexOf(ref)) : undefined}
              remove={i=>void removePhoto(b,i)} reorder={names=>changePhotos(b,names)}
              open={async i=>{
                if (draft) return toggle(b.id+":"+i);
                if (!b.published || !model.isPublic) {
                  try {setToken(await pb().files.getToken({requestKey:rk()}));}
                  catch {fail("暂时无法查看私密照片");return;}
                }
                show(i);
              }} />
            {owner && !draft && adding?.id === b.id && pending}
            {owner && !draft && !creating && !syncing && (!b.published || model.isPublic) && b.photo.length + selection.length < limit &&
              <button className={s.tile} disabled={busy} onClick={()=>{
                appendTo(b); fail(""); picker.current?.click();
              }}>
                <IconPlus size={23}/>添加照片
                <small>还可加 {limit-b.photo.length-selection.length} 张</small>
              </button>}
          </div>
          {owner && adding?.id === b.id && <>
            <small role="status">{error || (b.published ? "新照片将随图集公开" : "新增照片仅自己可见")}</small>
            <div className={s.buttons}>
              <button disabled={busy} onClick={reset}>取消</button>
              <button className={s.primary} disabled={busy || !selection.length} onClick={save}>{progress || (selection.length ? "保存 "+selection.length+" 张" : "保存")}</button>
            </div>
          </>}
          {owner && !editing && !draft && <div className={s.line}>
            <button onClick={()=>remove(b)} disabled={busy || syncing}>删除图集</button>
            {!main && b.photo.length > 0 && <button className={s.add} disabled={busy} onClick={()=>setLead(refs(b),b.id)}>设为主图集</button>}
          </div>}
        </>}
      </div>;
    })}
    {visibleCount < visible.length && <button onClick={()=>reveal(n=>n+6)}>查看更多图集</button>}
    {slide !== null && opened && <Lightbox open onClose={()=>show(null)} images={opened.photo.map(name=>photoUrl(opened,name,token))}
      index={slide} onIndexChange={show} alt={label(opened)} />}
  </section>;
}
