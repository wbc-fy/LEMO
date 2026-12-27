"use client";
import ReviewImage from "@/components/ui/ReviewImage";
import { canPublish } from "@/lib/phoneGate";
import { useRef, useState, type CSSProperties } from "react";
import type { OwnedModel } from "@/lib/types";
import {
  IconArrowUp,
  IconArrowDown,
  IconCheck,
  IconPlus,
  IconChevronRight,
  IconImage,
} from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toast";
import Sheet from "@/components/ui/Sheet";
import { confirmAction } from "@/components/ui/ActionDialog";
import { coverSource, exhibition } from "./featured";
import type { Art, Frame } from "./journalTypes";
import type { Ctx } from "./JournalContext";
import s from "./journal.module.css";
import a from "./exhibit.module.css";

export const cabinetName = (c: Ctx) => c.state.name || c.owner.name + "的展柜";
export const intro = (c: Ctx) => c.state.intro ?? c.owner.bio ?? "";

export function Settings({ c, close }: { c: Ctx; close: () => void }) {
  const [name, rename] = useState(cabinetName(c)),
    [about, write] = useState(intro(c));
  const automatic = exhibition(c.data.models, [], [])
    .slice(0, 5)
    .map((m) => m.id);
  const [ids, update] = useState(c.stage.length ? c.stage : automatic);
  const changed = useRef(false);
  const [busy, wait] = useState(false);
  const { show } = useToast();
  const drag = useRef<string>("");
  async function save() {
    if (!name.trim()) return show("请填写展柜名称", "info");
    wait(true);
    try {
      if (changed.current && ids.join() !== c.stage.join()) await c.updateStage(ids);
      c.save({ name: name.trim(), intro: about.trim() });
      close();
      show("展柜已更新");
    } catch {
      show("顺序未保存，请检查网络或刷新后再试", "error");
    } finally {
      wait(false);
    }
  }
  function move(id: string, index: number) {
    if (!id || index < 0 || index >= ids.length || !ids.includes(id)) return;
    const next = ids.filter((v) => v !== id);
    next.splice(index, 0, id);
    changed.current = true;
    update(next);
  }
  return (
    <Sheet
      open
      onClose={close}
      title={c.own ? "展柜设置" : "关于展柜"}
      headerExtra={
        c.own ? (
          <button className={s.action} disabled={!c.ready || busy} onClick={save}>
            <IconCheck size={17} />
            保存
          </button>
        ) : null
      }
    >
      <div className={s.body}>
        {!c.own ? (
          <>
            <h2>{name}</h2>
            <p>{about}</p>
            <small>@{c.owner.handle}</small>
          </>
        ) : (
          <>
            <label>
              展柜名称
              <input value={name} maxLength={18} onChange={(e) => rename(e.target.value)} />
            </label>
            <label>
              展柜介绍
              <textarea
                style={{ resize: "none" }}
                rows={3}
                placeholder="给来逛展柜的朋友留句话"
                value={about}
                maxLength={60}
                onChange={(e) => write(e.target.value)}
              />
            </label>
            <div className={s.row}>
              <h3>展台精选</h3>
              <small>拖动排序 · {ids.length} / 5</small>
            </div>
            {!c.stage.length && (
              <small>
                {ids.length
                  ? "当前为自动轮播。调整顺序并保存后固定这组作品。"
                  : "到藏品详情选择「放上展台」。"}
              </small>
            )}
            <div>
              {ids.map((id, i) => {
                const m = c.data.models.find((x) => x.id === id);
                if (!m) return null;
                return (
                  <div className={a.order} key={id} data-order={i}>
                    <button
                      aria-label={"拖动 " + m.modelName}
                      className={a.drag}
                      onPointerDown={(e) => {
                        drag.current = id;
                        e.currentTarget.setPointerCapture(e.pointerId);
                      }}
                      onPointerMove={(e) => {
                        if (drag.current !== id) return;
                        const row = document
                          .elementFromPoint(e.clientX, e.clientY)
                          ?.closest<HTMLElement>("[data-order]");
                        if (row && Number(row.dataset.order) !== i) move(id, Number(row.dataset.order));
                      }}
                      onLostPointerCapture={() => {
                        drag.current = "";
                      }}
                      onKeyDown={(e) => {
                        if (["ArrowUp", "ArrowDown"].includes(e.key)) {
                          e.preventDefault();
                          move(id, i + (e.key === "ArrowUp" ? -1 : 1));
                        }
                      }}
                    >
                      <svg width="16" height="18" viewBox="0 0 16 18" aria-hidden>
                        {[5, 11].flatMap((x) =>
                          [4, 9, 14].map((y) => (
                            <circle key={x + "-" + y} cx={x} cy={y} r="1.25" fill="currentColor" />
                          )),
                        )}
                      </svg>
                      <img alt="" src={c.state.art[id]?.banner || coverSource(m)} />
                    </button>
                    <strong>{m.modelName}</strong>
                    <button aria-label={"上移 " + m.modelName} disabled={!i} onClick={() => move(id, i - 1)}>
                      <IconArrowUp size={17} />
                    </button>
                    <button
                      aria-label={"下移 " + m.modelName}
                      disabled={i === ids.length - 1}
                      onClick={() => move(id, i + 1)}
                    >
                      <IconArrowDown size={17} />
                    </button>
                  </div>
                );
              })}
            </div>
            <small>名称、介绍和展台构图对访客公开。可在分享中预览并导出。</small>
          </>
        )}
      </div>
    </Sheet>
  );
}

