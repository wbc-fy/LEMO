"use client";

import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { sessionUserId } from "@/lib/pocketbase";
import Button from "./Button";

const SmsVerification = lazy(() => import("@/features/auth/SmsVerification").then(m => ({ default: m.SmsVerification })));

type Options = {
  title: string;
  message: string;
  action: string;
  field?: "注册邮箱" | "处置原因";
};
type DialogOptions = Options & { bindPhone?: boolean };
type Request = DialogOptions & { finish: (value: string | null) => void };

// 打开的抽屉优先接管确认步骤，保留原表单，避免叠放两个模态窗口。
const presenters = new Set<(request: Request) => void>();
let pending: Request | null = null;

function ask(options: DialogOptions): Promise<string | null> {
  const show = Array.from(presenters).at(-1);
  if (!show || pending) return Promise.resolve(null);
  const url = location.href;
  const account = sessionUserId();
  return new Promise(resolve => {
    const request: Request = {
      ...options,
      finish(value) {
        if (pending !== request) return;
        pending = null;
        resolve(location.href === url && account === sessionUserId() ? value : null);
      },
    };
    pending = request;
    show(request);
  });
}

export function promptPhoneBinding(available: boolean) {
  return ask(available ? {
    title: "请先绑定手机号", action: "关闭", bindPhone: true,
    message: "发布和互动前需要验证手机号。绑定后请关闭此窗口，重新操作。",
  } : { title: "暂时无法核对绑定状态", action: "知道了", message: "请检查网络后重试。" });
}

export async function confirmAction(action: string, message: string) {
  return (await ask({ title: action + "？", action, message })) !== null;
}

export function requestText(options: Required<Options>) {
  return ask(options);
}

export function useDialogStep(enabled: boolean, path?: string | null) {
  const [step, setStep] = useState<Request | null>(null);
  useLayoutEffect(() => {
    if (!enabled) return;
    let active: Request | null = null;
    const show = (request: Request) => {
      active = request;
      const trigger = document.activeElement;
      setStep({
        ...request,
        finish(value) {
          if (active !== request) return;
          active = null;
          setStep(null);
          request.finish(value);
          if (trigger instanceof HTMLElement) requestAnimationFrame(() => trigger.focus({ preventScroll: true }));
        },
      });
    };
    presenters.add(show);
    return () => {
      presenters.delete(show);
      active?.finish(null);
      active = null;
      setStep(null);
    };
  }, [enabled, path]);
  return step;
}

export function ActionBody({ step }: { step: Request }) {
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const email = step.field === "注册邮箱";
  const invalid = email && !!text.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text.trim());
  const disabled = !!step.field && (!text.trim() || invalid);
  useEffect(() => { (input.current ?? form.current?.querySelector("button"))?.focus(); }, []);
  if (step.bindPhone) return <div>
    <p className="lm-confirm-copy">{step.message}</p>
    <Suspense fallback={<p role="status">正在加载验证…</p>}><SmsVerification /></Suspense>
    <div className="lm-confirm-actions">
      <Button type="button" variant="secondary" onClick={() => step.finish(null)}>关闭</Button>
    </div>
  </div>;
  return (
    <form ref={form} noValidate onSubmit={event => {
      event.preventDefault();
      event.stopPropagation();
      if (!disabled) step.finish(text.trim());
    }}>
      <p className="lm-confirm-copy">{step.message}</p>
      {step.field && (
        <label className="lm-field lm-confirm-field">
          <span className="lm-field__label">{step.field}</span>
          <input ref={input} className="lm-input" type={email ? "email" : "text"}
            autoComplete={email ? "email" : "off"} required aria-invalid={invalid}
            value={text} onChange={event => setText(event.target.value)} />
          {invalid && <span className="lm-field__error" role="alert">请填写完整的邮箱地址</span>}
        </label>
      )}
      <div className="lm-confirm-actions">
        <Button type="button" variant="secondary" onClick={() => step.finish(null)}>取消</Button>
        <Button type="submit" variant={email ? "primary" : "danger"} disabled={disabled}>{step.action}</Button>
      </div>
    </form>
  );
}
