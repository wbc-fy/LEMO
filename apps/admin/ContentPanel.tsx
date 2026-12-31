"use client";

/**
 * /admin「内容」页签：预拼装型号 / 改件 / 机体索引的运营编辑面。
 * 三区块常驻挂载（display 切换保编辑态，同 AdminLoader visited 教义）；
 * 挂载即拉全量（后台面板教义）。写权限服务端兜底（kits/build_models=isAdmin，
 * mod_parts=本人||isAdmin），错误 toast 真因（管理端不静默）。
 */
import ChoiceMenu from "@/components/ui/ChoiceMenu";
import { kitInputSchema } from "@/lib/formSchemas";
import MultiPhotoPicker from "@/features/cabinet/MultiPhotoPicker";
import { usePhotoEditState } from "@/features/cabinet/usePhotoEditState";
import { kitPhotoLimit, kitFields } from "@/lib/config";
import SyncPanel from "@/features/kits/SyncPanel";
import { KitFields, LibraryOperations } from "@/features/kits/KitAdmin";
import { useCallback, useEffect, useState } from "react";
import Button from "@/components/ui/Button";
import { IconPlus } from "@/components/ui/Icons";
import { EmptyState, ErrorBox, SkeletonRows } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { listBuildModelsAdmin, listKitsAdmin, listModPartsAdmin, saveKit } from "@/lib/api";
import type { AdminBuildModelRow, AdminModPartRow, KitInput } from "@/lib/api/admin";
import type { Kit, KitGrade } from "@/lib/types";
import { cn } from "@/lib/utils";
import BuildModelAdminEditor from "./BuildModelAdminEditor";
import ModPartAdminEditor from "./ModPartAdminEditor";
import { sharedAccount } from "@/lib/api/core/site-routing";
import { setSiteRetired } from "./api/content";
import { errText } from "./shared";

type Section = "models" | "parts" | "kits";

const SECTIONS: { key: Section; label: string }[] = [
  { key: "models", label: "预拼装型号" },
  { key: "parts", label: "改件" },
  { key: "kits", label: "机体索引" },
];

const PART_STATUS_LABEL: Record<string, string> = {
  published: "已发布",
  hidden: "已下架",
  draft: "草稿",
};

const GRADES: KitGrade[] = ["HG", "MG", "RG", "PG", "MGEX", "other"];

export default function ContentPanel() {
  const [section, setSection] = useState<Section>("models");
  return (
    <div className="lm-col" style={{ gap: 12 }}>
      <p className="lm-meta" style={{ margin: 0 }}>
        运营内容编辑：预拼装型号只改展示层（封面/文字/排版），几何资产仍走导出管线；
        改件可代设计师改标题/简介/效果图/授权档，处置（下架/恢复）走「稿件处置」页签。
      </p>
      <div className="lm-row" style={{ gap: 8, overflowX: "auto" }}>
        {SECTIONS.map((s) => (
          <button
            key={s.key}
            type="button"
            className={cn("lm-chip", section === s.key && "lm-chip--active")}
            aria-pressed={section === s.key}
            onClick={() => setSection(s.key)}
          >
            {s.label}
          </button>
        ))}
      </div>
      <div style={{ display: section === "models" ? undefined : "none" }}>
        <ModelsSection />
      </div>
      <div style={{ display: section === "parts" ? undefined : "none" }}>
        <PartsSection />
      </div>
      <div style={{ display: section === "kits" ? undefined : "none" }}>
        <KitsSection />
      </div>
    </div>
  );
}

/* ---------- 预拼装型号 ---------- */