export function Curate({ c, close }: { c: Ctx; close: () => void }) {
  const [ids, pick] = useState(c.state.favorites.filter((id) => c.data.models.some((m) => m.id === id)));
  const [q, search] = useState("");
  const [tributes, setTributes] = useState(c.state.tributes ?? {});
  function move(i: number, j: number) {
    const next = ids.slice();
    [next[i], next[j]] = [next[j], next[i]];
    pick(next);
  }
  const { show } = useToast();
  return (
    <Sheet
      open
      title="选取镇柜之宝"
      onClose={close}
      headerExtra={
        <button
          className={s.action}
          onClick={async () => {
            if (ids.some(id => tributes[id] && JSON.stringify(tributes[id]) !== JSON.stringify(c.state.tributes?.[id])) &&
                !(await canPublish())) return;
            c.save({ favorites: ids, tributes });
            close();
          }}
        >
          保存
        </button>
      }
    >
      <div className={s.body}>
        <h3>人生三柜</h3>
        <small>
          如果只留下三件，你会选哪几件？展位名称和短句选填，保存后随选中的作品公开。不会自动引用私人故事。
        </small>
        {ids.map((id, i) => {
          const m = c.data.models.find((row) => row.id === id);
          const entry = tributes[id] ?? { label: "", caption: "" };
          const suggestion = ["入坑之作", "巅峰之作", "非卖之作"][i];
          const change = (patch: Partial<typeof entry>) =>
            setTributes((prev) => ({ ...prev, [id]: { ...entry, ...patch } }));
          return (
            <section className={s.slot} key={id}>
              <div className={s.row}>
                <strong>
                  0{i + 1}　{m?.modelName}
                </strong>
                {i > 0 && (
                  <button aria-label={"上移" + m?.modelName} onClick={() => move(i, i - 1)}>
                    <IconArrowUp size={17} />
                  </button>
                )}
                {i < ids.length - 1 && (
                  <button aria-label={"下移" + m?.modelName} onClick={() => move(i, i + 1)}>
                    <IconArrowDown size={17} />
                  </button>
                )}
              </div>
              <div className={s.fields}>
                <input
                  className="lm-input"
                  aria-label={"展位名称 " + (i + 1)}
                  maxLength={10}
                  placeholder="展位名称"
                  value={entry.label}
                  onChange={(e) => change({ label: e.target.value })}
                />
                <button onClick={() => change({ label: entry.label === suggestion ? "" : suggestion })}>
                  {entry.label === suggestion ? "清除名称" : "用「" + suggestion + "」"}
                </button>
              </div>
              <input
                className="lm-input"
                aria-label={"展位短句 " + (i + 1)}
                maxLength={40}
                placeholder="为什么留下它？最多 40 字"
                value={entry.caption}
                onChange={(e) => change({ caption: e.target.value })}
              />
            </section>
          );
        })}
        <input type="search" placeholder="搜索藏品" value={q} onChange={(e) => search(e.target.value)} />
        <small>按选取顺序展示，最多三件。取消选择会保留收藏故事。</small>
        {c.data.models
          .filter((m) => m.modelName.includes(q.trim()))
          .map((m) => {
            const i = ids.indexOf(m.id);
            return (
              <button
                key={m.id}
                className={s.line}
                aria-pressed={i >= 0}
                onClick={() => {
                  if (i >= 0) pick(ids.filter((id) => id !== m.id));
                  else if (ids.length < 3) pick([...ids, m.id]);
                  else show("请先取消一件", "info");
                }}
              >
                {m.cover.url && <ReviewImage className={s.thumb} src={m.cover.url} alt="" />}
                {m.modelName}
                <span>{i >= 0 ? "0" + (i + 1) : <IconPlus size={17} />}</span>
              </button>
            );
          })}
      </div>
    </Sheet>
  );
}

