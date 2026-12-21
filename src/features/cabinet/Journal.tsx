"use client";
import { useCloudJournal } from "./useCloudJournal";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { CabinetDataApi } from "./useCabinetData";
import type { CabinetStatus, User, OwnedModel } from "@/lib/types";
import { collectionLine } from "@/features/mascot/collectionLines";
import { useMascotStore } from "@/features/mascot/mascotStore";
import { apiConfig, cabinetStatusMeta, featureFlags } from "@/lib/config";
import { saveOwnedModel } from "@/lib/api";
import { compressImageFile } from "@/lib/image";
import { uid } from "@/lib/utils";
import { confirmAction } from "@/components/ui/ActionDialog";
import {
  IconArchive,
  IconChevronRight,
  IconEdit,
  IconPlus,
  IconSpark,
  IconGallery,
  IconCheck,
} from "@/components/ui/Icons";
import Sheet from "@/components/ui/Sheet";
import ChoiceMenu from "@/components/ui/ChoiceMenu";
import { useToast } from "@/components/ui/Toast";
import s from "./journal.module.css";
import { Compose, Curate } from "./ExhibitTools";
import { SameKit } from "./SameKit";
import { JoinAlbum } from "./Themes";

type Entry = { id: string; type: string; date: string; text: string; image?: string; public: boolean };
type Box = {
  status: CabinetStatus;
  price?: number;
  date: string;
  channel: string;
  memo: string;
  kind: string;
  stage: string;
  photo?: string;
  logs: Entry[];
};
type Story = { text: string; images: string[]; public: boolean };
export type Plan = { rank: string; budget: string; pre: boolean };
export type Frame = { x: number; y: number; zoom: number };
export type Art = { banner?: string; mobile: Frame; wide: Frame };
export type Album = { id: string; title: string; intro: string; ids: string[]; published: boolean };
export type Journal = {
  tributes?: Record<string, { label: string; caption: string }>;
  whole?: string[];
  ownedKits?: string[];
  tags: Record<string, string[]>;
  name?: string;
  intro?: string;
  art: Record<string, Art>;
  albums: Album[];
  boxes: Record<string, Box[]>;
  favorites: string[];
  stories: Record<string, Story>;
  goals: Record<string, string[]>;
  plans: Record<string, Plan>;
  following: string[];
  virtual: string[];
};
const blank = (): Journal => ({
  boxes: {},
  favorites: [],
  tags: {},
  art: {},
  albums: [],
  stories: {},
  plans: {},
  goals: {},
  following: ["万代 / RG 高达", "摩动核 / 星甲魂将传"],
  virtual: [],
});

