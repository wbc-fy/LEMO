"use client";
import { useEffect, useRef, useState } from "react";
import { useToast } from "@/components/ui/Toast";
import Sheet from "@/components/ui/Sheet";
import {
  IconCabinet,
  IconImage,
  IconHeart,
  IconCheck,
} from "@/components/ui/Icons";
import { pb } from "@/lib/pocketbase";
import {
  MEMORY_LIMIT,
  imageLimit,
  readMemory,
  saveMemory,
} from "@/lib/agent/memory";

export type Attachments = { image?: string; cabinet?: { keyword: string } };

async function preparePhoto(file: File) {
  if (
    !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
    file.size > 12 * 1024 * 1024
  )
    throw Error();
  const source = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    const ratio = Math.min(1, 1440 / Math.max(source.width, source.height));
    canvas.width = Math.max(1, Math.round(source.width * ratio));
    canvas.height = Math.max(1, Math.round(source.height * ratio));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error();
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.85, 0.7, 0.5]) {
      const image = canvas.toDataURL("image/jpeg", quality);
      if (
        image.startsWith("data:image/jpeg;base64,") &&
        image.length <= imageLimit
      )
        return image;
    }
    throw Error();
  } finally {
    source.close();
  }
}

type Panel = "image" | "cabinet" | "memory";
type Props = {
  value: Attachments;
  change: (value: Attachments) => void;
  proposal: string;
  cancelProposal: () => void;
  accepted: () => void;
  disabled: boolean;
};