const base: Frame = { x: 50, y: 50, zoom: 1 };
function style(f: Frame): CSSProperties {
  const pos = f.x + "% " + f.y + "%";
  return { objectPosition: pos, transformOrigin: pos, transform: "scale(" + f.zoom + ")" };
}
export function stageStyle(art?: Art, small = true) {
  if (!art) return undefined;
  return { ...style(small ? art.mobile : art.wide), width: "100%", left: 0, maskImage: "none" };
}
const clamp = (n: number) => Math.max(0, Math.min(100, n));
export function Compose({
  c,
  m,
  close,
  photo,
}: {
  c: Ctx;
  m: OwnedModel;
  close: () => void;
  photo: (src: string | undefined, change: (v: string) => void) => React.ReactNode;
}) {
  const [art, set] = useState<Art>(c.state.art[m.id] || { mobile: base, wide: base });
  const [screen, choose] = useState<"wide" | "mobile">("mobile");
  const [busy, wait] = useState(false);
  const { show } = useToast();
  const f = art[screen],
    src = art.banner || coverSource(m);
  const drag = useRef<{ x: number; y: number; start: Frame } | undefined>(undefined);
  const change = (v: Partial<Frame>) => set({ ...art, [screen]: { ...f, ...v } });
  const pinned = c.stage.includes(m.id);
  async function apply() {
    if (!src || busy) return;
    if (!coverSource(m)) return show("请先在编辑藏品中设置列表照片", "info");
    if (!pinned && c.stage.length >= 5 && !(await confirmAction("展台已满", "替换最后一件，并放到首位吗？")))
      return;
    wait(true);
    try {
      if (pinned && !(await canPublish())) return;
      if (!pinned) await c.updateStage([m.id, ...c.stage].slice(0, 5));
      c.save({ art: { ...c.state.art, [m.id]: art } });
      show("展台已更新");
      close();
    } catch {
      show("展台未更新，请重试", "error");
    } finally {
      wait(false);
    }
  }
  return (
    <Sheet
      open
      title="展台照片与构图"
      onClose={close}
      headerExtra={
        <button className={s.action} disabled={busy || !src} onClick={apply}>
          {pinned ? "保存构图" : "保存并上台"}
        </button>
      }
    >
      <div className={s.body}>
        <div className={s.row}>
          <div className={s.row}>
            <button aria-pressed={screen === "mobile"} onClick={() => choose("mobile")}>
              手机
            </button>
            <button aria-pressed={screen === "wide"} onClick={() => choose("wide")}>
              桌面
            </button>
          </div>
          <button onClick={() => change(base)}>重置</button>
        </div>
        <div
          className={a.crop}
          data-wide={screen === "wide"}
          aria-label="拖动或用方向键调整构图"
          tabIndex={0}
          onKeyDown={(e) => {
            if (!e.key.startsWith("Arrow")) return;
            e.preventDefault();
            change({
              x: clamp(f.x + (e.key === "ArrowRight" ? -3 : e.key === "ArrowLeft" ? 3 : 0)),
              y: clamp(f.y + (e.key === "ArrowDown" ? -3 : e.key === "ArrowUp" ? 3 : 0)),
            });
          }}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { x: e.clientX, y: e.clientY, start: f };
          }}
          onLostPointerCapture={() => {
            drag.current = undefined;
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d) return;
            const el = e.currentTarget;
            change({
              x: clamp(d.start.x - ((e.clientX - d.x) / el.clientWidth) * 100),
              y: clamp(d.start.y - ((e.clientY - d.y) / el.clientHeight) * 100),
            });
          }}
        >
          {src ? (
            <img draggable={false} src={src} style={style(f)} alt={m.modelName} />
          ) : (
            <IconImage size={24} />
          )}
        </div>
        <div className={s.row}>
          <span>缩放</span>
          <input
            className={a.range}
            type="range"
            aria-label="缩放"
            min="1"
            max="3"
            step="0.01"
            value={f.zoom}
            onChange={(e) => change({ zoom: +e.target.value })}
          />
          <small>{Math.round(f.zoom * 100)}%</small>
        </div>
        <small>拖动照片调整位置。手机与桌面分别保存构图，列表封面保持不变。</small>
        <div className={s.row}>
          {photo(art.banner, (banner) => set({ ...art, banner }))}
          <button onClick={() => set({ mobile: base, wide: base })}>
            使用列表封面
            <IconChevronRight size={15} />
          </button>
        </div>
      </div>
    </Sheet>
  );
}
