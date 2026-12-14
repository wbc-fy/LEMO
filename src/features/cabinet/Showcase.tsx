"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { IconClose, IconChevronLeft, IconChevronRight, IconArrowDown } from "@/components/ui/Icons";
import type { OwnedModel } from "@/lib/types";
import { defaults, paint, preset, remember, type Print, type Settings } from "./poster";
import styles from "./showcase.module.css";
import { gradePhoto, themes } from "./photoGrade";

function ThemePreview({ theme, sample }: { theme: number; sample?: HTMLCanvasElement }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current?.getContext("2d");
    if (!c || !sample) return;
    c.clearRect(0, 0, sample.width, sample.height);
    c.drawImage(sample, 0, 0);
    const frame = c.getImageData(0, 0, sample.width, sample.height);
    gradePhoto(frame.data, theme);
    c.putImageData(frame, 0, 0);
  }, [theme, sample]);
  return <canvas aria-hidden="true" ref={ref} width={180} height={120} />;
}

interface Props {
  items: Print[];
  author: string;
  preview?: boolean;
  onClose?: () => void;
  onChange?: (s: Settings) => void;
  save?: (id: string, s: Settings) => boolean;
}

export function CabinetStage({
  models,
  author,
  own,
  onClose,
}: {
  models: OwnedModel[];
  author: string;
  own: boolean;
  onClose: () => void;
}) {
  const items = useMemo(
    () =>
      models.flatMap((m) => {
        const src = m.cover.url || m.photos?.[0]?.url;
        return src ? [{ src, id: m.id, title: m.modelName, preset: own ? preset(m) : defaults }] : [];
      }),
    [models, own],
  );
  if (!items.length) return null;
  return (
    <Showcase
      onClose={onClose}
      items={items}
      author={author}
      save={
        own
          ? (id, s) => {
              const m = models.find((m) => m.id === id);
              return !!m && remember(m, s);
            }
          : undefined
      }
    />
  );
}

