"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type ComponentProps, type RefObject } from "react";
import { IconSmile } from "./Icons";
import { useToast } from "./Toast";
import { stickerToken, XiaoleSticker, xiaoleStickers } from "./XiaoleSticker";

const quickEmojis = ["😋", "😂", "😢", "😭", "😘", "🥰", "🐶"];
const tokens = xiaoleStickers.map(stickerToken);

// 只在确认轻触后操作。长按结束时部分 WebView 仍会合成 click，保留键盘和读屏激活。
function TapButton({ onClick, ...props }: ComponentProps<"button">) {
  const touch = useRef<number | null>(null);
  return <button {...props} type="button"
    onPointerDown={e => { touch.current = e.pointerType === "touch" ? e.timeStamp : null; }}
    onPointerCancel={() => { touch.current = null; }}
    onClick={e => {
      const start = touch.current;
      touch.current = null;
      if (e.detail && start !== null && e.timeStamp - start >= 500) return;
      onClick?.(e);
    }}
  />;
}

/** 在原有受控文本框内替换选区，字数、草稿、审核和重试均沿用各自的发送通道。 */
export function useStickerPicker(
  input: RefObject<HTMLTextAreaElement | null>,
  change: (value: string) => void,
  disabled: boolean,
) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const toast = useToast();
  const close = () => setOpen(false);

  useEffect(() => {
    if (!open) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      event.stopPropagation();
      close();
      trigger.current?.focus({ preventScroll: true });
    };
    const outside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (panel.current?.contains(target) || trigger.current?.contains(target) || input.current === target) return;
      close();
    };
    window.addEventListener("keydown", escape, true);
    document.addEventListener("click", outside);
    return () => {
      window.removeEventListener("keydown", escape, true);
      document.removeEventListener("click", outside);
    };
  }, [open, input]);

  // 输入框随回复栏挂载、切换草稿。原生 beforeinput 同时识别软键盘和实体键盘的删除。
  useLayoutEffect(() => {
    const field = input.current;
    if (!field || disabled) return;
    const remove = (event: InputEvent) => {
      const at = field.selectionStart;
      if (!event.cancelable || event.isComposing || at !== field.selectionEnd) return;
      const backward = event.inputType === "deleteContentBackward";
      if (!backward && event.inputType !== "deleteContentForward") return;
      const token = tokens.find(t => backward ? field.value.endsWith(t, at) : field.value.startsWith(t, at));
      if (!token) return;
      event.preventDefault();
      const start = backward ? at - token.length : at;
      field.setRangeText("", start, start + token.length, "start");
      change(field.value);
    };
    field.addEventListener("beforeinput", remove);
    return () => field.removeEventListener("beforeinput", remove);
  });

  function insert(value: string) {
    const field = input.current;
    if (!field || disabled || field.disabled || field.readOnly) return;
    const length = field.value.length - (field.selectionEnd - field.selectionStart) + value.length;
    if (field.maxLength >= 0 && length > field.maxLength) {
      toast.show("字数已达上限，请先删减内容", "error");
      return;
    }
    const caret = field.selectionStart + value.length;
    field.setRangeText(value);
    field.setSelectionRange(caret, caret);
    change(field.value);
    // 触屏连续选表情时不反复弹键盘。
    if (value === "@" || !window.matchMedia("(pointer: coarse)").matches) field.focus({ preventScroll: true });
  }

  return {
    open, close, insert,
    button: (
      <TapButton ref={trigger} className="lm-icon-btn lm-sticker-toggle" disabled={disabled}
        aria-label="表情" aria-expanded={open} aria-controls={open ? id : undefined}
        onClick={event => {
          setOpen(!open);
          if (!open && !event.detail) requestAnimationFrame(() => panel.current?.querySelector("button")?.focus());
        }}>
        <IconSmile size={22} aria-hidden />
      </TapButton>
    ),
    panel: open && (
      <div className="lm-sticker-picker" ref={panel} id={id} role="group" aria-label="表情面板">
        <StickerGrid disabled={disabled} onPick={insert} />
        <div className="lm-sticker-picker__quick" role="group" aria-label="快捷表情">
          {quickEmojis.map(emoji => (
            <TapButton key={emoji} disabled={disabled} onClick={() => insert(emoji)}>{emoji}</TapButton>
          ))}
        </div>
      </div>
    ),
  };
}

export function StickerGrid({ disabled, onPick, mine }: {
  disabled?: boolean;
  onPick: (token: string) => void;
  mine?: Record<string, boolean>;
}) {
  return (
    <div className="lm-sticker-picker__grid" role="group" aria-label="小乐表情">
      {xiaoleStickers.map(item => {
        const token = stickerToken(item);
        return (
          <TapButton key={token} aria-label={"小乐·" + item[0]} disabled={disabled}
            aria-pressed={mine ? Boolean(mine[token]) : undefined} onClick={() => onPick(token)}>
            <XiaoleSticker item={item} />
          </TapButton>
        );
      })}
    </div>
  );
}
