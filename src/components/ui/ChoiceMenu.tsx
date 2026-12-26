"use client";

import { useRef, useState } from "react";
import { useBackLayer } from "./useBackLayer";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { IconCheck, IconChevronRight } from "./Icons";

type Choice = string | { value: string; label: string; count?: number };

interface Props {
  label: string;
  value: string;
  options: readonly Choice[];
  onChange: (value: string) => void;
  id?: string;
  errorId?: string;
  onBlur?: () => void;
  active?: boolean;
  compact?: boolean;
}

/** 抽屉内也使用同一套非模态单选菜单，不再叠加 Sheet。 */
export default function ChoiceMenu({ label, value, options, onChange, id, errorId, onBlur, active, compact }: Props) {
  const items: Exclude<Choice,string>[] = options.map(item => typeof item === "string" ? { value:item, label:item } : item);
  const current = items.find(item => item.value === value)?.label ?? value;
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const touch = useRef<{ id: number; x: number; y: number } | null>(null);
  useBackLayer(open, () => setOpen(false));
  return <Menu.Root modal={false} open={open} onOpenChange={setOpen}>
    <Menu.Trigger ref={trigger} id={id} type="button" className="lm-input lm-choice" data-active={active || undefined}
      onPointerDown={event => {
        // 跳过 Radix 的按下即展开。快速滑动后的首次轻触可能没有 click。
        if (event.pointerType !== "touch") return;
        event.preventDefault();
        touch.current = event.isPrimary ? { id: event.pointerId, x: event.clientX, y: event.clientY } : null;
      }}
      onPointerMove={event => {
        const start = touch.current;
        if (start?.id === event.pointerId && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8) {
          touch.current = null;
        }
      }}
      onPointerCancel={() => { touch.current = null; }}
      onPointerUp={event => {
        const start = touch.current;
        touch.current = null;
        if (start?.id === event.pointerId && Math.hypot(event.clientX - start.x, event.clientY - start.y) <= 8) {
          setOpen(value => !value);
        }
      }}
      aria-label={label + "，" + current} aria-invalid={!!errorId} aria-describedby={errorId} onBlur={onBlur}>
      <span className="lm-ellipsis-1">{compact && !value ? label : current}</span>
      <IconChevronRight size={16} />
    </Menu.Trigger>
    <Menu.Portal>
      <Menu.Content aria-label={label} className="lm-choice-menu" sideOffset={6} align="start" collisionPadding={12}
        onCloseAutoFocus={event => {
          // Radix 异步归还焦点。菜单已重开时，旧回调聚焦按钮会把新菜单当成失焦关闭。
          if (trigger.current?.getAttribute("aria-expanded") === "true") event.preventDefault();
        }}>
        <Menu.RadioGroup value={value} onValueChange={onChange}>
          {items.map(item => <Menu.RadioItem className="lm-choice-item" key={item.value} value={item.value}>
            {item.label}
            {item.count!==undefined && <small aria-hidden="true" className="lm-choice-count">{item.count} 款</small>}
            <Menu.ItemIndicator><IconCheck size={17} strokeWidth={2.4} /></Menu.ItemIndicator>
          </Menu.RadioItem>)}
        </Menu.RadioGroup>
      </Menu.Content>
    </Menu.Portal>
  </Menu.Root>;
}
