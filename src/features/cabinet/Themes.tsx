"use client";
import ReviewImage from "@/components/ui/ReviewImage";
import { canPublish } from "@/lib/phoneGate";
import { useContext, useState, type ReactNode } from "react";
import type { OwnedModel, CollectionSet } from "@/lib/types";
import { saveCollectionSet } from "@/lib/api";
import { uid } from "@/lib/utils";
import { IconPlus, IconSearch, IconGrid, IconChevronRight, IconCheck, IconEdit } from "@/components/ui/Icons";
import Sheet from "@/components/ui/Sheet";
import ChoiceMenu from "@/components/ui/ChoiceMenu";
import { confirmAction } from "@/components/ui/ActionDialog";
import { useToast } from "@/components/ui/Toast";
import { JournalContext, type Ctx } from "./JournalContext";
import type { Album } from "./journalTypes";
import { cabinetName } from "./ExhibitTools";
import { Poster } from "./CabinetExport";
import SetsSection from "./SetsSection";
import VirtualSection from "./VirtualSection";

import a from "./exhibit.module.css";
import s from "./journal.module.css";

const members = (set: CollectionSet) =>
  set.blocks.flatMap((b) => (b.kind === "models" ? b.modelIds || [] : []));
const collection = (c: Ctx) => [...c.data.models, ...c.data.virtual,...(c.references??[])];
const collectionLookup = (c: Ctx) => {
  const map = new Map(collection(c).map((x) => [x.id, x]));
  return (ids: string[]) => ids.flatMap((id) => map.get(id) ?? []);
};
const fresh = (id?: string): Album => ({
  id: uid("theme"),
  title: "",
  intro: "",
  ids: id ? [id] : [],
  published: false,
});
const toggle = (ids: string[], id: string) => (ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]);
const match = (q: string, text: string) => text.toLowerCase().includes(q.toLowerCase().trim());
function Editor({ c, item, close }: { c: Ctx; item: Album; close: () => void }) {
  const [draft, set] = useState(item),
    [q, search] = useState("");
  const { show } = useToast();
  const rest = c.state.albums.filter((x) => x.id !== item.id);
  async function save() {
    if (!draft.title.trim() || !draft.ids.length) return show("请填写名称并选取藏品", "info");
    if (draft.published && !(await canPublish())) return;
    c.save({ albums: [{ ...draft, title: draft.title.trim() }, ...rest] });
    close();
    show("主题收藏集已保存");
  }
  return (
    <Sheet
      open
      title={item.title ? "编辑主题收藏集" : "新建主题收藏集"}
      onClose={close}
      headerExtra={
        <button className={s.action} onClick={save}>
          保存
        </button>
      }
    >
      <div className={s.body}>
        <label>
          名称
          <input
            maxLength={24}
            value={draft.title}
            onChange={(e) => set({ ...draft, title: e.target.value })}
          />
        </label>
        <label>
          简介
          <input
            maxLength={64}
            value={draft.intro}
            onChange={(e) => set({ ...draft, intro: e.target.value })}
          />
        </label>
        <button aria-pressed={draft.published} onClick={() => set({ ...draft, published: !draft.published })}>
          {draft.published && <IconCheck size={17} />}向访客公开并加入只读文件
        </button>
        <div className={s.row}>
          <b>已选 {draft.ids.length} 件</b>
          <small>按选择顺序排列，首件作封面</small>
        </div>
        <input
          type="search"
          placeholder="搜索实体或虚拟收藏"
          value={q}
          onChange={(e) => search(e.target.value)}
        />
        <div className={a.tiles}>
          {collection(c)
            .filter((x) => match(q, x.modelName))
            .map((x) => (
              <button
                key={x.id}
                aria-pressed={draft.ids.includes(x.id)}
                onClick={() => set({ ...draft, ids: toggle(draft.ids, x.id) })}
              >
                {x.cover.url && <ReviewImage src={x.cover.url} alt="" />}
                <span>
                  {draft.ids.includes(x.id) ? draft.ids.indexOf(x.id) + 1 + " · " : ""}
                  {x.modelName}
                </span>
              </button>
            ))}
        </div>
        {item.title && (
          <button
            onClick={async () => {
              if (await confirmAction("删除这个主题收藏集？", "其中的藏品仍保留在展柜中。")) {
                c.save({ albums: rest });
                close();
              }
            }}
          >
            删除收藏集
          </button>
        )}
      </div>
    </Sheet>
  );
}
export function JoinAlbum({ c, m, close }: { c: Ctx; m: OwnedModel; close: () => void }) {
  const [create, start] = useState<Album>(),
    [busy, wait] = useState(false);
  const { show } = useToast();
  async function join(set: CollectionSet) {
    const included = members(set).includes(m.id);
    if (
      set.isPublic &&
      !(await confirmAction(
        "更新公开收藏集",
        included ? "将这件藏品移出公开收藏集？" : "将这件藏品加入公开收藏集？",
      ))
    )
      return;
    const blocks = included
      ? set.blocks.map((b) =>
          b.kind === "models" ? { ...b, modelIds: b.modelIds?.filter((id) => id !== m.id) } : b,
        )
      : [...set.blocks, { id: uid("b"), kind: "models" as const, modelIds: [m.id] }];
    const next = { ...set, blocks, updatedAt: new Date().toISOString() };
    wait(true);
    try {
      const { saved } = await saveCollectionSet(next);
      c.data.onSetSaved(saved);
      show(included ? "已从收藏集移除" : "已加入收藏集");
    } catch {
      show("更新失败，请刷新后再试", "error");
    } finally {
      wait(false);
    }
  }
  return (
    <Sheet open title="加入收藏集" onClose={close}>
      <div className={s.body}>
        <button className={s.line} onClick={() => start(fresh(m.id))}>
          <IconPlus size={18} />
          新建主题收藏集
          <IconChevronRight size={17} />
        </button>
        <small>可选多个收藏集。再次点击可移出，藏品仍保留在展柜。</small>
        {c.state.albums.map((x) => (
          <button
            className={s.line}
            key={x.id}
            aria-pressed={x.ids.includes(m.id)}
            onClick={async () => {
              if (x.published && !(await canPublish())) return;
              c.save({
                albums: c.state.albums.map((y) => (x.id === y.id ? { ...y, ids: toggle(y.ids, m.id) } : y)),
              });
            }}
          >
            {x.title}
            <small>{x.ids.includes(m.id) ? "已加入" : "加入"}</small>
          </button>
        ))}
        {c.data.sets.map((x) => (
          <button
            className={s.line}
            disabled={busy}
            key={x.id}
            aria-pressed={members(x).includes(m.id)}
            onClick={() => join(x)}
          >
            {x.title}
            <small>{members(x).includes(m.id) ? "已加入" : "加入"}</small>
          </button>
        ))}
        {create && <Editor c={c} item={create} close={() => start(undefined)} />}
      </div>
    </Sheet>
  );
}
function AlbumView({ c, item, close, edit }: { c: Ctx; item: Album; close: () => void; edit?: () => void }) {
  const [q, search] = useState(""),
    [selected, select] = useState<string>();
  const all = collectionLookup(c)(item.ids);
  const chosen = all.find((m) => m.id === selected);
  return (
    <Sheet
      open
      onClose={close}
      title={item.title}
      headerExtra={
        edit ? (
          <button className={s.action} onClick={edit}>
            <IconEdit size={16} />
            编辑
          </button>
        ) : null
      }
    >
      <div className={s.body}>
        {item.intro && <p>{item.intro}</p>}
        <div className={s.row}>
          <small>{all.length} 件</small>
          <Poster
            title={item.title}
            by={cabinetName(c)}
            cards={all.map((m) => ({ name: m.modelName, src: m.cover.url }))}
          />
        </div>
        <input type="search" placeholder="搜索集内藏品" value={q} onChange={(e) => search(e.target.value)} />
        <div className={a.tiles}>
          {all
            .filter((m) => match(q, m.modelName))
            .map((m) => (
              <button
                key={m.id}
                onClick={() => {
                  if ("status" in m) {
                    close();
                    c.data.setDetailModel(m);
                  } else select(m.id);
                }}
              >
                {m.cover.url && <ReviewImage src={m.cover.url} alt="" />}
                {m.modelName}
              </button>
            ))}
        </div>
        {chosen && (
          <Sheet open onClose={() => select(undefined)} title={chosen.modelName}>
            {chosen.cover.url && <ReviewImage className={s.art} src={chosen.cover.url} alt={chosen.modelName} />}
          </Sheet>
        )}
      </div>
    </Sheet>
  );
}
export function Shelves({ virtual = false, library }: { virtual?: boolean; library: ReactNode }) {
  const c = useContext(JournalContext)!;
  const { data } = c;
  const [q, search] = useState(""),
    [searching, toggleSearch] = useState(false),
    [order, sort] = useState("最新入柜"),
    [columns, change] = useState(2),
    [edit, open] = useState<Album>(),
    [view, read] = useState<Album>();
  // 每次渲染最多建立一次索引，虚拟区或仅按标题匹配时不建。
  let byId: ReturnType<typeof collectionLookup> | undefined;
  const lookup = (ids: string[]) => (byId ??= collectionLookup(c))(ids);
  const fits = (title: string, ids: string[]) =>
    match(q, title) || lookup(ids).some((m) => match(q, m.modelName));
  const list = !virtual ? [] : data.virtual
    .filter((m) => match(q, m.modelName))
    .sort((x, y) =>
      order === "名称排序"
        ? x.modelName.localeCompare(y.modelName, "zh-CN")
        : (order === "最新入柜" ? 1 : -1) * y.completedAt.localeCompare(x.completedAt),
    );
  const visible = virtual ? (data.layout === "single" ? 1 : data.layout === "compact" ? 3 : 2) : columns;
  const next = visible === 3 ? 1 : visible + 1;
  const themes = virtual ? [] : c.state.albums.filter((x) => fits(x.title + " " + x.intro, x.ids));
  return (
    <>
      <div className={a.tools}>
        {searching ? (
          <>
            <input
              aria-label={virtual ? "搜索虚拟收藏" : "搜索收藏集"}
              placeholder={virtual ? "搜索虚拟收藏" : "搜索收藏集或藏品"}
              type="search"
              value={q}
              onChange={(e) => search(e.target.value)}
            />
            <button
              onClick={() => {
                search("");
                toggleSearch(false);
              }}
            >
              取消
            </button>
          </>
        ) : (
          <>
            {virtual ? (
              <ChoiceMenu
                compact
                label="排序"
                value={order}
                options={["最新入柜", "最早入柜", "名称排序"]}
                onChange={sort}
              />
            ) : c.own && c.ready ? (
              <button onClick={() => open(fresh())}>
                <IconPlus size={16} />
                新建主题收藏集
              </button>
            ) : (
              <b>收藏集</b>
            )}
            <button aria-label={virtual ? "搜索虚拟收藏" : "搜索收藏集"} onClick={() => toggleSearch(true)}>
              <IconSearch size={18} />
            </button>
            <button
              aria-label={"切换到" + next + "列"}
              onClick={() => {
                change(next);
                if (virtual) data.changeLayout(next === 1 ? "single" : next === 2 ? "gallery" : "compact");
              }}
            >
              <IconGrid size={18} />
            </button>
          </>
        )}
      </div>
      {library}
      {virtual ? (
        q && !list.length ? (
          <p>没有匹配的虚拟收藏</p>
        ) : (
          <VirtualSection
            virtual={list}
            gridClass={data.gridClass}
            layout={data.layout}
            canEdit={c.own}
            onCoverChanged={data.onVirtualUpdated}
          />
        )
      ) : (
        <>
          {!!themes.length && (
            <div className={s.body}>
              <h3>主题收藏集</h3>
              <div
                className={a.tiles}
                style={{ gridTemplateColumns: "repeat(" + columns + ",minmax(0,1fr))" }}
              >
                {themes.map((x) => {
                  const items = lookup(x.ids);
                  return (
                    <button key={x.id} onClick={() => read(x)}>
                      {items[0]?.cover.url && <ReviewImage alt="" src={items[0].cover.url} />}
                      <b>{x.title}</b>
                      <small>
                        {items.length} 件 · {x.published ? "公开" : "仅自己"}
                      </small>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <SetsSection
            mode={c.own ? "own" : "public"}
            sets={data.sets.filter((x) => fits(x.title + " " + (x.subtitle || ""), members(x)))}
            columns={columns}
            inspect={(set) =>
              read({
                id: set.id,
                title: set.title,
                intro: set.subtitle || "",
                published: set.isPublic,
                ids: members(set),
              })
            }
            onOpenEditor={(set) => {
              data.setEditingSet(set);
              data.setEditorOpen(true);
            }}
          />
          {view && (
            <AlbumView
              c={c}
              item={view}
              close={() => read(undefined)}
              edit={
                c.own && c.state.albums.some((x) => x.id === view.id)
                  ? () => {
                      open(view);
                      read(undefined);
                    }
                  : undefined
              }
            />
          )}
        </>
      )}
      {edit && <Editor c={c} item={edit} close={() => open(undefined)} />}
    </>
  );
}
