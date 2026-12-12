"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { OwnedModel } from "@/lib/types";
import { defaults, paint, themes, preset, remember, type Print, type Settings } from "./poster";
import styles from "./showcase.module.css";

interface Props {
  items: Print[];
  author: string;
  preview?: boolean;
  onChange?: (s: Settings) => void;
  save?: (id: string, s: Settings) => boolean;
  add?: () => void;
}

export function CabinetStage({
  models,
  author,
  add,
}: {
  models: OwnedModel[];
  author: string;
  add?: () => void;
}) {
  const own = !!add;
  const items = useMemo(
    () =>
      models.flatMap((m) => {
        const src = m.cover.url || m.photos?.[0]?.url;
        return src ? [{ src, id: m.id, title: m.modelName, preset: own ? preset(m) : defaults }] : [];
      }),
    [models, own],
  );
  if (!items.length && !add) return null;
  return (
    <Showcase
      items={items}
      author={author}
      add={add}
      save={
        add
          ? (id, s) => {
              const m = models.find((m) => m.id === id);
              return !!m && remember(m, s);
            }
          : undefined
      }
    />
  );
}

export function Showcase({ items, author, add, preview, onChange, save }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [selected, select] = useState("");
  const [group, setGroup] = useState(false);
  const [notice, setNotice] = useState("");
  const [edits, setEdits] = useState<Record<string, Settings>>({});
  const [editing, setEditing] = useState(false);
  const [zoom, setZoom] = useState("");
  const [result, setResult] = useState<Awaited<ReturnType<typeof paint>>>();
  const [error, setError] = useState("");
  const index = Math.max(
    0,
    items.findIndex((item) => item.id === selected),
  );
  const current = items[index];
  const together = group && items.length > 1;
  const prints = useMemo(() => {
    if (!current) return [];
    return together ? [current, ...items.filter((item) => item !== current)] : [current];
  }, [items, current, together]);
  const key = together ? "group" : current?.id;
  useEffect(() => {
    setNotice("");
    setEditing(false);
  }, [key]);
  const settings = edits[key] ?? (together ? defaults : (current?.preset ?? defaults));
  const theme = settings.theme;
  function update(next: Partial<Settings>) {
    setNotice("");
    onChange?.({ ...settings, ...next });
    setEdits((prev) => ({ ...prev, [key]: { ...settings, ...next } }));
  }

  useEffect(() => {
    const target = canvas.current;
    if (!target || !prints.length) return;
    const controller = new AbortController();
    setResult(undefined);
    setError("");
    // 在离屏画布生成，避免切换时旧请求覆盖新作品。
    const buffer = document.createElement("canvas");
    const timer = window.setTimeout(
      () => {
        void paint(buffer, prints, author, { ...settings, theme }, controller.signal)
          .then((info) => {
            if (controller.signal.aborted) return;
            target.width = buffer.width;
            target.height = buffer.height;
            target.getContext("2d")!.drawImage(buffer, 0, 0);
            setResult(info);
          })
          .catch((e) => {
            if (!controller.signal.aborted) setError(e.message);
          });
      },
      preview ? 180 : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [prints, settings, theme, author, preview]);

  function download() {
    canvas.current?.toBlob((blob) => {
      if (!blob) {
        setError("导出失败，请重试");
        return;
      }
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = together ? "LEMO-全员集结.png" : "LEMO-藏品.png";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    });
  }
  if (!current)
    return (
      <section className={styles.empty}>
        <small>LEMO　/　STUDIO</small>
        <strong>让你的作品站上展台</strong>
        <span>选一张照片，先在本机试摆</span>
        <button type="button" onClick={add}>
          ＋ 拍照入柜
        </button>
      </section>
    );
  return (
    <section
      className={styles.stage}
      aria-label="藏品展台"
      data-wide={together ? "group" : preview ? "preview" : "single"}
    >
      <div className={styles.art} style={{ aspectRatio: together ? "3 / 2" : "4 / 5" }}>
        <canvas
          ref={canvas}
          aria-label={together ? "藏品合影" : current.title}
          className={result && !editing ? styles.reveal : undefined}
          style={{ opacity: result ? 1 : 0, cursor: editing ? "crosshair" : "default" }}
          onClick={(e) => {
            if (!result || !editing || together) return;
            const b = e.currentTarget.getBoundingClientRect();
            const r = result.rect;
            const x = (((e.clientX - b.left) * e.currentTarget.width) / b.width - r.x) / r.width;
            const y = (((e.clientY - b.top) * e.currentTarget.height) / b.height - r.y) / r.height;
            if (x >= 0 && x < 1 && y >= 0 && y < 1 && settings.cuts.length < 16)
              update({ cuts: [...settings.cuts, [x, y]] });
          }}
        />
        {!result && <span role="status">{error || "正在布展…"}</span>}
      </div>
      <div className={styles.panel}>
        {!preview && (
          <div className={styles.heading}>
            <small>LEMO　/　STUDIO</small>
            <strong>{together ? "全员集结" : current.title}</strong>
          </div>
        )}
        {!preview && (
          <div className={styles.row}>
            <button type="button" aria-pressed={!together} onClick={() => setGroup(false)}>
              单件展台
            </button>
            {items.length > 1 && (
              <button
                type="button"
                aria-pressed={together}
                onClick={() => {
                  setEditing(false);
                  setGroup(true);
                }}
              >
                全员集结 · {items.length}
              </button>
            )}
            {add && (
              <button type="button" onClick={add}>
                ＋ 入柜
              </button>
            )}
          </div>
        )}
        {items.length > 1 && (
          <div className={styles.row}>
            <button
              type="button"
              aria-label="上一件"
              onClick={() => select(items[(index + items.length - 1) % items.length].id)}
            >
              ‹
            </button>
            <select aria-label="主展藏品" value={current.id} onChange={(e) => select(e.target.value)}>
              {items.map((item, i) => (
                <option key={item.id} value={item.id}>
                  {i + 1} / {item.title}
                </option>
              ))}
            </select>
            <button
              type="button"
              aria-label="下一件"
              onClick={() => select(items[(index + 1) % items.length].id)}
            >
              ›
            </button>
          </div>
        )}
        <div className={styles.row}>
          {themes.map(([name, , color], i) => (
            <button
              type="button"
              key={name}
              aria-pressed={theme === i}
              onClick={() => update({ theme: i })}
            >
              <i style={{ background: color }} />
              {name}
            </button>
          ))}
        </div>
        <div className={styles.row}>
          <button
            type="button"
            onClick={() => {
              setEditing(false);
              update({ original: !settings.original, cuts: [] });
            }}
          >
            {settings.original ? "自动去底" : "用原照"}
          </button>
          {!together && (
            <button type="button" aria-pressed={editing} onClick={() => setEditing(!editing)}>
              {editing ? "完成修整" : "修整背景"}
            </button>
          )}
          {editing && !!settings.cuts.length && (
            <button type="button" onClick={() => update({ cuts: settings.cuts.slice(0, -1) })}>
              撤销
            </button>
          )}
          <button className={styles.export} type="button" disabled={!result} onClick={download}>
            导出海报
          </button>
        </div>
        <small aria-live="polite">
          {editing
            ? "点照片中要去掉的同色区域，最多 16 次。误删可撤销。"
            : together
              ? "仅含当前已加载的实体照片 · 已入画 " + (result?.drawn ?? 0) + " / " + items.length
              : result?.framed
                ? "原照展示中，可点「修整背景」手动去底。"
                : "纯色背景去底更准，细节缺失可切回原照。"}
        </small>
        {save && !together && (
          <button
            type="button"
            onClick={() => setNotice(save(current.id, settings) ? "展台已保存在本机" : "本机存储不可用")}
          >
            记住此展台
          </button>
        )}
        {notice && <small role="status">{notice}</small>}
        {preview && (
          <small>仅在本机预览和导出。保存入库会按现有展柜规则上传所选照片，原照可能公开。</small>
        )}
        {together && result && (
          <button type="button" onClick={() => setZoom(canvas.current?.toDataURL() ?? "")}>
            放大欣赏
          </button>
        )}
      </div>
      {zoom && result && (
        <dialog
          className={styles.zoom}
          ref={(d) => {
            if (d && !d.open) d.showModal();
          }}
          onClose={() => setZoom("")}
        >
          <button type="button" onClick={() => setZoom("")}>
            关闭
          </button>
          <div>
            <img alt="全员集结合影" src={zoom} />
          </div>
        </dialog>
      )}
    </section>
  );
}