export function Showcase({ items, author, preview, onChange, onClose, save }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [selected, select] = useState("");
  const [notice, setNotice] = useState("");
  const [edits, setEdits] = useState<Record<string, Settings>>({});
  const [editing, setEditing] = useState(false);
  const rail = useRef<HTMLDivElement>(null);
  const [result, setResult] = useState<Awaited<ReturnType<typeof paint>>>();
  const [error, setError] = useState("");
  const index = Math.max(
    0,
    items.findIndex((item) => item.id === selected),
  );
  const current = items[index];
  const key = current?.id;
  useEffect(() => {
    setNotice("");
    setEditing(false);
    const active = rail.current?.querySelector("button[aria-pressed=true]");
    if (active instanceof HTMLElement && rail.current) {
      rail.current.scrollLeft = active.offsetLeft - (rail.current.clientWidth - active.offsetWidth) / 2;
    }
  }, [key]);
  const settings = edits[key] ?? current?.preset ?? defaults;
  const theme = settings.theme;
  function update(next: Partial<Settings>) {
    setNotice("");
    onChange?.({ ...settings, ...next });
    setEdits((prev) => ({ ...prev, [key]: { ...settings, ...next } }));
  }

  useEffect(() => {
    const target = canvas.current;
    if (!target || !current) return;
    const controller = new AbortController();
    setResult(undefined);
    setError("");
    // 在离屏画布生成，避免切换时旧请求覆盖新作品。
    const buffer = document.createElement("canvas");
    const timer = window.setTimeout(
      () => {
        void paint(buffer, current, author, settings, controller.signal)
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
  }, [current, settings, author, preview]);

  function download() {
    setError("");
    canvas.current?.toBlob((blob) => {
      if (!blob) {
        setError("导出失败，请重试");
        return;
      }
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = "LEMO-藏品.png";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    });
  }
  if (!current) return null;
  return (
    <section className={styles.stage} aria-label="藏品展台" data-preview={!!preview}>
      <div className={styles.bar}>
        {onClose && (
          <button type="button" aria-label="返回展柜" onClick={onClose}>
            <IconClose size={22} />
          </button>
        )}
        <strong>海报工坊</strong>
        <button className={styles.export} type="button" disabled={!result} onClick={download}>
          <IconArrowDown size={16} />
          导出海报
        </button>
      </div>
      <div className={styles.workspace}>
        <div className={styles.art}>
          <canvas
            ref={canvas}
            aria-label={current.title}
            aria-busy={!result && !error}
            style={{ opacity: error && !result ? 0 : 1, cursor: editing ? "crosshair" : "default" }}
            onClick={(e) => {
              if (!result || !editing) return;
              const b = e.currentTarget.getBoundingClientRect();
              const r = result.rect;
              const x = (((e.clientX - b.left) * e.currentTarget.width) / b.width - r.x) / r.width;
              const y = (((e.clientY - b.top) * e.currentTarget.height) / b.height - r.y) / r.height;
              if (x >= 0 && x < 1 && y >= 0 && y < 1 && settings.cuts.length < 16)
                update({ cuts: [...settings.cuts, [x, y]] });
            }}
          />
          {error && !result && <span role="alert">{error}</span>}
        </div>
        {items.length > 1 && (
          <div className={styles.strip}>
            <button
              type="button"
              aria-label="上一件"
              onClick={() => select(items[(index + items.length - 1) % items.length].id)}
            >
              <IconChevronLeft size={20} />
            </button>
            <div ref={rail} className={styles.rail}>
              {items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-label={"选择 " + item.title}
                  aria-pressed={item === current}
                  onClick={() => select(item.id)}
                >
                  <img alt="" src={item.src} loading="lazy" />
                </button>
              ))}
            </div>
            <button
              type="button"
              aria-label="下一件"
              onClick={() => select(items[(index + 1) % items.length].id)}
            >
              <IconChevronRight size={20} />
            </button>
          </div>
        )}
      </div>
      <div className={styles.panel}>
        <div className={styles.label}>
          <strong>照片风格</strong>
          <small>4:5　·　1440 × 1800</small>
        </div>
        <div className={styles.themes}>
          {themes.map(({ name, bg }, i) => (
            <button type="button" key={name} aria-pressed={theme === i} onClick={() => update({ theme: i })}>
              <span style={{ backgroundColor: bg }}>
                <ThemePreview theme={i} sample={result?.sample} />
              </span>
              {name}
            </button>
          ))}
        </div>
        <div className={styles.tools}>
          {editing ? (
            <>
              <button
                type="button"
                disabled={!settings.cuts.length}
                onClick={() => update({ cuts: settings.cuts.slice(0, -1) })}
              >
                撤销
              </button>
              <button type="button" onClick={() => update({ original: true, cuts: [] })}>
                还原
              </button>
              <button type="button" aria-pressed="true" onClick={() => setEditing(false)}>
                完成修整
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                aria-pressed={settings.original && !settings.cuts.length}
                onClick={() => update({ original: true, cuts: [] })}
              >
                保留背景
              </button>
              <button
                type="button"
                aria-pressed={!settings.original && !settings.cuts.length}
                onClick={() => update({ original: false, cuts: [] })}
              >
                自动去底
              </button>
              <button type="button" aria-pressed={!!settings.cuts.length} onClick={() => setEditing(true)}>
                修整背景
              </button>
            </>
          )}
        </div>
        <small className={styles.feedback} role="status" aria-atomic="true">
          {error ? (result ? error : "") : editing ? `点选同色区域清除背景　${settings.cuts.length} / 16`
            : !result ? "正在布展…"
            : !settings.original && result.framed ? "已保留原背景，可手动修整"
            : settings.cuts.length ? `已修整 ${settings.cuts.length} 处`
            : settings.original ? "保留原图背景" : "已自动去底"}
        </small>
        {save && (
          <button
            className={styles.save}
            type="button"
            onClick={() => setNotice(save(current.id, settings) ? "展台已保存在本机" : "本机存储不可用")}
          >
            {notice || "记住此展台"}
          </button>
        )}
        {preview && <small>仅在本机预览和导出。保存入库会按现有展柜规则上传所选照片，原照可能公开。</small>}
      </div>
    </section>
  );
}
