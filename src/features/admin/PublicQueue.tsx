import { businessApi } from "@/lib/edition/business";
import { sharedAccount } from "@/lib/api/core/site-routing";
import { resolvePicture } from "@/lib/api/privatePictures";
import { useEffect, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import { confirmAction } from "@/components/ui/ActionDialog";
import { pb, toolPb, toolToken, toolUserId, sessionUserId } from "@/lib/pocketbase";
import { publicQueue, type PublicEntry as Entry, type PublicPage as Page } from "@/lib/api/admin/patrol";
import { MediaReview } from "./MediaReview";
import { errText } from "./shared";

const labels: Record<string, string> = {
  users: "公开资料",
  comments: "评论、回复及留言",
  collection_sets: "公开收藏集",
  shops: "店铺",
  owned_models: "展柜藏品",
  virtual_collectibles: "虚拟藏品",
  owned_albums: "公开图集",
  cabinet_journals: "展柜公开资料",
  cabinet_stages: "个人展台",
  mod_part_kits: "改件适配",
  owned_model_parts: "藏品改件",
};
function projection(row: Entry) {
  const images: string[] = [];
  const text = JSON.stringify(
    row.data,
    (key, v) => {
      if (typeof v !== "string") return v;
      if (/^data:image\/(jpeg|png|webp|gif|avif);base64,/i.test(v)) {
        images.push(v);
        return "图片 " + images.length;
      }
      if (/^[\[{]/.test(v) && ["blocks", "items", "showcase", "avatarStyle"].includes(key)) {
        try {
          const parsed = JSON.parse(v);
          // 限制不可信嵌套内容的展开深度。
          const stack: unknown[] = [parsed];
          for (let depth = 0; stack.length; depth++) {
            if (depth > 24) return v;
            for (const item of stack.splice(0)) {
              if (item && typeof item === "object") {
                for (const value of Object.values(item)) stack.push(value);
              }
            }
          }
          return parsed;
        } catch {
          return v;
        }
      }
      return v;
    },
    2,
  );
  return { images, text };
}
function EntryView({ row, done }: { row: Entry; done: () => void }) {
  const [loaded, mark] = useState<number[]>([]);
  const [remote, show] = useState<string[]>([]);
  const [error, fail] = useState("");
  const { images, text } = projection(row);
  const ids = row.cloud.split(",").filter(Boolean);
  const title = labels[row.kind];
  const pending = useRef<AbortController | null>(null);
  useEffect(() => {
    function invalidate() {
      pending.current?.abort();
      show([]);
      mark([]);
    }
    const off = sharedAccount ? toolPb().authStore.onChange(invalidate) : undefined;
    return () => { off?.(); pending.current?.abort(); };
  }, []);
  async function preview() {
    const site = sharedAccount ? sessionUserId() : null;
    const owner = sharedAccount ? toolUserId() : null;
    const token = sharedAccount ? toolToken() : null;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    const current = () => !controller.signal.aborted && (!sharedAccount || (!!site && !!owner && !!token &&
      sessionUserId() === site && toolUserId() === owner && toolToken() === token));
    if (!(await confirmAction("核对云端图片", "读取图片可能产生存储流量费用。是否继续？"))) return;
    if (!current()) return;
    fail("");
    try {
      if (sharedAccount) {
        // 展柜待审图片由国内工具端判权，站点的管理员身份不能替代工具端权限。
        const flags = await toolPb().send<{ ok: boolean; isAdmin: boolean; isBanned: boolean }>("/api/lemo/self-flags", {
          method: "GET", cache: "no-store", requestKey: null, signal: controller.signal,
        });
        if (!current() || flags.ok !== true || flags.isAdmin !== true || flags.isBanned !== false) throw Error();
      }
      const urls = await Promise.all(
        ids.map(async (value) => {
          const id = value.slice(0, 28);
          if (!/^[a-zA-Z0-9]{28}$/.test(id)) throw Error();
          if (sharedAccount) {
            if (!current()) throw Error();
            return resolvePicture("/api/cabinet/photos?id=" + id + "&edge=2560#lemo-review", controller.signal);
          }
          const res = await fetch(businessApi("/api/cabinet/photos?preview=1&edge=2560&id=" + id), {
            headers: { Authorization: pb().authStore.token },
            cache: "no-store",
            redirect: "error",
          });
          if (!res.ok) throw Error();
          const url = new URL((await res.json()).url);
          if (url.protocol !== "https:") throw Error();
          return url.href;
        }),
      );
      if (current()) show(urls);
    } catch {
      if (current()) fail("云端图片读取失败，请刷新或退回");
    }
  }
  return (
    <article className="lm-card lm-card--pad lm-col" style={{ gap: 8, minWidth: 0 }}>
      <strong>
        {title} · {row.id}
      </strong>
      <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", font: "inherit", margin: 0 }}>
        {text}
      </pre>
      {ids.length > 0 && !remote.length && (
        <Button variant="soft" onClick={() => void preview()}>
          核对云端图片（{ids.length}）
        </Button>
      )}
      {images.concat(remote).map((src, i) => (
        <img
          key={i}
          src={src}
          referrerPolicy="no-referrer"
          alt={"待审核图片 " + (i + 1)}
          style={{ maxWidth: "100%" }}
          onLoad={() => mark((prev) => (prev.includes(i) ? prev : [...prev, i]))}
          onError={() => fail("图片无法核验，请退回")}
        />
      ))}
      {error && <p role="alert">{error}</p>}
      <MediaReview
        {...row}
        blocked={!!error || loaded.length !== ids.length + images.length}
        title={title}
        done={done}
      />
    </article>
  );
}
export function PublicQueue({ onChange }: { onChange: () => void }) {
  const [page, set] = useState<Page>();
  const [busy, lock] = useState(false);
  const [error, fail] = useState("");
  async function load(cursor = "") {
    lock(true);
    fail("");
    try {
      set(await publicQueue(cursor));
    } catch (e) {
      fail(errText(e));
    } finally {
      lock(false);
    }
  }
  return (
    <>
      <Button variant="soft" disabled={busy} onClick={() => void load()}>
        查看待审评论、资料与展柜
      </Button>
      {error && <p role="alert">{error}</p>}
      {page && (
        <>
          <p className="lm-meta">
            按提交时间审核，含回复、留言、图集与店铺。请核对内容和图片，不要直接打开陌生外链。
          </p>
          {!page.items.length && <span>本页暂无待审内容</span>}
          {page.items.map((item) => (
            <EntryView
              row={item}
              key={item.id + item.updated}
              done={() => {
                void load();
                onChange();
              }}
            />
          ))}
          {page.cursor && (
            <Button disabled={busy} variant="soft" onClick={() => void load(page.cursor)}>
              下一批待审内容
            </Button>
          )}
        </>
      )}
    </>
  );
}