function ModelsSection() {
  const [list, setList] = useState<AdminBuildModelRow[] | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setList(await listBuildModelsAdmin());
    } catch (err) {
      setError(errText(err));
      setList(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  if (loading && !list) return <SkeletonRows count={3} />;
  if (error) return <ErrorBox title="型号列表加载失败" desc={error} onRetry={() => void load()} />;
  if (!list?.length) return <EmptyState text="没有型号行——检查 build_models 种子迁移是否应用" />;

  return (
    <ul className="lm-col" style={{ gap: 8, listStyle: "none", margin: 0, padding: 0 }}>
      {list.map((m) => (
        <li key={m.id} className="lm-col" style={{ gap: 8 }}>
          <div className="lm-card lm-card--pad lm-row lm-row--between" style={{ gap: 8 }}>
            <span className="lm-col" style={{ gap: 4, minWidth: 0 }}>
              <b className="lm-ellipsis-1">{m.name}</b>
              <span className="lm-meta">
                {m.integrity === "verified" ? "已验证" : "测试版"} · {m.partsCount} 零件 · {m.cover.url ? "真图封面" : "占位封面"}
              </span>
            </span>
            <Button size="sm" variant="secondary" onClick={() => setEditingId(editingId === m.id ? null : m.id)}>
              {editingId === m.id ? "收起" : "编辑"}
            </Button>
          </div>
          {editingId === m.id ? (
            <BuildModelAdminEditor
              row={m}
              onSaved={(next) => setList((l) => l?.map((x) => (x.id === next.id ? next : x)) ?? l)}
              onClose={() => setEditingId(null)}
            />
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/* ---------- 改件 ---------- */

function PartsSection() {
  const [list, setList] = useState<AdminModPartRow[] | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setList(await listModPartsAdmin());
    } catch (err) {
      setError(errText(err));
      setList(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  if (loading && !list) return <SkeletonRows count={3} />;
  if (error) return <ErrorBox title="改件列表加载失败" desc={error} onRetry={() => void load()} />;
  if (!list?.length) return <EmptyState text="还没有改件投稿" />;

  return (
    <ul className="lm-col" style={{ gap: 8, listStyle: "none", margin: 0, padding: 0 }}>
      {list.map((p) => (
        <li key={p.id} className="lm-col" style={{ gap: 8 }}>
          <div className="lm-card lm-card--pad lm-row lm-row--between" style={{ gap: 8 }}>
            <span className="lm-col" style={{ gap: 4, minWidth: 0 }}>
              <b className="lm-ellipsis-1">{p.title}</b>
              <span className="lm-meta">
                {PART_STATUS_LABEL[p.status] ?? p.status} · {p.authorName ?? p.authorId} · {p.effectPhotos.length} 效果图
              </span>
            </span>
            <Button size="sm" variant="secondary" onClick={() => setEditingId(editingId === p.id ? null : p.id)}>
              {editingId === p.id ? "收起" : "编辑"}
            </Button>
          </div>
          {editingId === p.id ? (
            <ModPartAdminEditor
              row={p}
              onSaved={(next) => setList((l) => l?.map((x) => (x.id === next.id ? next : x)) ?? l)}
              onClose={() => setEditingId(null)}
            />
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/* ---------- 机体索引 ---------- */

function KitsSection() {
  const [site,setSite] = useState(sharedAccount);
  return <>
    {sharedAccount && <ChoiceMenu label="管理目录" value={site ? "site" : "tools"}
      options={[{value:"site",label:"本站型号"},{value:"tools",label:"共享型号"}]}
      onChange={value => setSite(value === "site")} />}
    <KitDirectory key={String(site)} site={site} />
  </>;
}

function KitDirectory({site}:{site:boolean}) {
  const toast = useToast();
  const [list, setList] = useState<(Kit & {siteRetired?:boolean})[] | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setList(await listKitsAdmin(site));
    } catch (err) {
      setError(errText(err));
      setList(null);
    } finally {
      setLoading(false);
    }
  }, [site]);

  useEffect(() => { void load(); }, [load]);

  return (
    <div className="lm-col" style={{ gap: 8 }}>
      <Button size="sm" icon={<IconPlus size={14} strokeWidth={2} />} onClick={() => { setCreating(true); setEditingId(null); }} style={{ alignSelf: "flex-start" }}>
        新增机体
      </Button>
      {!site && <details className="lm-publish__detail"><summary>厂商与自动采集</summary><SyncPanel /></details>}
      {!site && list && <LibraryOperations list={list} refresh={load} />}
      {creating ? (
        <KitEditor site={site}
          kit={null}
          onSaved={(k) => {
            setList((l) => [...(l ?? []), k].sort((a, b) => a.name.localeCompare(b.name, "zh")));
            setCreating(false);
            toast.show("已新增机体", "success");
          }}
          onClose={() => setCreating(false)}
        />
      ) : null}
      {loading && !list ? (
        <SkeletonRows count={3} />
      ) : error ? (
        <ErrorBox title="机体列表加载失败" desc={error} onRetry={() => void load()} />
      ) : !list?.length ? (
        <EmptyState text="暂无机体" />
      ) : (
        <ul className="lm-col" style={{ gap: 8, listStyle: "none", margin: 0, padding: 0 }}>
          {list.map((k) => (
            <li key={k.id} className="lm-col" style={{ gap: 8 }}>
              <div className="lm-card lm-card--pad lm-row lm-row--between" style={{ gap: 8 }}>
                <span className="lm-col" style={{ gap: 4, minWidth: 0 }}>
                  <b className="lm-ellipsis-1">{k.name}</b>
                  <span className="lm-meta">{[k.brand, k.grade, k.scale].filter(Boolean).join(" · ") || "未填事实字段"}</span>
                </span>
                {site && <Button size="sm" variant="secondary" disabled={loading} onClick={async () => {
                  setLoading(true);
                  try { await setSiteRetired(k.id,!k.siteRetired); await load(); }
                  catch (err) { toast.show(errText(err),"error"); setLoading(false); }
                }}>{k.siteRetired ? "重新上架" : "下架"}</Button>}
                <Button size="sm" variant="secondary" onClick={() => { setEditingId(editingId === k.id ? null : k.id); setCreating(false); }}>
                  {editingId === k.id ? "收起" : "编辑"}
                </Button>
              </div>
              {editingId === k.id ? (
                <KitEditor site={site}
                  kit={k}
                  onSaved={(next) => {
                    setList((l) => l?.map((x) => (x.id === next.id ? {...next,siteRetired:x.siteRetired} : x)) ?? l);
                    toast.show("已保存机体", "success");
                  }}
                  onClose={() => setEditingId(null)}
                />
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function KitEditor({ kit, site, onSaved, onClose }: { site:boolean; kit: Kit | null; onSaved: (k: Kit) => void; onClose: () => void }) {
  const toast = useToast();
  const gallery = usePhotoEditState({ maxFiles:kitPhotoLimit, onError:msg => toast.show(msg,"info") });
  const initGallery = gallery.init;
  useEffect(() => { initGallery(kit?.photos); }, [kit,initGallery]);
  const [name, setName] = useState(kit?.name ?? "");
  const [brand, setBrand] = useState(kit?.brand ?? "");
  const [grade, setGrade] = useState<KitGrade | "">(kit?.grade ?? "");
  const [scale, setScale] = useState(kit?.scale ?? "");
  const [intro, setIntro] = useState(kit?.intro ?? "");
  const [details, setDetails] = useState<Partial<KitInput>>(() => Object.fromEntries(
    Object.keys(kitFields).map(key => [key, kit?.[key as keyof typeof kitFields] ?? ""])
  ));
  const [saving, setSaving] = useState(false);

  const onSave = async () => {
    setSaving(true);
    try {
      const metadata = details;
      const parsed = kitInputSchema.safeParse({ name, brand, grade: grade || null, scale, intro, ...metadata });
      if (!parsed.success) throw new Error(parsed.error.issues[0].message);
      if (gallery.entries.length && !parsed.data.photoCredit) throw new Error("上传授权图片时请填写图片署名");
      const photoFiles = gallery.touched ? gallery.entries.map(entry => {
        const value = entry.file || entry.filename;
        if (!value) throw new Error("图片读取失败");
        return value;
      }) : undefined;
      const input: KitInput = { ...parsed.data, photoFiles };
      const saved = await saveKit(kit?.id ?? null, input, site);
      onSaved(saved);
    } catch (err) {
      toast.show(`保存失败：${errText(err)}`, "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="lm-card lm-card--pad lm-col" style={{ gap: 12 }}>
      <b>{kit ? `编辑机体：${kit.name}` : "新增机体"}</b>
      <label className="lm-field">
        <span className="lm-field__label">名称（必填，唯一）</span>
        <input className="lm-input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
      </label>
      <div className="lm-row" style={{ gap: 8 }}>
        <label className="lm-field" style={{ flex: 1 }}>
          <span className="lm-field__label">厂商</span>
          <input className="lm-input" value={brand} maxLength={40} onChange={(e) => setBrand(e.target.value)} />
        </label>
        <label className="lm-field" style={{ flex: 1 }}>
          <span className="lm-field__label">等级</span>
          <ChoiceMenu label="等级" value={grade} onChange={v => setGrade(v as KitGrade | "")}
            options={[{value:"",label:"未标"},...GRADES.map(g => g === "other" ? {value:g,label:"其他"} : g)]} />
        </label>
        <label className="lm-field" style={{ flex: 1 }}>
          <span className="lm-field__label">比例</span>
          <input className="lm-input" value={scale} maxLength={20} placeholder="如 1/144" onChange={(e) => setScale(e.target.value)} />
        </label>
      </div>
      <label className="lm-field">
        <span className="lm-field__label">简介（可写入别名、英文名和商品编号供搜索）</span>
        <textarea className="lm-textarea" value={intro} maxLength={300} onChange={(e) => setIntro(e.target.value)} />
      </label>
      <KitFields details={details} change={setDetails} />
      {!site && <><MultiPhotoPicker entries={gallery.entries} coverKey={gallery.effectiveCoverKey()} presets={[]} presetIndex={0}
        maxFiles={kitPhotoLimit} label="产品图库 · 点选图片设为封面" showPresets={false} busy={saving}
        onAddFiles={gallery.addFiles} onRemove={gallery.removeEntry} onPickCover={gallery.moveFirst} onSelectPreset={() => undefined} />
      <p className="lm-meta">只上传已获展示许可、署名和来源一致的图片。仅提供外部图源时，填写来源名称和页面即可。</p></>}
      <div className="lm-row" style={{ gap: 8, justifyContent: "flex-end" }}>
        <Button variant="secondary" onClick={onClose}>取消</Button>
        <Button disabled={gallery.reading} loading={saving} onClick={() => void onSave()}>保存</Button>
      </div>
    </div>
  );
}