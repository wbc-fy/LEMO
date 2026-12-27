"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { IconArrowDown, IconArrowUp, IconCheck, IconPlus, IconGallery } from "@/components/ui/Icons";
import Sheet from "@/components/ui/Sheet";
import { cabinetName } from "./ExhibitTools";
import type { Ctx } from "./JournalContext";
import { download } from "./posterCanvas";
import { perPrint, renderPrint, type PrintItem, type PrintJob } from "./cabinetPrint";
import s from "./journal.module.css";

function Preview({ job, blocked }: { job: PrintJob; blocked: boolean }) {
  const key = JSON.stringify(job);
  const [result, set] = useState<{ key: string; url?: string; blob?: Blob; missing?: string[] }>();
  useEffect(() => {
    const control = new AbortController();
    let url = "";
    const timer = setTimeout(() => {
      renderPrint(JSON.parse(key), control.signal)
        .then(({ blob, missing }) => {
          if (control.signal.aborted) return;
          url = URL.createObjectURL(blob);
          set({ key, url, blob, missing });
        })
        .catch(() => {
          if (!control.signal.aborted) set({ key });
        });
    }, 160);
    return () => {
      clearTimeout(timer);
      control.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [key]);
  const current = result?.key === key ? result : undefined;
  return (
    <div className={s.proof}>
      <div className={s.paper}>
        {current?.url ? (
          <img src={current.url} alt="海报预览" />
        ) : (
          <p role="status">{current ? "生成失败，请减少照片后重试" : "正在排版…"}</p>
        )}
      </div>
      {current?.missing?.length ? (
        <small>图片未能读取，已用名称代替（{current.missing.join("、")}）</small>
      ) : null}
      <button
        className={s.line}
        disabled={!current?.blob || blocked}
        onClick={() => {
          if (current?.blob) download(current.blob, job.title + "-" + (job.page + 1) + ".png");
        }}
      >
        <IconGallery size={18} />
        {job.total > perPrint ? "保存本页海报" : "保存高清海报"}
        <small>PNG · 1080 px</small>
      </button>
      <small>
        {blocked ? "请先完成云端同步。" : "导出后，已转发的图片无法收回。二维码打开的是最新公开展柜。"}
      </small>
    </div>
  );
}
export default function PrintSheet({ c, wall, close }: { c: Ctx; wall: boolean; close: () => void }) {
  const heading = wall ? "全柜合影" : "人生三柜";
  const [title, rename] = useState(wall ? cabinetName(c) : heading);
  const [by, sign] = useState(c.owner.name);
  const [dark, theme] = useState(false);
  const [code, scan] = useState(false);
  const [page, turn] = useState(0);
  const [editing, setEditing] = useState(false);
  const [collections, expand] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const offsets = useRef([0, 0]);
  function edit(next: boolean) {
    offsets.current[Number(editing)] = body.current?.parentElement?.scrollTop ?? 0;
    setEditing(next);
  }
  useLayoutEffect(() => {
    const panel = body.current?.parentElement;
    if (panel) panel.scrollTop = offsets.current[Number(editing)];
  }, [editing]);
  const models = [...c.data.models, ...c.data.virtual];
  const map = new Map(models.map((m) => [m.id, m]));
  const picks = c.state.favorites.filter((id) => map.has(id));
  const defaults = wall ? c.data.models.map((m) => m.id) : picks.length ? picks : c.stage.slice(0, 3);
  const [ids, pick] = useState(defaults);
  const [photos, change] = useState<Record<string, string>>({});
  const [query, search] = useState("");
  const [captions, words] = useState(true);
  function select(next: string[]) {
    pick(next);
    turn(0);
  }
  const entries = ids.flatMap((id) => map.get(id) ?? []);
  const pages = Math.ceil(entries.length / perPrint);
  const index = Math.min(page, Math.max(0, pages - 1));
  function sources(id: string) {
    const m = map.get(id)!;
    const story = c.state.stories[id];
    return [
      ...new Set(
        [
          m.photos?.find((p) => p.url === m.cover.url)?.urlLg || m.cover.url,
          ...(m.photos ?? []).map((p) => p.urlLg || p.url),
          ...(story?.public ? story.images : []),
          c.stage.includes(id) ? c.state.art[id]?.banner : undefined,
        ].filter((v): v is string => !!v),
      ),
    ];
  }
  const items: PrintItem[] = entries.slice(index * perPrint, (index + 1) * perPrint).map((m) => {
    const options = sources(m.id);
    const t = !wall && captions && c.state.favorites.includes(m.id) ? c.state.tributes?.[m.id] : undefined;
    return {
      id: m.id,
      name: m.modelName,
      brand: "brand" in m ? m.brand : undefined,
      src: options.includes(photos[m.id]) ? photos[m.id] : options[0],
      label: t?.label,
      caption: t?.caption,
    };
  });
  const job: PrintJob = {
    wall,
    dark,
    items,
    by: by.trim(),
    title: title.trim() || heading,
    page: index,
    total: entries.length,
    link:
      code && c.status === "synced"
        ? location.origin + "/u/" + encodeURIComponent(c.owner.handle) + "/cabinet"
        : undefined,
  };
  const groups = [
    ...c.state.albums.filter((a) => a.published),
    ...c.data.sets
      .filter((a) => a.isPublic)
      .map((a) => ({ ...a, ids: a.blocks.flatMap((b) => (b.kind === "models" ? (b.modelIds ?? []) : [])) })),
  ];
  const candidates = wall ? models : c.data.models;
  const positions = new Map(entries.map((m, i) => [m.id, i]));
  const choice = [...entries, ...candidates.filter((m) => !positions.has(m.id))];
  function move(i: number, j: number) {
    const next = entries.map((m) => m.id);
    [next[i], next[j]] = [next[j], next[i]];
    select(next);
  }
  return (
    <Sheet
      open
      title={editing ? "选片与排序" : heading}
      onClose={() => (editing ? edit(false) : close())}
      headerExtra={
        <button className={s.action} onClick={() => edit(!editing)}>
          {editing ? "完成" : "选片与排序"}
        </button>
      }
    >
      <div className={s.body} ref={body}>
        {editing ? (
          <>
            <div className={s.row}>
              <b>已选 {entries.length} 件</b>
              <button onClick={() => select(defaults)}>恢复默认</button>
              <button onClick={() => select([])}>清空选择</button>
            </div>
            {wall && (
              <div>
                <button
                  className={s.line}
                  onClick={() => select(defaults.filter((id) => sources(id).length))}
                >
                  只选有图藏品
                </button>
                <button className={s.line} aria-expanded={collections} onClick={() => expand(!collections)}>
                  按收藏集选取<span>{collections ? "收起" : "展开"}</span>
                </button>
                {collections && (
                  <>
                    <button className={s.line} onClick={() => select(models.map((m) => m.id))}>
                      全部实体和虚拟收藏
                    </button>
                    {groups.map((a) => (
                      <button
                        key={a.id}
                        className={s.line}
                        onClick={() => select([...new Set(a.ids.filter((id) => map.has(id)))])}
                      >
                        {a.title}
                      </button>
                    ))}
                  </>
                )}
              </div>
            )}
            <input
              type="search"
              className="lm-input"
              placeholder="搜索藏品"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            <small>
              {!wall && "最多三件，取消已选作品后可以替换。"}
              选中后可上下排序。点击缩略图更换海报用图，不改变原封面。
            </small>
            {choice
              .filter((m) => m.modelName.includes(query.trim()))
              .map((m) => {
                const i = positions.get(m.id) ?? -1;
                const options = sources(m.id);
                return (
                  <section key={m.id} className={s.slot}>
                    <div className={s.row}>
                      <button
                        className={s.pickItem}
                        disabled={!wall && i < 0 && entries.length >= 3}
                        aria-pressed={i >= 0}
                        onClick={() => select(i < 0 ? [...ids, m.id] : ids.filter((id) => id !== m.id))}
                      >
                        {i < 0 ? <IconPlus size={16} /> : <IconCheck size={16} />}
                        {i >= 0 ? i + 1 + "　" : ""}
                        {m.modelName}
                      </button>
                      {i > 0 && (
                        <button aria-label={"上移" + m.modelName} onClick={() => move(i, i - 1)}>
                          <IconArrowUp size={18} />
                        </button>
                      )}
                      {i >= 0 && i < entries.length - 1 && (
                        <button aria-label={"下移" + m.modelName} onClick={() => move(i, i + 1)}>
                          <IconArrowDown size={18} />
                        </button>
                      )}
                    </div>
                    {i >= 0 && options.length > 0 && (
                      <div className={s.film}>
                        {options.map((url, j) => (
                          <button
                            key={url}
                            aria-label={m.modelName + " 照片 " + (j + 1)}
                            aria-pressed={url === (photos[m.id] || options[0])}
                            onClick={() => change({ ...photos, [m.id]: url })}
                          >
                            <img alt="" loading="lazy" src={url} />
                          </button>
                        ))}
                      </div>
                    )}
                  </section>
                );
              })}
          </>
        ) : entries.length ? (
          <div className={s.printGrid}>
            <Preview job={job} blocked={!["synced", "local"].includes(c.status)} />
            <div className={s.body}>
              {pages > 1 && (
                <div className={s.row}>
                  <button disabled={!index} onClick={() => turn(index - 1)}>
                    上一页
                  </button>
                  {index + 1} / {pages}
                  <button disabled={index === pages - 1} onClick={() => turn(index + 1)}>
                    下一页
                  </button>
                </div>
              )}
              <div className={s.tone}>
                <b>{entries.length} 件作品</b>
                <button aria-pressed={!dark} onClick={() => theme(false)}>
                  {!dark && <IconCheck size={15} />}白色画廊
                </button>
                <button aria-pressed={dark} onClick={() => theme(true)}>
                  {dark && <IconCheck size={15} />}深色展厅
                </button>
              </div>
              <label>
                海报标题
                <input
                  className="lm-input"
                  maxLength={24}
                  value={title}
                  onChange={(e) => rename(e.target.value)}
                />
              </label>
              <label>
                署名
                <input
                  className="lm-input"
                  maxLength={24}
                  value={by}
                  onChange={(e) => sign(e.target.value)}
                />
              </label>
              {!wall && (
                <button className={s.line} aria-pressed={captions} onClick={() => words(!captions)}>
                  展示展位名称与短句<span>{captions ? "已开启" : "已关闭"}</span>
                </button>
              )}
              {c.status !== "local" && (
                <button className={s.line} aria-pressed={code} onClick={() => scan(!code)}>
                  附上公开展柜二维码<span>{code ? "已开启" : "已关闭"}</span>
                </button>
              )}
              <small>
                {wall
                  ? "默认选择全部实体收藏。可按收藏集选片，每张最多 60 件，超出后分多张保存。"
                  : "可选一至三件作品。选中镇柜之宝时，可带上它的公开展位名称和短句。"}
              </small>
            </div>
          </div>
        ) : (
          <p>
            {!wall && !defaults.length ? "请在选片与排序中选择一至三件藏品。" : "请在选片与排序中选择藏品。"}
          </p>
        )}
      </div>
    </Sheet>
  );
}
