import { useEffect, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import { catalogAccess } from "@/lib/edition/access";
import { pb } from "@/lib/pocketbase";
import { discover } from "@/lib/api/kits/discover";
import { KitHit } from "./SearchResults";

async function compress(file: File) {
  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width * bitmap.height > 32_000_000) throw Error();
    const ratio = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
    canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error();
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob(
      blob => blob && blob.size <= 524288 ? resolve(blob) : reject(), "image/jpeg", 0.85));
  } finally {
    bitmap.close();
  }
}

export default function VisualSearch({ keyword }: { keyword?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [file, choose] = useState<File>();
  const [preview, setPreview] = useState<{ url: string; blob: Blob }>();
  const [failed, setFailed] = useState(false);
  const [submitted, submit] = useState(false);
  useEffect(() => {
    if (!file) return;
    let active = true;
    let url = "";
    compress(file).then(blob => {
      if (!active) return;
      url = URL.createObjectURL(blob);
      setPreview({ blob, url });
    }).catch(() => { if (active) setFailed(true); });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [file]);
  if (keyword) return keyword.length > 160 ? <p>描述请控制在 160 字以内。</p> : <Results source={keyword} />;
  return <>
    <p>选一张主体清晰的模型图。确认后只发送压缩图到乐模，用于本次匹配，不保存图片。</p>
    <Button type="button" variant="soft" block onClick={() => input.current?.click()}>
      {preview ? "换一张图" : "选择图片"}
    </Button>
    <input hidden ref={input} aria-label="选择模型图片" type="file" accept="image/jpeg,image/png,image/webp"
      onChange={event => {
        const next = event.target.files?.[0];
        if (!next) return;
        event.target.value = "";
        submit(false);
        setPreview(undefined);
        const valid = next.size <= 10 * 1024 * 1024 && ["image/jpeg", "image/png", "image/webp"].includes(next.type);
        setFailed(!valid);
        choose(valid ? next : undefined);
      }} />
    {failed ? <p role="alert">图片无法读取，请换一张 10 MB 以内的 JPG、PNG 或 WebP 图片。</p>
      : file && !preview && <p role="status">正在压缩图片…</p>}
    {preview && <>
      <img className="lm-search-discovery__preview" src={preview.url} alt="待匹配的模型图" />
      {submitted ? <Results source={preview.blob} />
        : <Button type="button" block onClick={() => submit(true)}>开始找模型</Button>}
    </>}
  </>;
}

function Results({ source }: { source: string | Blob }) {
  const [result, setResult] = useState<Awaited<ReturnType<typeof discover>>>();
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    setResult(undefined);
    setError("");
    const controller = new AbortController();
    const stop = catalogAccess.siteCatalog ? pb().authStore.onChange(() => {
      controller.abort();
      setResult(undefined);
      setError("登录状态已变化，请重新搜索");
    }) : undefined;
    const { signal } = controller;
    const timeout = setTimeout(() => {
      if (signal.aborted) return;
      controller.abort();
      setError("搜索超时，请重试");
    }, 20000);
    discover(source, signal).then(data => {
      if (!signal.aborted) setResult(data);
    }).catch((e: Error) => {
      if (!signal.aborted) setError(e.message || "搜索失败");
    }).finally(() => clearTimeout(timeout));
    return () => { stop?.(); controller.abort(); clearTimeout(timeout); };
  }, [source, attempt]);
  if (error) return <>
    <p role="alert">{error}</p>
    <Button type="button" variant="soft" block onClick={() => { setError(""); retry(attempt + 1); }}>重试</Button>
  </>;
  if (!result) return <p role="status">正在匹配公开模型档案…</p>;
  return <>
    {result.mode !== "text" && <p>{result.mode === "grid" ? "仅按构图与配色匹配" : "按外观相似度匹配"}，请核对具体型号和版本。</p>}
    {result.partial && <p role="status">部分型号暂时无法匹配，<Button variant="soft" onClick={() => retry(n=>n+1)}>重试</Button></p>}
    {!result.partial && !result.items.length && <p role="status">暂无相近模型，试试换一张图或减少描述条件。</p>}
    <div className="lm-search-page__kits">
      {result.items.map(({ kit, reasons }, i) => <KitHit key={kit.id} kit={kit} priority={i < 4} detail={reasons.join(" · ")} />)}
    </div>
  </>;
}
