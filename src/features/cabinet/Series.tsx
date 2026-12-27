"use client";
import { useContext, useLayoutEffect, useState, useRef } from "react";
import type { OwnedModel } from "@/lib/types";
import { addOrQueue } from "./offline";

import { productTags } from "@/lib/collectionTags";
import { uid } from "@/lib/utils";

import { useToast } from "@/components/ui/Toast";
import { IconBook, IconCheck, IconPlus, IconHeart, IconChevronRight } from "@/components/ui/Icons";
import Sheet from "@/components/ui/Sheet";
import ChoiceMenu from "@/components/ui/ChoiceMenu";
import { JournalContext } from "./JournalContext";
import { TextField } from "./JournalTextField";
import type { Plan } from "./journalTypes";
import s from "./journal.module.css";
import { Poster } from "./CabinetExport";
import { cabinetName } from "./ExhibitTools";

import { useBooks, normal, image, type Product, type Guide, type Mode } from "./catalogBooks";
export function BatchEntry({ close }: { close: () => void }) {
  const c = useContext(JournalContext),
    [open, show] = useState(false);
  if (!c?.own || !c.ready) return null;
  return (
    <>
      <button className={s.line} onClick={() => show(true)}>
        <IconBook size={18} />
        资料库与批量入柜
        <IconChevronRight size={16} />
      </button>
      {open && (
        <LibrarySection
          batch
          close={() => {
            show(false);
            close();
          }}
          cancel={() => show(false)}
        />
      )}
    </>
  );
}
export function LibrarySection({
  batch = false,
  close,
  cancel,
  virtual = false,
}: {
  batch?: boolean;
  close?: () => void;
  cancel?: () => void;
  virtual?: boolean;
}) {
  const c = useContext(JournalContext)!;
  const { state, save, data } = c;
  const { kits, guides, failed } = useBooks();
  const [mode, view] = useState<Mode | null>(batch ? "catalog" : null),
    [previous, remember] = useState<Mode>("catalog"),
    [key, group] = useState(""),
    [q, search] = useState(""),
    [limit, more] = useState(30),
    [line, chooseLine] = useState(""),
    [brand, chooseBrand] = useState(""),
    [grade, chooseGrade] = useState(""),
    [kind, chooseKind] = useState(""),
    [filter, narrow] = useState("全部"),
    [sort, order] = useState("默认顺序"),
    [selected, choose] = useState<string[]>([]),
    [item, inspect] = useState<Product>(),
    [plan, edit] = useState<Plan>({ rank: "很想要", pre: false, budget: "" }),
    [progress, busy] = useState("");
  const attempts = useRef(new Map<string, OwnedModel>());
  const lock = useRef(false),
    { show } = useToast();
  const pendingIds = new Set(c.pendingIds);
  const pending = new Set(data.models.filter(m => pendingIds.has(m.id)).map(m => m.kitId));
  const owned = new Set(state.ownedKits ?? data.models.filter(m => m.status !== "reserved" && !pendingIds.has(m.id)).map(m => m.kitId));
  const reserved = new Set(state.ownedKits ?? data.models.filter((m) => m.status === "reserved").map((m) => m.kitId));
  const selectedSet = new Set(selected);
  function scope(g: Guide) {
    const ids = state.goals[g.name];
    return ids ? g.items.filter((k) => ids.includes(k.id)) : g.items;
  }
  function stats(g: Guide) {
    const rows = scope(g),
      count = rows.filter((k) => owned.has(k.id)).length;
    return (
      <div className={s.meter}>
        <div className={s.row}>
          <small>
            {state.goals[g.name] ? "自选" : "已拥有"} {count} / {rows.length}
          </small>
          <b>{count === rows.length ? "已集齐" : Math.round((count * 100) / (rows.length || 1)) + "%"}</b>
        </div>
        <div>
          <i style={{ width: (count * 100) / (rows.length || 1) + "%" }} />
        </div>
      </div>
    );
  }
  const guide = guides.get(key),
    pool = guide ? scope(guide) : [];
  const missing = pool.filter((k) => !owned.has(k.id));
  const plans = kits.filter((k) => state.plans[k.id] && !owned.has(k.id));
  const rank = ["优先购入", "很想要", "再看看"];
  const picker = useRef<HTMLDivElement>(null);
  const beforeReview = useRef<number | null>(null);
  useLayoutEffect(() => {
    const body = picker.current?.closest(".lm-sheet__body");
    if (!body || beforeReview.current === null) return;
    body.scrollTop = mode === "review" ? 0 : beforeReview.current;
    if (mode !== "review") beforeReview.current = null;
  }, [mode]);
  function move(next: Mode | null, ids: string[] = []) {
    view(next);
    more(30);
    search("");
    narrow("全部");
    choose(ids);
    chooseBrand("");
    chooseLine("");
    chooseGrade("");
    chooseKind("");
    order("默认顺序");
  }
  function dismiss() {
    if (lock.current) return;
    if (batch) cancel?.();
    else move(null);
  }
  function visit(g: Guide) {
    group(g.name);
    move("series");
  }
  function mark(k: Product) {
    const id = k.id;
    choose((old) => (old.includes(id) ? old.filter((x) => x !== id) : [...old, id]));
  }
  function details(k: Product) {
    inspect(k);
    edit(state.plans[k.id] || { rank: "很想要", pre: false, budget: "" });
  }
  const terms = q.trim().split(/\s+/).map(normal);
  const match = (k: Product) =>
    terms.every((t) => k.terms?.includes(t)) &&
    (!line || k.lines?.includes(line)) &&
    (!brand || k.brand === brand) &&
    (!grade || k.grade === grade) &&
    (!kind || k.productType === kind);
  const source =
    mode === "series"
      ? pool.filter(
          (k) =>
            filter === "全部" ||
            (filter === "已拥有"
              ? owned.has(k.id)
              : filter === "缺少"
                ? !owned.has(k.id)
                : state.plans[k.id] && !owned.has(k.id)),
        )
      : mode === "goal"
        ? guide?.items || []
        : mode === "fill" || mode === "gaps"
          ? missing
          : mode === "wish"
            ? plans
            : mode === "virtual"
              ? kits.filter((k) => state.virtual.includes(k.id))
              : mode === "review"
                ? kits.filter((k) => selectedSet.has(k.id))
                : kits;
  const rows = mode === "review" ? source : mode ? source.filter(match) : [];
  if (sort === "最新发售" || sort === "最早发售")
    rows.sort(
      (a, b) =>
        Number(!a.releaseDate) - Number(!b.releaseDate) ||
        (a.releaseDate || "").localeCompare(b.releaseDate || "") * (sort === "最新发售" ? -1 : 1),
    );
  if (mode === "wish" && sort === "默认顺序")
    rows.sort((a, b) => rank.indexOf(state.plans[a.id].rank) - rank.indexOf(state.plans[b.id].rank));
  if (mode === "wish" && sort === "预订优先")
    rows.sort((a, b) => Number(state.plans[b.id].pre) - Number(state.plans[a.id].pre));
  const picking =
    mode === "goal" || mode === "fill" || mode === "catalog" || mode === "review" || mode === "gaps";
  const disabled = (k: Product) =>
    mode !== "goal" && (pending.has(k.id) || owned.has(k.id) || reserved.has(k.id) || (mode === "gaps" && !!state.plans[k.id]));
  const shown = rows.slice(0, limit);
  const candidates = shown.filter((k) => !disabled(k)).map((k) => k.id);
  const all = candidates.length > 0 && candidates.every((id) => selectedSet.has(id));
  async function add(ids: string[]) {
    if (lock.current) return;
    lock.current = true;
    const done: string[] = [];
    let queued = 0;
    const resultText = () => queued ? `已入柜 ${done.length - queued} 款，${queued} 款已存本机待上传` : "已加入实体收藏 " + done.length + " 款";
    const wishes = { ...state.plans },
      following = [...state.following];
    try {
      for (const k of kits.filter((k) => ids.includes(k.id) && !pending.has(k.id) && !owned.has(k.id) && !reserved.has(k.id))) {
        busy("入柜 " + (done.length + 1) + " / " + ids.length);
        const tag = productTags(k);
        const key = c.owner.id + ":" + k.id;
        const record: OwnedModel = attempts.current.get(key) ?? {
          id: uid("om"),
          ownerId: c.owner.id,
          modelName: tag.name,
          kitId: k.id,
          productLine: tag.productLine,
          brand: k.brand,
          status: "done",
          boxes: 1,
          addedAt: new Date().toISOString(),
          cover: { gradient: ["#e7eaf1", "#fafafa"], url: image(k) },
        };
        attempts.current.set(key, record);
        const result = await addOrQueue({ item: record, files: [], coverIndex: 0, parts: [], modNote: "" });
        attempts.current.delete(key);
        data.onAdded(result.saved);
        done.push(k.id);
        if (result.queued) {
          queued++;
          continue;
        }
        delete wishes[k.id];
        if (!following.some((name) => guides.get(name)?.items.some((x) => x.id === k.id))) {
          const match = [...guides.values()].find((g) => g.items.includes(k));
          if (match) following.push(match.name);
        }
      }
      show(resultText());
      inspect(undefined);
      move(null);
      if (batch) {
        data.setSection("physical");
        close?.();
      }
    } catch {
      choose(ids.filter((id) => !done.includes(id)));
      show(resultText() + "，其余请核对后重试", "error");
    } finally {
      if (done.length > queued) save({ plans: wishes, following });
      busy("");
      lock.current = false;
    }
  }
  function apply() {
    if (mode === "goal" && guide) {
      const goals = { ...state.goals };
      if (selected.length === guide.items.length) delete goals[key];
      else goals[key] = selected;
      save({ goals });
      move("series");
    } else if (mode === "gaps") {
      const p = { ...state.plans };
      for (const id of selected) p[id] ??= { rank: "很想要", budget: "", pre: false };
      save({ plans: p });
      move("series");
      narrow("心愿");
    } else if (mode === "review") void add(selected);
    else if (mode) {
      beforeReview.current = picker.current?.closest(".lm-sheet__body")?.scrollTop ?? 0;
      remember(mode);
      view("review");
    }
  }
  function facet(
    label: string,
    values: (string | undefined)[],
    value: string,
    onChange: (v: string) => void,
  ) {
    return (
      <ChoiceMenu
        compact
        label={label}
        value={value}
        options={[
          { value: "", label },
          ...[...new Set(values.filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b, "zh-CN")),
        ]}
        onChange={(v) => {
          onChange(v);
          more(30);
        }}
      />
    );
  }
  const titles = {
    catalog: "资料库与批量入柜",
    groups: "订阅图鉴",
    series: guide?.name || "系列图鉴",
    goal: "自定义收藏目标",
    wish: "心愿单",
    virtual: "虚拟收藏 · 型号",
    fill: "批量补齐",
    gaps: "缺款加心愿",
    review: "核对入柜清单",
  };
  const followed = state.following.map((k) => guides.get(k)).filter((g): g is Guide => !!g);
  const guideRows = [...guides.values()]
    .filter((g) => normal(g.name).includes(normal(q)) || g.items.some(match))
    .sort(
      (a, b) =>
        Number(normal(b.name).includes(normal(q))) - Number(normal(a.name).includes(normal(q))) ||
        b.items.length - a.items.length,
    );
  if (!c.ready) return null;
  return (
    <>
      {virtual && state.virtual.length > 0 && (
        <button className={s.line} onClick={() => move("virtual")}>
          虚拟收藏 · 资料库型号 {state.virtual.length}
          <IconChevronRight size={16} />
        </button>
      )}
      {!batch && !virtual && (
        <div className={s.body}>
          <div className={s.row}>
            <h3>系列图鉴</h3>
            {c.own && (
              <button onClick={() => move("wish")}>
                <IconHeart size={17} />
                心愿单 {plans.length || ""}
              </button>
            )}
          </div>
          <div className={s.guides}>
            {followed.map((g) => (
              <button key={g.name} onClick={() => visit(g)}>
                <div className={s.guide}>
                  <img
                    alt=""
                    src={image(g.items.find((k) => image(k)) || g.items[0]) || "/cabinet/blue.webp"}
                  />
                  <b>{g.name.split(" / ")[1]}</b>
                  <small>{g.items[0].brand}</small>
                </div>
                {stats(g)}
              </button>
            ))}
          </div>
          <div className={s.row}>
            {c.own && (
              <button onClick={() => move("catalog")}>
                <IconBook size={18} />
                模型资料库
              </button>
            )}
            {c.own && (
              <button onClick={() => move("groups")}>
                <IconPlus size={17} />
                订阅图鉴
              </button>
            )}
          </div>
          <small>
            {failed
              ? "资料暂不可用"
              : kits.length
                ? "已收录 " + kits.length.toLocaleString() + " 款 · 按型号统计"
                : "正在读取资料库"}
          </small>
        </div>
      )}
      {mode && (
        <Sheet
          open
          onClose={dismiss}
          onStepBack={mode === "review" ? () => view(previous) : undefined}
          title={titles[mode]}
          headerExtra={
            mode === "series" && c.own ? (
              <button
                className={s.action}
                onClick={() =>
                  move(
                    "goal",
                    pool.map((k) => k.id),
                  )
                }
              >
                收藏目标
              </button>
            ) : mode === "goal" ? (
              <button className={s.action} onClick={() => choose(guide!.items.map((k) => k.id))}>
                全系列
              </button>
            ) : null
          }
        >
          <div ref={picker} className={s.body}>
            {mode === "series" && guide && (
              <>
                {stats(guide)}
                <Poster
                  title={guide.name}
                  by={cabinetName(c) + " · 已拥有 " + (pool.length - missing.length) + " / " + pool.length}
                  cards={[...pool]
                    .sort((x, y) => Number(owned.has(y.id)) - Number(owned.has(x.id)))
                    .map((k) => ({ name: k.name, src: image(k) }))}
                  label="保存系列海报"
                />
                <div className={s.row}>
                  {["全部", "已拥有", "缺少", "心愿"].slice(0, c.own ? 4 : 3).map((v, i) => (
                    <button key={v} aria-pressed={filter === v} onClick={() => narrow(v)}>
                      {v}{" "}
                      {
                        [
                          pool.length,
                          pool.length - missing.length,
                          missing.length,
                          missing.filter((k) => state.plans[k.id]).length,
                        ][i]
                      }
                    </button>
                  ))}
                </div>
                {c.own && (
                  <div className={s.row}>
                    <button onClick={() => move("fill")}>批量入柜</button>
                    <button
                      onClick={() =>
                        move(
                          "gaps",
                          missing.filter((k) => !state.plans[k.id] && !reserved.has(k.id)).map((k) => k.id),
                        )
                      }
                    >
                      缺款加心愿
                    </button>
                  </div>
                )}
              </>
            )}
            {mode === "wish" && (
              <>
                <small>
                  预计总预算 · {plans.length} 款 · 已预订 {plans.filter((k) => state.plans[k.id].pre).length}{" "}
                  款
                </small>
                <h2>
                  ¥ {plans.reduce((sum, k) => sum + Number(state.plans[k.id].budget || 0), 0).toFixed(2)}
                </h2>
              </>
            )}
            {mode === "review" ? (
              <small>每款入柜一盒，已拥有及已预订的记录会跳过。点击可取消。</small>
            ) : (
              <input
                className="lm-input"
                placeholder="搜索名称、品番、条码"
                type="search"
                value={q}
                onChange={(e) => {
                  search(e.target.value);
                  more(30);
                }}
              />
            )}
            {mode === "catalog" && (
              <div className={s.facets}>
                {facet(
                  "厂商",
                  kits.map((k) => k.brand),
                  brand,
                  (v) => {
                    chooseBrand(v);
                    chooseLine("");
                    chooseGrade("");
                  },
                )}
                {facet(
                  "产品线",
                  kits.filter((k) => !brand || k.brand === brand).flatMap((k) => k.lines || []),
                  line,
                  chooseLine,
                )}
                {facet(
                  "等级",
                  kits.filter((k) => !brand || k.brand === brand).map((k) => k.grade),
                  grade,
                  chooseGrade,
                )}
                {facet(
                  "类型",
                  kits.map((k) => k.productType),
                  kind,
                  chooseKind,
                )}
              </div>
            )}
            {picking && mode !== "review" && (
              <div className={s.row}>
                <button
                  onClick={() => {
                    search("");
                    chooseBrand("");
                    chooseGrade("");
                    chooseKind("");
                    chooseLine("");
                    more(30);
                  }}
                >
                  重置筛选
                </button>
                {mode !== "catalog" && rows.length > limit && (
                  <button
                    onClick={() =>
                      choose([
                        ...new Set([...selected, ...rows.filter((k) => !disabled(k)).map((k) => k.id)]),
                      ])
                    }
                  >
                    全选匹配项
                  </button>
                )}
              </div>
            )}
            {(mode === "series" || mode === "wish" || mode === "virtual") && (
              <ChoiceMenu
                label="排序"
                value={sort}
                options={["默认顺序", "最新发售", "最早发售", ...(mode === "wish" ? ["预订优先"] : [])]}
                onChange={order}
              />
            )}
            {mode === "groups" ? (
              <>
                {guideRows.slice(0, limit).map((g) => (
                  <button
                    key={g.name}
                    className={s.line}
                    onClick={() =>
                      save({
                        following: state.following.includes(g.name)
                          ? state.following.filter((k) => k !== g.name)
                          : [...state.following, g.name],
                      })
                    }
                  >
                    {g.name}
                    <small>{g.items.length} 款</small>
                    {state.following.includes(g.name) ? "取消订阅" : "订阅"}
                  </button>
                ))}
              </>
            ) : (
              <>
                {picking && (
                  <div className={s.row}>
                    <small>{rows.length} 款</small>
                    {mode !== "review" && (
                      <button
                        onClick={() =>
                          choose(
                            all
                              ? selected.filter((id) => !candidates.includes(id))
                              : [...new Set([...selected, ...candidates])],
                          )
                        }
                      >
                        {all ? "取消本页" : "全选本页"}
                      </button>
                    )}
                    <button onClick={() => choose([])}>清空已选</button>
                  </div>
                )}
                <div className={s.products}>
                  {shown.map((k) => {
                    const plan = state.plans[k.id];
                    return (
                      <div key={k.id}>
                        <button
                          className={s.tile}
                          aria-label={k.name}
                          aria-pressed={picking && selectedSet.has(k.id)}
                          disabled={picking && disabled(k)}
                          onClick={() => (picking ? mark(k) : details(k))}
                        >
                          {image(k) ? <img loading="lazy" alt="" src={image(k)} /> : <span>暂无图片</span>}
                          {picking && selectedSet.has(k.id) && (
                            <i>
                              <IconCheck size={17} />
                            </i>
                          )}
                        </button>
                        <button className={s.productName} onClick={() => details(k)}>
                          {k.name}
                        </button>
                        <small>
                          {pending.has(k.id) ? "待上传" : owned.has(k.id)
                            ? "已拥有"
                            : reserved.has(k.id) || plan?.pre
                              ? "已预订"
                              : plan
                                ? "心愿单"
                                : k.productNo || k.releaseDate || k.brand}
                        </small>
                      </div>
                    );
                  })}
                </div>
                {!rows.length && <small>{!kits.length && !failed ? "加载中…" : "暂无匹配型号"}</small>}
              </>
            )}
            {(mode === "groups" ? guideRows.length : rows.length) > limit && (
              <button onClick={() => more(limit + 30)}>查看更多</button>
            )}
            {picking && (
              <div className={s.sticky}>
                {mode === "review" || (guide && mode !== "catalog") ? (
                  <button onClick={() => (mode === "review" ? view(previous) : move("series"))}>
                    返回
                  </button>
                ) : (
                  <span />
                )}
                <b>已选 {selected.length} 款</b>
                <button disabled={!selected.length || !!progress} onClick={apply}>
                  {progress ||
                    (mode === "goal"
                      ? "保存目标"
                      : mode === "gaps"
                        ? "加入心愿单"
                        : mode === "review"
                          ? "确认入柜"
                          : "核对清单")}
                </button>
              </div>
            )}
          </div>
        </Sheet>
      )}
      {item && (
        <Sheet open title="型号资料" onClose={() => inspect(undefined)}>
          <div className={s.body}>
            {image(item) && <img alt="" src={image(item)} className={s.art} />}
            <h3>{item.name}</h3>
            <small>
              {[
                item.brand,
                item.grade,
                item.scale,
                item.lines?.join(" / "),
                item.productNo,
                item.jan,
                item.releaseDate,
              ]
                .filter(Boolean)
                .join(" · ")}
            </small>
            {item.sourceUrl && /^https?:/.test(item.sourceUrl) && (
              <a href={item.sourceUrl} target="_blank" rel="noreferrer">
                商品资料 ↗
              </a>
            )}
            {item.imagePage && item.imagePage !== item.sourceUrl && /^https?:/.test(item.imagePage) && (
              <a href={item.imagePage} target="_blank" rel="noreferrer">
                图源 · {item.imageSite || "查看来源"} ↗
              </a>
            )}
            {c.own && (owned.has(item.id) || reserved.has(item.id)) && (
              <button
                onClick={() =>
                  save({
                    virtual: state.virtual.includes(item.id)
                      ? state.virtual.filter((id) => id !== item.id)
                      : [...state.virtual, item.id],
                  })
                }
              >
                {state.virtual.includes(item.id) ? "移出虚拟收藏" : "加入虚拟收藏"}
              </button>
            )}
            {!c.own ? null : pending.has(item.id) ? <span>已存本机，待上传</span> : owned.has(item.id) || reserved.has(item.id) ? (
              <button
                onClick={() => {
                  const m = data.models.find((m) => m.kitId === item.id);
                  if (m) {
                    inspect(undefined);
                    dismiss();
                    data.setDetailModel(m);
                  }
                }}
              >
                查看已有记录
              </button>
            ) : (
              <>
                <div className={s.row}>
                  <button disabled={!!progress} onClick={() => void add([item.id])}>
                    {progress || (state.plans[item.id]?.pre ? "到货入柜" : "已拥有 · 入柜")}
                  </button>
                  <button
                    onClick={() =>
                      save({
                        virtual: state.virtual.includes(item.id)
                          ? state.virtual.filter((k) => k !== item.id)
                          : [...state.virtual, item.id],
                      })
                    }
                  >
                    {state.virtual.includes(item.id) ? "移出虚拟收藏" : "加入虚拟收藏"}
                  </button>
                </div>
                <h3>心愿单</h3>
                <ChoiceMenu
                  label="优先级"
                  options={rank}
                  value={plan.rank}
                  onChange={(rank) => edit({ ...plan, rank })}
                />
                <TextField
                  numeric
                  label="预计购入价"
                  value={plan.budget}
                  set={(budget) => edit({ ...plan, budget })}
                />
                <div className={s.row}>
                  <button aria-pressed={plan.pre} onClick={() => edit({ ...plan, pre: !plan.pre })}>
                    {plan.pre ? "✓ " : ""}已预订
                  </button>
                  {state.plans[item.id] && (
                    <button
                      onClick={() => {
                        const plans = { ...state.plans };
                        delete plans[item.id];
                        save({ plans });
                        inspect(undefined);
                      }}
                    >
                      移出心愿单
                    </button>
                  )}
                  <button
                    onClick={() => {
                      save({ plans: { ...state.plans, [item.id]: plan } });
                      inspect(undefined);
                      show("心愿已保存");
                    }}
                  >
                    保存心愿
                  </button>
                </div>
              </>
            )}
          </div>
        </Sheet>
      )}
    </>
  );
}
