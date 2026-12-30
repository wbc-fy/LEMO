import { pb, toolPb } from "@/lib/pocketbase";
import { sharedAccount } from "@/lib/api/core/site-routing";
import { useEffect, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import { confirmAction } from "@/components/ui/ActionDialog";
import { privatePicture } from "@/lib/api/privatePictures";
import { fetchModPlayUrl } from "@/lib/api/modparts/delivery";
import { decideMedia } from "@/lib/api/admin/patrol";
import { askReason, errText } from "./shared";

type Props = {
  kind: string;
  blocked?: boolean;
  id: string;
  updated?: string;
  title: string;
  files: string[];
  attachment?: string;
  processed?: boolean;
  done: () => void;
};
function Preview({ path, mark }: { path: string; mark: () => void }) {
  const [url, setUrl] = useState("");
  const [failed, fail] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    privatePicture(path, controller.signal)
      .then((url) => {
        if (!controller.signal.aborted) setUrl(url);
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(true);
      });
    return () => controller.abort();
  }, [path]);
  if (failed) return <span role="alert">图片无法核验，请刷新或退回</span>;
  // 私有预览只使用内存 URL，禁止优化服务代取。
  return url ? (
    <img
      src={url}
      alt="待审核原图"
      style={{ maxWidth: "100%", height: "auto" }}
      onLoad={mark}
      onError={() => fail(true)}
    />
  ) : (
    <span>读取图片中…</span>
  );
}
export function MediaReview({
  kind,
  id,
  updated,
  title,
  files,
  attachment,
  processed,
  done,
  blocked,
}: Props) {
  const [ready, set] = useState<string[]>([]);
  const [checked, check] = useState(false);
  const [busy, lock] = useState(false);
  const [error, fail] = useState("");
  const [expand, show] = useState(false);
  // 展开过的图片和附件确认仅属于发起审核时的两张票据。
  const review = useRef<AbortController | undefined>(undefined);
  const [expired, expire] = useState(false);
  useEffect(() => {
    const session = new AbortController();
    review.current = session;
    const close = () => {
      session.abort();
      expire(true);
      set([]);
      check(false);
    };
    const off = sharedAccount ? pb().authStore.onChange(close) : undefined;
    const stop = sharedAccount ? toolPb().authStore.onChange(close) : undefined;
    return () => { off?.(); stop?.(); session.abort(); };
  }, []);
  if (expired) return <span role="alert">账号已变化，请刷新后重新核验</span>;
  async function download(prefer: "processed" | "original") {
    const signal = review.current?.signal;
    if (!signal || signal.aborted) return;
    if (
      !(await confirmAction(
        "获取待审附件",
        "仅在隔离环境保存并检查，勿直接执行文件。下载可能产生存储流量费用。",
      ))
    )
      return;
    if (signal.aborted) return;
    lock(true);
    fail("");
    try {
      const result = await fetchModPlayUrl(id, prefer);
      if (!result.ok || result.link.kind !== prefer) throw new Error("无法获取对应版本，请刷新核对或退回");
      const url = new URL(result.link.url);
      if (url.protocol !== "https:") throw new Error("附件地址异常");
      const res = await fetch(url, {
        signal,
        credentials: "omit",
        cache: "no-store",
        redirect: "error",
        referrerPolicy: "no-referrer",
      });
      if (!res.ok) throw new Error();
      const blob = await res.blob();
      if (signal.aborted) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([blob], { type: "application/octet-stream" }));
      a.download =
        id +
        "-" +
        prefer +
        (prefer === "original" && attachment?.split(" / ")[0].endsWith(".stl") ? ".stl" : ".glb");
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    } catch {
      fail("获取失败，请刷新核对或退回，切勿盲目放行");
    } finally {
      lock(false);
    }
  }
  async function decide(action: "return" | "approve") {
    const signal = review.current?.signal;
    if (!signal || signal.aborted) return;
    const note =
      action === "return" ? await askReason("退回草稿", title) : "人工核对正文、图片及所附文件后放行";
    if (
      !note ||
      (action === "approve" &&
        !(await confirmAction("放行稿件", "确认已核验「" + title + "」的完整内容并允许公开？")))
    )
      return;
    lock(true);
    fail("");
    try {
      if (signal.aborted) return;
      await decideMedia({
        kind, id, updated, action, note,
        attachmentChecked: checked || (kind !== "mod_parts" && !blocked),
      });
      if (!signal.aborted) done();
    } catch (e) {
      fail(errText(e));
    } finally {
      lock(false);
    }
  }
  return (
    <div className="lm-col" style={{ gap: 8, overflowWrap: "anywhere" }}>
      {files.length > 0 && !expand && (
        <Button variant="soft" onClick={() => show(true)}>
          查看全部图片（{files.length}）
        </Button>
      )}
      {expand &&
        files.map((file) => (
          <Preview
            key={file}
            path={
              (kind === "owned_albums" ? "/api/lemo/patrol/album/" : "/api/files/" + kind + "/") +
              encodeURIComponent(id) +
              "/" +
              encodeURIComponent(file)
            }
            mark={() => set((old) => (old.includes(file) ? old : [...old, file]))}
          />
        ))}
      {attachment && (
        <div className="lm-flow-row">
          <Button size="sm" disabled={busy} variant="soft" onClick={() => void download("original")}>
            获取待审原件
          </Button>
          {processed && (
            <Button size="sm" disabled={busy} variant="soft" onClick={() => void download("processed")}>
              获取加工件
            </Button>
          )}
        </div>
      )}
      {attachment && (
        <label>
          模型附件 · {attachment}
          <br />
          <input type="checkbox" checked={checked} onChange={(e) => check(e.target.checked)} />{" "}
          已在隔离环境核对对应版本的模型文件及加工结果，无法核验请退回
        </label>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="lm-flow-row">
        <Button size="sm" variant="soft" disabled={busy} onClick={() => void decide("return")}>
          再退回
        </Button>
        <Button
          size="sm"
          variant="primary"
          disabled={
            busy || blocked || !updated || ready.length !== files.length || (!!attachment && !checked)
          }
          onClick={() => void decide("approve")}
        >
          放行
        </Button>
      </div>
    </div>
  );
}