// 只复用数据库连接，数据仍按后端与账号分键。保存时直接开启事务，避免快速刷新打断异步开库。
let journalDB: IDBDatabase | undefined;
function store<T = Journal>(id: string, value?: T) {
  return new Promise<T | undefined>((resolve, reject) => {
    function run(db: IDBDatabase) {
      try {
        const write = value !== undefined;
        const tx = db.transaction("entries", write ? "readwrite" : "readonly");
        const table = tx.objectStore("entries");
        const op = write ? table.put(value, id) : table.get(id);
        tx.oncomplete = () => resolve(write ? value : op.result);
        tx.onabort = () => reject(tx.error);
        if (write) tx.commit?.();
      } catch (error) {
        reject(error);
      }
    }
    if (journalDB) return run(journalDB);
    const req = indexedDB.open("lemo.cabinet.journal", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("entries");
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      if (journalDB) {
        db.close();
        return run(journalDB);
      }
      journalDB = db;
      const close = () => {
        if (journalDB === db) journalDB = undefined;
        window.removeEventListener("pagehide", close);
        db.close();
      };
      db.onversionchange = close;
      db.onclose = close;
      window.addEventListener("pagehide", close);
      run(db);
    };
  });
}
export function useJournal(id: string, own: boolean, preview = false, publicJournal?: Partial<Journal>) {
  const mock = apiConfig.backend === "mock";
  const cloud = useCloudJournal(!mock && own ? id : "", store, blank);
  const [snap, set] = useState<{ key: string; state: Journal }>();
  const ref = useRef(blank());
  const { show } = useToast();
  const key = (own ? "owner:" : "viewer:") + id;
  useEffect(() => {
    let active = true;
    const accept = (state: Journal) => {
      if (active) {
        ref.current = state;
        set({ key, state });
      }
    };
    if (apiConfig.backend !== "mock") return;
    else
      store(id)
        .then((value) => {
          const state = { ...blank(), ...value };
          if (
            !value &&
            id === "u1" &&
            apiConfig.backend === "mock" &&
            process.env.NEXT_PUBLIC_CABINET_PREVIEW === "1"
          ) {
            state.favorites = ["om5", "om6", "om3"];
            state.tributes = {
              om5: { label: "入坑之作", caption: "第一台亲手喷涂的机甲，肩甲返工了七次。" },
              om6: { label: "巅峰之作", caption: "从小时候的橱窗，到今天的书桌。" },
              om3: { label: "非卖之作", caption: "蓝色是朋友替我调的，配方只有这一份。" },
            };
            state.stories = {
              om5: { text: "试了七次配色，终于调出了黄昏时的暗红色。", images: [], public: true },
              om6: { text: "小时候隔着橱窗看它，二十年后，把它停在了书桌上。", images: [], public: true },
              om3: { text: "留了一盒做素组，另一盒留给第一次改造。", images: [], public: true },
            };
          }
          if (!own) {
            const view = blank();
            view.favorites = state.favorites;
            view.tributes = Object.fromEntries(
              Object.entries(state.tributes ?? {}).filter(([id]) => state.favorites.includes(id)),
            );
            view.tags = state.tags;
            view.name = state.name;
            view.intro = state.intro;
            view.art = state.art;
            view.albums = state.albums.filter((a) => a.published);
            view.following = state.following;

            view.virtual = state.virtual;
            for (const [k, v] of Object.entries(state.stories)) if (v.public) view.stories[k] = v;
            for (const [k, v] of Object.entries(state.boxes))
              view.boxes[k] = v.map((b) => ({ ...emptyBox(), logs: b.logs.filter((l) => l.public) }));
            accept(view);
          } else accept(state);
        })
        .catch(() => {
          accept(blank());
          show("附加档案暂时无法读取", "error");
        });
    return () => {
      active = false;
    };
  }, [id, own, key, show, preview]);
  const ready = snap?.key === key;
  function save(patch: Partial<Journal>) {
    if (!own || !ready) return;
    const next = { ...ref.current, ...patch };
    ref.current = next;
    set({ key, state: next });
    void store(id, next).catch(() => show("浏览器未保存附加档案，请检查剩余空间", "error"));
  }
  if (!mock && own) return cloud;
  if (!mock)
    return {
      ...cloud,
      state: { ...blank(), following: [], ...publicJournal },
      ready: true,
      status: "synced" as const,
    };
  return { ...cloud, state: ready ? snap.state : blank(), save, ready, status: "local" as const };
}
export type Ctx = ReturnType<typeof useJournal> & {
  references?: (OwnedModel | import("@/lib/types").VirtualCollectible)[];
  updateStage: (ids: string[]) => Promise<void>;
  stage: string[];
  owner: User;
  data: CabinetDataApi;
  own: boolean;
};
export const JournalContext = createContext<Ctx | null>(null);
const today = () => {
  const d = new Date();
  return new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const pad = (i: number) => String(i + 1).padStart(2, "0");
const stage = (b: Box) => b.stage || cabinetStatusMeta[b.status].label;
const emptyBox = (): Box => ({
  status: "stash",
  kind: "待确认",
  stage: "",
  date: "",
  channel: "",
  memo: "",
  logs: [],
});
function copies(c: Ctx, m: OwnedModel) {
  const prior = c.state.boxes[m.id] || [];
  return Array.from(
    { length: Math.max(m.boxes || 1, prior.length) },
    (_, i) =>
      prior[i] || {
        ...emptyBox(),
        kind:
          (apiConfig.backend === "mock" && ["om1", "om3", "om5"].includes(m.id)) ||
          /拼装|高达|GUNDAM/i.test(m.modelName)
            ? "拼装"
            : "待确认",
        status: m.status,
        price: i ? undefined : m.price,
      },
  );
}
function uploadImage(file: File): Promise<string> {
  return compressImageFile(file).then(
    (f) =>
      new Promise((ok, no) => {
        const r = new FileReader();
        r.onload = () => ok(String(r.result));
        r.onerror = no;
        r.readAsDataURL(f);
      }),
  );
}
export function Photo({ value, onChange }: { value?: string; onChange: (v: string) => void }) {
  const { show } = useToast();
  return (
    <div className={s.row}>
      {value && <img className={s.thumb} src={value} alt="配图" />}
      <label className={s.action}>
        <IconGallery size={17} />
        {value ? "换图" : "添加配图"}
        <input
          hidden
          type="file"
          accept="image/jpeg,image/webp,image/png"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            try {
              if (!["image/jpeg", "image/webp", "image/png"].includes(f.type) || f.size > 20000000)
                throw Error();
              onChange(await uploadImage(f));
            } catch {
              show("请选择 20 MB 内的 JPG、PNG 或 WebP 图片", "error");
            }
          }}
        />
      </label>
      {value && <button onClick={() => onChange("")}>移除</button>}
    </div>
  );
}
export function TextField({
  label,
  value,
  set,
  numeric = false,
  placeholder = "",
}: {
  label: string;
  value: string;
  set: (v: string) => void;
  numeric?: boolean;
  placeholder?: string;
}) {
  return (
    <label className={s.field}>
      {label}
      <input
        className="lm-input"
        placeholder={placeholder}
        inputMode={numeric ? "decimal" : "text"}
        value={value}
        onChange={(e) => {
          if (!numeric || /^\d{0,7}(\.\d{0,2})?$/.test(e.target.value)) set(e.target.value);
        }}
      />
    </label>
  );
}
function Day({ value, set, label }: { value: string; set: (v: string) => void; label: string }) {
  return <TextField label={label} value={value} set={set} placeholder="年-月-日，如 2026-10-01" />;
}
const validDay = (v: string) =>
  /^\d{4}-\d\d-\d\d$/.test(v) &&
  v <= today() &&
  Number.isFinite(Date.parse(v)) &&
  new Date(v).toISOString().slice(0, 10) === v;