export default function PersonalTools({
  value,
  change,
  proposal,
  cancelProposal,
  accepted,
  disabled,
}: Props) {
  const { show } = useToast();
  const [panel, setPanel] = useState<Panel>();
  const [preview, setPreview] = useState("");
  const [keyword, setKeyword] = useState("");
  const [saved, setSaved] = useState<{ id: string; text: string } | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const sequence = useRef(0);
  const owner = pb().authStore.record?.id || "";
  const active = proposal ? "memory" : panel;
  const title = {
    image: "图片识别",
    cabinet: "读取我的展柜",
    memory: "长期偏好",
  } as const;
  const close = () => {
    sequence.current++;
    setPanel(undefined);
    setError("");
    setBusy(false);
    setConfirmClear(false);
    setPreview("");
    cancelProposal();
  };
  useEffect(() => {
    if (active !== "memory") return;
    let live = true;
    setBusy(true);
    setError("");
    setSaved(null);
    setDraft("");
    readMemory(pb(), owner)
      .then((row) => {
        if (!live) return;
        setSaved(row);
        setDraft([row?.text, proposal].filter(Boolean).join("\n"));
      })
      .catch(() => {
        if (live) setError("没能读取偏好，请关闭后重试。");
      })
      .finally(() => {
        if (live) setBusy(false);
      });
    return () => {
      live = false;
    };
  }, [active, owner, proposal]);

  async function save(clear = false) {
    const id = ++sequence.current;
    setBusy(true);
    try {
      await saveMemory(pb(), owner, saved?.id, clear ? "" : draft);
      if (sequence.current !== id) return;
      show(clear ? "已清除长期偏好" : "已记住你的偏好");
      if (proposal && !clear) accepted();
      close();
    } catch {
      if (sequence.current === id) {
        setError("偏好保存失败，请关闭后重试。");
        setBusy(false);
      }
    }
  }

  async function choose(file: File) {
    const id = ++sequence.current;
    setBusy(true);
    setError("");
    try {
      const image = await preparePhoto(file);
      if (id === sequence.current) setPreview(image);
    } catch {
      if (id === sequence.current)
        setError("请选择 12 MB 以内的 JPG、PNG 或 WebP 照片。");
    } finally {
      if (id === sequence.current) setBusy(false);
    }
  }

  return (
    <>
      <div className="lm-agenttools" role="group" aria-label="小乐对话工具">
        <button
          type="button"
          disabled={disabled}
          aria-pressed={!!value.image}
          onClick={() => {
            setPreview(value.image || "");
            setPanel("image");
          }}
        >
          {value.image ? <IconCheck size={16} /> : <IconImage size={16} />}{" "}
          {value.image ? "已附图片" : "识图"}
        </button>
        <button
          type="button"
          disabled={disabled}
          aria-pressed={!!value.cabinet}
          onClick={() => {
            setKeyword(value.cabinet?.keyword || "");
            setPanel("cabinet");
          }}
        >
          {value.cabinet ? <IconCheck size={16} /> : <IconCabinet size={16} />}{" "}
          我的展柜
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => setPanel("memory")}
        >
          <IconHeart size={16} /> 偏好
        </button>
      </div>
      <Sheet open={!!active} title={title[active ?? "memory"]} onClose={close}>
        <div className="lm-agentpersonal">
          {active === "image" && (
            <>
              <p>
                拍清盒绘、品番或模型细节。发送时会将压缩图片交给 DeepSeek
                识别，聊天记录不保存图片。请避开人脸和私人信息。
              </p>
              <input
                ref={fileRef}
                type="file"
                hidden
                accept="image/jpeg,image/png,image/webp"
                aria-label="选择模型照片"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void choose(file);
                }}
              />
              <button
                className="lm-agentpersonal__photo"
                type="button"
                disabled={busy}
                onClick={() => fileRef.current?.click()}
              >
                {preview ? (
                  <img src={preview} alt="待识别模型" />
                ) : (
                  <IconImage size={32} />
                )}
                <span>
                  {busy ? "正在处理…" : preview ? "换一张" : "选择照片"}
                </span>
              </button>
              <div className="lm-agentpersonal__actions">
                {value.image && (
                  <button
                    className="lm-btn lm-btn--ghost"
                    type="button"
                    onClick={() => {
                      change({ ...value, image: undefined });
                      close();
                    }}
                  >
                    移除图片
                  </button>
                )}
                <button
                  className="lm-btn lm-btn--primary"
                  type="button"
                  disabled={!preview || busy}
                  onClick={() => {
                    change({ ...value, image: preview });
                    close();
                  }}
                >
                  附到本次提问
                </button>
              </div>
            </>
          )}
          {active === "cabinet" && (
            <>
              <p>
                仅这次提问向对话模型提供本人已同步的藏品名称、品牌和状态。实体最多取最近
                40 条，虚拟最多 20 条。不会提供照片、价格、备注或日志。
              </p>
              <label>
                筛选藏品（选填）
                <input
                  className="lm-input"
                  placeholder="输入型号或实体品牌"
                  value={keyword}
                  maxLength={40}
                  onChange={(e) => setKeyword(e.target.value)}
                />
              </label>
              <div className="lm-agentpersonal__actions">
                {value.cabinet && (
                  <button
                    type="button"
                    className="lm-btn lm-btn--ghost"
                    onClick={() => {
                      change({ ...value, cabinet: undefined });
                      close();
                    }}
                  >
                    取消读取
                  </button>
                )}
                <button
                  type="button"
                  className="lm-btn lm-btn--primary"
                  onClick={() => {
                    change({ ...value, cabinet: { keyword: keyword.trim() } });
                    close();
                  }}
                >
                  仅本次读取
                </button>
              </div>
            </>
          )}
          {active === "memory" && (
            <>
              <p>
                保存后按账号同步，小乐会在新旧对话中参考这些偏好。偏好会随提问提供给模型，也可能影响公开搜索词，请勿填写隐私信息。清除不会删除已有聊天。
              </p>
              <label>
                我的模玩偏好
                <textarea
                  className="lm-textarea"
                  rows={4}
                  placeholder="例如：我喜欢 MG 拼装，预算 300 元，刚开始学喷涂。"
                  value={draft}
                  maxLength={MEMORY_LIMIT}
                  disabled={busy}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    setConfirmClear(false);
                  }}
                />
              </label>
              <span>
                {draft.length} / {MEMORY_LIMIT}
                {draft.length > MEMORY_LIMIT && "，请精简后再保存"}
              </span>
              <div className="lm-agentpersonal__actions">
                {saved && (
                  <button
                    className="lm-btn lm-btn--ghost"
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      confirmClear ? void save(true) : setConfirmClear(true)
                    }
                  >
                    {confirmClear ? "确认清除" : "清除偏好"}
                  </button>
                )}
                <button
                  className="lm-btn lm-btn--primary"
                  type="button"
                  disabled={
                    busy ||
                    !!error ||
                    !draft.trim() ||
                    draft.length > MEMORY_LIMIT
                  }
                  onClick={() => void save()}
                >
                  保存偏好
                </button>
              </div>
            </>
          )}
          <div role="status">{error || (busy ? "处理中…" : "")}</div>
        </div>
      </Sheet>
    </>
  );
}