export function Treasures({ models }: { models: OwnedModel[] }) {
  const c = useContext(JournalContext)!;
  const [curating, curate] = useState(false);
  const [selected, pick] = useState<string>();
  const items = c.state.favorites
    .map((id) => models.find((m) => m.id === id))
    .filter((m): m is OwnedModel => !!m);
  const pos = items.findIndex((m) => m.id === selected),
    m = items[pos],
    story = m && c.state.stories[m.id];
  if (!items.length && (!c.own || !models.length)) return null;
  return (
    <section className={s.treasures}>
      <div className={s.row}>
        <h3>镇柜之宝</h3>
        <div className={s.row}>
          {c.own && (
            <button disabled={!c.ready} onClick={() => curate(true)}>
              <IconEdit size={15} />
              选取 {items.length} / 3
            </button>
          )}
          {!!items.length && (
            <button onClick={() => pick(items[0].id)}>
              从第一件看起
              <IconChevronRight size={15} />
            </button>
          )}
        </div>
      </div>
      {curating && <Curate c={c} close={() => curate(false)} />}
      <div className={s.trio}>
        {items.map((it, i) => (
          <button key={it.id} onClick={() => pick(it.id)}>
            <div>
              {(c.state.stories[it.id]?.images[0] || it.cover.url) && (
                <img src={c.state.stories[it.id]?.images[0] || it.cover.url} alt="" />
              )}
              <small>{pad(i)}</small>
            </div>
            {c.state.tributes?.[it.id]?.label && (
              <span className={s.legend}>{c.state.tributes[it.id].label}</span>
            )}
            <b>{it.modelName}</b>
          </button>
        ))}
      </div>
      {m && !c.data.detailModel && (
        <Sheet open title={"镇柜之宝　" + pad(pos) + " / " + items.length} onClose={() => pick(undefined)}>
          <div className={s.body}>
            {(story?.images[0] || m.cover.url) && (
              <img className={s.art} src={story?.images[0] || m.cover.url} alt="" />
            )}
            <h2>{m.modelName}</h2>
            {c.state.tributes?.[m.id]?.label && <strong>{c.state.tributes[m.id].label}</strong>}
            {c.state.tributes?.[m.id]?.caption && <p>{c.state.tributes[m.id].caption}</p>}
            <p>{story?.text}</p>
            {story?.images.slice(1).map((v, i) => <img key={i} src={v} className={s.art} alt="故事配图" />)}
            <small>{c.owner.name}</small>
            <div className={s.row}>
              {pos > 0 && <button onClick={() => pick(items[pos - 1].id)}>上一件</button>}
              <button
                onClick={() => {
                  c.data.setDetailModel(m);
                }}
              >
                藏品详情
              </button>
              {items.length > 1 && <button onClick={() => pick(items[(pos + 1) % items.length].id)}>
                下一件
                <IconChevronRight size={16} />
              </button>}
            </div>
          </div>
        </Sheet>
      )}
    </section>
  );
}
function StoryEditor({ model: m, c, close }: { model: OwnedModel; c: Ctx; close: () => void }) {
  const [story, edit] = useState<Story>(c.state.stories[m.id] || { text: "", images: [], public: false });
  const [favorite, toggle] = useState(c.state.favorites.includes(m.id));
  const { show } = useToast();
  function submit() {
    const favorites = c.state.favorites.filter(
      (id) => c.data.models.some((m) => m.id === id) && (favorite || id !== m.id),
    );
    if (favorite && !favorites.includes(m.id)) favorites.push(m.id);
    if (favorites.length > 3) return show("已选三件，请先取消一件", "info");
    c.save({ favorites, stories: { ...c.state.stories, [m.id]: story } });
    close();
  }
  return (
    <Sheet
      open
      title="收藏故事"
      onClose={close}
      headerExtra={
        <button className={s.action} onClick={submit}>
          保存
        </button>
      }
    >
      <div className={s.body}>
        <h3>{m.modelName}</h3>
        <textarea
          rows={5}
          maxLength={500}
          className="lm-textarea"
          placeholder="为什么想把它留在展柜里？"
          value={story.text}
          onChange={(e) => edit({ ...story, text: e.target.value })}
        />
        {[...story.images, ...(story.images.length < 3 ? [""] : [])].map((v, i) => (
          <Photo
            key={i}
            value={v}
            onChange={(src) =>
              edit((old) => {
                const arr = [...old.images];
                arr[i] = src;
                return { ...old, images: arr.filter(Boolean) };
              })
            }
          />
        ))}
        <button aria-pressed={favorite} onClick={() => toggle(!favorite)}>
          {favorite ? "✓ " : ""}设为镇柜之宝
        </button>
        <button aria-pressed={story.public} onClick={() => edit({ ...story, public: !story.public })}>
          {story.public ? "✓ " : ""}向访客公开故事与配图
        </button>
        <small>最多三件。故事与配图默认私密。</small>
      </div>
    </Sheet>
  );
}
export function ArchiveEntry({ model: m }: { model: OwnedModel }) {
  const c = useContext(JournalContext);
  const [view, open] = useState("");
  const enabled = useMascotStore((state) => state.enabled);
  const [comment, setComment] = useState(false);
  if (!c?.ready) return null;
  const story = c.state.stories[m.id],
    shared = c.state.boxes[m.id]?.flatMap((b) => b.logs.filter((l) => l.public)) || [];
  return (
    <div className={s.body}>
      {!!c.state.tags[m.id]?.length && <small>{c.state.tags[m.id].map((t) => "#" + t).join("　")}</small>}
      {story?.text && <p>{story.text}</p>}
      {story?.images.map((src, i) => <img key={i} alt="故事配图" className={s.art} src={src} />)}
      {!c.own && m.kitId && <SameKit id={m.kitId} />}
      {!c.own &&
        shared.map((e) => (
          <div key={e.id}>
            <b>
              {e.date} · {e.type}
            </b>
            <p>{e.text}</p>
            {e.image && <img className={s.art} src={e.image} alt="制作记录" />}
          </div>
        ))}
      {c.own && (
        <>
          {featureFlags.mascot && enabled && m.ownerId === c.owner.id && (
            <button type="button" aria-label="小乐点评" aria-pressed={comment} className={s.action}
              onClick={() => setComment(!comment)}>
              <img width={32} height={32} src="/mascot/avatar.webp" alt="" />
              <span aria-live="polite">{comment ? collectionLine(m.status, m.boxes) : "听听小乐怎么说"}</span>
            </button>
          )}
          <button className={s.line} onClick={() => open("boxes")}>
            <IconArchive size={18} />
            藏品档案与制作日志<small>{m.boxes} 盒</small>
            <IconChevronRight size={16} />
          </button>
          <button className={s.line} onClick={() => open("story")}>
            <IconEdit size={18} />
            {c.state.favorites.includes(m.id) ? "镇柜之宝 · 编辑故事" : "收藏故事与镇柜之宝"}
            <IconChevronRight size={16} />
          </button>
          {m.cover.url && (
            <button className={s.line} onClick={() => open("compose")}>
              <IconGallery size={18} />
              展台照片与构图
              <IconChevronRight size={16} />
            </button>
          )}
          <button className={s.line} onClick={() => open("join")}>
            <IconPlus size={18} />
            加入收藏集
            <IconChevronRight size={16} />
          </button>
          {view === "join" && <JoinAlbum c={c} m={m} close={() => open("")} />}
          {view === "compose" && (
            <Compose
              c={c}
              m={m}
              close={() => open("")}
              photo={(src, change) => <Photo value={src} onChange={change} />}
            />
          )}
          {view === "story" && <StoryEditor c={c} model={m} close={() => open("")} />}
          {view === "boxes" && <Archive c={c} model={m} close={() => open("")} />}
        </>
      )}
    </div>
  );
}
function Compare({ logs, name }: { logs: Entry[]; name: string }) {
  const images = logs.filter((l) => l.image).reverse(),
    [a, setA] = useState("0"),
    [b, setB] = useState(String(images.length - 1));
  const { show } = useToast();
  const opts = images.map((l, i) => ({ value: String(i), label: l.date + " " + l.type }));
  async function generate() {
    if (+a >= +b) return show("请选择两张按时间先后排列的照片", "info");
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 1080;
      canvas.height = 1510;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#15161a";
      ctx.fillRect(0, 0, 1080, 1510);
      ctx.fillStyle = "#ff5067";
      ctx.font = "bold 30px sans-serif";
      ctx.fillText("LEMO    /    制作记录", 54, 66);
      ctx.fillStyle = "#fff";
      ctx.font = "bold 46px sans-serif";
      ctx.fillText(name, 54, 142, 970);
      for (const [i, log] of [images[+a], images[+b]].entries()) {
        const image = new Image();
        image.src = log.image!;
        await image.decode();
        const k = Math.min(970 / image.width, 530 / image.height);
        ctx.drawImage(
          image,
          540 - (image.width * k) / 2,
          455 + i * 645 - (image.height * k) / 2,
          image.width * k,
          image.height * k,
        );
        ctx.font = "32px sans-serif";
        ctx.fillText((i ? "成品" : "开盒") + "   /   " + log.date, 54, 775 + i * 645);
      }
      const link = document.createElement("a");
      link.download = name + "-制作对比.png";
      link.href = canvas.toDataURL();
      link.click();
    } catch {
      show("海报生成失败，请更换图片后重试", "error");
    }
  }
  return (
    <details>
      <summary>开盒与成品对比海报</summary>
      {images.length < 2 ? (
        <p>给两条制作日志配图后即可导出。</p>
      ) : (
        <div className={s.body}>
          <ChoiceMenu label="开盒" value={a} options={opts} onChange={setA} />
          <ChoiceMenu label="成品" value={b} options={opts} onChange={setB} />
          <button onClick={generate}>保存两张配图的对比海报</button>
        </div>
      )}
    </details>
  );
}
function Archive({
  c,
  model: m,
  close,
  initial,
}: {
  c: Ctx;
  model: OwnedModel;
  close: () => void;
  initial?: number;
}) {
  const rows = copies(c, m),
    [idx, select] = useState(initial ?? -1),
    [draft, edit] = useState<Box>(),
    [log, write] = useState<Entry | undefined>(initial === undefined ? undefined : newLog("开工")),
    [busy, wait] = useState(false);
  const { show } = useToast();
  const box = rows[idx],
    start = box?.logs.find((l) => l.type === "开工"),
    end = box?.logs.find((l) => l.type === "完工");
  function newLog(type: string): Entry {
    return { id: uid("log"), date: today(), type, text: "", public: false };
  }
  function back() {
    if (log) {
      write(undefined);
      return;
    }
    if (draft) {
      edit(undefined);
      if (!box) select(-1);
      return;
    }
    if (box && initial === undefined) {
      select(-1);
      return;
    }
    close();
  }
  async function persist(next: Box[], remove = false) {
    if (busy) return;
    wait(true);
    try {
      const priced = next.filter((b) => b.price != null);
      const price = priced.length
        ? priced.reduce((v, b) => v + Math.round(b.price! * 100), 0) / 100
        : undefined;
      const status = next.some((b) => b.status === "stash") ? "stash" : next[0].status;
      const updated = { ...m, boxes: next.length, price, status };
      if (price !== m.price || status !== m.status || m.boxes !== next.length)
        c.data.onKitUpdated(await saveOwnedModel(updated, null, null));
      c.save({ boxes: { ...c.state.boxes, [m.id]: next } });
      edit(undefined);
      write(undefined);
      if (remove) select(-1);
      show("档案已保存");
    } catch (e) {
      show(e instanceof Error ? e.message : "保存失败，请重试", "error");
    } finally {
      wait(false);
    }
  }
  function put(b: Box) {
    const next = rows.slice();
    next[idx] = b;
    void persist(next);
  }
  function replaceLogs(logs: Entry[]) {
    const done = logs.some((l) => l.type === "完工");
    const order = ["开工", "进度", "完工"];
    logs.sort((a, b) => b.date.localeCompare(a.date) || order.indexOf(b.type) - order.indexOf(a.type));
    put({
      ...box,
      logs,
      status: done ? "done" : "stash",
      stage: done
        ? log?.type === "完工" && logs.some((l) => l.id === log.id)
          ? logFinish
          : box.stage
        : logs.length
          ? "制作中"
          : "",
    });
  }
  const [logFinish, finish] = useState("素组完成");
  function submit() {
    if (draft) {
      if (draft.date && (!validDay(draft.date) || draft.logs.some((l) => l.date < draft.date)))
        return show("请核对入手日期，不能晚于今天或已有日志", "info");
      return put(draft);
    }
    if (!log) return;
    const rest = box.logs.filter((e) => e.id !== log.id);
    if (
      !validDay(log.date) ||
      log.date < box.date ||
      rest.some(
        (l) =>
          ((l.type === "开工" || log.type === "完工") && l.date > log.date) ||
          ((l.type === "完工" || log.type === "开工") && l.date < log.date),
      )
    )
      return show("请核对入手、开工、进度和完工的日期顺序", "info");
    if (log.type === "进度" && !log.text.trim() && !log.image) return show("请填写进度或添加配图", "info");
    replaceLogs([log, ...rest]);
  }
  const title = log
    ? "记录" + log.type
    : draft
      ? box
        ? "编辑档案"
        : "再入一盒"
      : box
        ? "第 " + pad(idx) + " 盒"
        : "藏品档案";
  const image = draft?.photo || box?.photo || m.cover.url;
  return (
    <Sheet
      open
      title={title}
      onClose={close}
      headerExtra={
        <>
          {idx >= 0 && (
            <button className={s.action} disabled={busy} onClick={back}>
              返回
            </button>
          )}
          {draft || log ? (
            <button className={s.action} disabled={busy} onClick={submit}>
              <IconCheck size={16} />
              保存
            </button>
          ) : !box ? (
            <button
              className={s.action}
              disabled={rows.length >= 99}
              onClick={() => {
                select(rows.length);
                edit({ ...emptyBox(), kind: rows[0].kind });
              }}
            >
              <IconPlus size={16} />
              再入一盒
            </button>
          ) : (
            <button className={s.action} onClick={() => edit(box)}>
              编辑
            </button>
          )}
        </>
      }
    >
      <div className={s.body}>
        <div className={s.head}>
          {image && <img src={image} alt="" />}
          <div>
            <small>
              {m.brand}
              {idx >= 0 ? " · 第 " + pad(idx) + " 盒" : ""}
            </small>
            <h3>{m.modelName}</h3>
          </div>
        </div>
        {draft ? (
          <>
            <Photo value={draft.photo} onChange={(photo) => edit({ ...draft, photo })} />
            <div className={s.pair}>
              {!draft.logs.length && (
                <>
                  <label>
                    模型类型
                    <ChoiceMenu
                      label="模型类型"
                      value={draft.kind}
                      options={["待确认", "拼装", "成品"]}
                      onChange={(kind) => edit({ ...draft, kind })}
                    />
                  </label>
                  <label>
                    收藏状态
                    <ChoiceMenu
                      label="收藏状态"
                      value={draft.status}
                      options={Object.entries(cabinetStatusMeta).map(([value, v]) => ({
                        value,
                        label: v.label,
                      }))}
                      onChange={(status) => edit({ ...draft, status: status as CabinetStatus, stage: "" })}
                    />
                  </label>
                </>
              )}
              <Day label="入手日期" value={draft.date} set={(date) => edit({ ...draft, date })} />
              <TextField
                label="入手价（元）"
                numeric
                value={draft.price?.toString() ?? ""}
                set={(v) => edit({ ...draft, price: v ? Number(v) : undefined })}
              />
            </div>
            {!draft.logs.length && draft.kind === "拼装" && ["stash", "done"].includes(draft.status) && (
              <label>
                制作阶段
                <ChoiceMenu
                  label="制作阶段"
                  options={[
                    "暂未记录",
                    ...(draft.status === "done"
                      ? ["素组完成", "涂装完成", "改造完成"]
                      : ["未拆封", "已开盒"]),
                  ]}
                  value={draft.stage || "暂未记录"}
                  onChange={(v) => edit({ ...draft, stage: v === "暂未记录" ? "" : v })}
                />
              </label>
            )}
            <TextField
              label="购买渠道"
              value={draft.channel}
              set={(channel) => edit({ ...draft, channel })}
            />
            <TextField label="私人备注" value={draft.memo} set={(memo) => edit({ ...draft, memo })} />
            <small>已到手的拼装模型设为堆积中，未开工时可参加抽选。已有日志时状态跟随制作进度。</small>
          </>
        ) : log ? (
          <>
            <Day label="记录日期" value={log.date} set={(date) => write({ ...log, date })} />
            {log.type === "完工" && (
              <ChoiceMenu
                label="完成方式"
                options={["素组完成", "涂装完成", "改造完成"]}
                value={logFinish}
                onChange={finish}
              />
            )}
            <textarea
              className="lm-textarea"
              rows={4}
              placeholder="今天做了哪一步？"
              value={log.text}
              onChange={(e) => write({ ...log, text: e.target.value })}
            />
            <Photo value={log.image} onChange={(image) => write({ ...log, image })} />
            <button aria-pressed={log.public} onClick={() => write({ ...log, public: !log.public })}>
              {log.public ? "✓ " : ""}向访客公开这条日志和配图
            </button>
            {box.logs.includes(log) && (
              <button
                onClick={async () => {
                  if (await confirmAction("删除日志", "同时移除这条记录的配图？"))
                    replaceLogs(box.logs.filter((l) => l.id !== log.id));
                }}
              >
                删除日志
              </button>
            )}
          </>
        ) : !box ? (
          <>
            <div className={s.stats}>
              {[
                [rows.length, "持有盒数"],
                [rows.filter((b) => stage(b) === "制作中").length, "制作中"],
                [rows.filter((b) => b.status === "done").length, "已完成"],
              ].map(([n, label]) => (
                <div key={label}>
                  <b>{n}</b>
                  <small>{label}</small>
                </div>
              ))}
            </div>
            <h3>分盒记录</h3>
            {rows.map((b, i) => (
              <button className={s.line} key={i} onClick={() => select(i)}>
                {(b.photo || m.cover.url) && <img className={s.thumb} src={b.photo || m.cover.url} alt="" />}
                <div>
                  第 {pad(i)} 盒
                  <small>
                    {[
                      b.date,
                      b.price != null ? "¥ " + b.price : "",
                      b.logs.length ? b.logs.length + " 条日志" : "",
                    ]
                      .filter(Boolean)
                      .join(" · ") || "补充资料"}
                  </small>
                </div>
                <span>{stage(b)}</span>
                <IconChevronRight size={16} />
              </button>
            ))}
            <small>分盒资料和盒照仅自己可见。旧记录的入手价只记在第一盒。</small>
          </>
        ) : (
          <>
            <div className={s.facts}>
              {[
                ["收藏状态", stage(box)],
                ["入手日期", box.date],
                ["入手价格", box.price != null ? "¥ " + box.price : ""],
                ["购买渠道", box.channel],
                ["私人备注", box.memo],
              ].map(
                ([k, v]) =>
                  v && (
                    <div key={k}>
                      <small>{k}</small>
                      {v}
                    </div>
                  ),
              )}
            </div>
            <div className={s.row}>
              <h3>制作日志</h3>
              {start && (
                <small>
                  {end ? "历时" : "开工第"} {days(start.date, end?.date || today()) + 1} 天（含首尾）
                </small>
              )}
            </div>
            {box.kind === "拼装" && box.status !== "reserved" ? (
              <div className={s.row}>
                {!start && <button onClick={() => write(newLog("开工"))}>{end ? "补开工日" : "开工"}</button>}
                <button onClick={() => write(newLog("进度"))}>记进度</button>
                {!end && <button onClick={() => write(newLog("完工"))}>完工</button>}
              </div>
            ) : (
              <small>通过编辑确认模型类型为拼装、已到手后即可记录。</small>
            )}
            {end && <Compare logs={box.logs} name={m.modelName} />}
            {box.logs.map((e) => (
              <button
                className={s.timeline}
                key={e.id}
                onClick={() => {
                  if (e.type === "完工") finish(box.stage);
                  write(e);
                }}
              >
                <div className={s.row}>
                  <b>{e.type}</b>
                  <small>
                    {e.date} · {e.public ? "访客可见" : "私密"}
                  </small>
                </div>
                <p>{e.text}</p>
                {e.image && <img src={e.image} className={s.art} alt="日志图片" />}
              </button>
            ))}
            {rows.length > 1 && (
              <button
                onClick={async () => {
                  if (await confirmAction("移除这一盒", "该盒的照片和制作日志也将移除，确定继续？"))
                    void persist(
                      rows.filter((_, i) => i !== idx),
                      true,
                    );
                }}
              >
                移除这一盒
              </button>
            )}
          </>
        )}
      </div>
    </Sheet>
  );
}
export function NextBuild() {
  const c = useContext(JournalContext)!;
  const [open, set] = useState(false),
    [index, pick] = useState(0),
    [skip, exclude] = useState<string[]>([]),
    [old, order] = useState(false),
    [brand, filter] = useState("全部品牌"),
    [grade, rank] = useState("全部等级"),
    [target, go] = useState<{ m: OwnedModel; i: number }>();
  const mascot = useMascotStore((state) => state.enabled && featureFlags.mascot);
  const stashSelected = c.data.filters.statuses.includes("stash");
  if (!c.ready || (!mascot && !stashSelected && !open && !target)) return null;
  const all = c.data.filteredModels
    .filter((m) => m.status === "stash" || c.state.boxes[m.id]?.some((b) => b.status === "stash"))
    .flatMap((m) =>
      copies(c, m).map((b, i) => ({
        m,
        i,
        b,
        key: m.id + "-" + i,
        g: m.modelName.match(/\b(PG|MG|HG|RG|EG|SD)\b/i)?.[0].toUpperCase() || "",
      })),
    )
    .filter(
      ({ b, i, m }) =>
        b.status === "stash" &&
        b.kind === "拼装" &&
        !b.logs.length &&
        !(i === 0 && (m.buildLog?.length || m.progress)),
    );
  if (!open && !target && !stashSelected && !all.length) return null;
  const available = all.filter(
    (x) =>
      !skip.includes(x.key) &&
      (brand === "全部品牌" || x.m.brand === brand) &&
      (grade === "全部等级" || grade === x.g),
  );
  if (old) available.sort((a, b) => (a.b.date || "9999").localeCompare(b.b.date || "9999"));
  const x = available[index % available.length];
  return (
    <div className={s.body}>
      <button
        onClick={() => {
          set(true);
          exclude([]);
          filter("全部品牌");
          rank("全部等级");
          pick(old ? 0 : Math.floor(Math.random() * all.length));
        }}
      >
        {mascot ? <img width={32} height={32} src="/mascot/avatar.webp" alt="" /> : <IconSpark size={17} />}
        {mascot ? "小乐帮我抽 · 今天拼什么" : "今天拼什么"}
      </button>
      {target && (
        <Archive
          c={c}
          model={c.data.models.find((m) => m.id === target.m.id) || target.m}
          initial={target.i}
          close={() => go(undefined)}
        />
      )}
      <Sheet open={open} onClose={() => set(false)} title="今天拼什么">
        <div className={s.body}>
          <div className={s.pair}>
            <ChoiceMenu
              label="品牌"
              value={brand}
              options={["全部品牌", ...new Set(all.map((x) => x.m.brand || "").filter(Boolean))]}
              onChange={(v) => {
                filter(v);
                pick(0);
              }}
            />
            <ChoiceMenu
              label="等级"
              value={grade}
              options={["全部等级", ...new Set(all.map((x) => x.g).filter(Boolean))]}
              onChange={(v) => {
                rank(v);
                pick(0);
              }}
            />
          </div>
          <button
            onClick={() => {
              order(!old);
              pick(0);
            }}
          >
            {old ? "✓ 堆积最久优先" : "随机抽取 · 切换为堆积最久"}
          </button>
          {x ? (
            <>
              {(x.b.photo || x.m.cover.url) && (
                <img className={s.art} src={x.b.photo || x.m.cover.url} alt="" />
              )}
              <small>
                {x.m.brand} · 第 {pad(x.i)} 盒{x.b.date ? " · 堆积 " + days(x.b.date, today()) + " 天" : ""}
              </small>
              <h2>{x.m.modelName}</h2>
              <div className={s.row}>
                <button onClick={() => exclude([...skip, x.key])}>暂时排除</button>
                <button
                  disabled={available.length < 2}
                  onClick={() =>
                    pick(index + 1 + (old ? 0 : Math.floor(Math.random() * (available.length - 1))))
                  }
                >
                  换一盒
                </button>
                <button
                  onClick={() => {
                    set(false);
                    go(x);
                  }}
                >
                  就拼它
                </button>
              </div>
            </>
          ) : (
            <p>没有符合条件的模型。在分盒档案里确认类型为拼装，状态为堆积中。</p>
          )}
          {skip.length > 0 && <button onClick={() => exclude([])}>恢复本轮排除</button>}
          <small>仅抽取未开工的拼装模型。保存开工记录才会改变进度。</small>
        </div>
      </Sheet>
    </div>
  );
}
