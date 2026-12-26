"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@/components/ui/Button";
import Policies from "@/components/ui/Policies";
import policies from "../../../mobile/www/policies.json";
import Turnstile from "@/components/ui/Turnstile";
import { loginByPhone, pb } from "@/lib/pocketbase";
import { authErrorMessage, safeReturnPath } from "./authFlow";

export default function PhoneEntry() {
  const router = useRouter();
  const [smsPhone, phone] = useState("");
  const [smsCode, code] = useState("");
  const [accepted, consent] = useState(false);
  const [token, challenge] = useState("");
  const [round, reset] = useState(0);
  const [seconds, wait] = useState(0);
  const [sender, sent] = useState("");
  const [busy, lock] = useState<"send" | "login">();
  const [error, fail] = useState("");
  const pending = useRef<AbortController | null>(null);
  const codeField = useRef<HTMLInputElement>(null);
  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    if (!seconds) return;
    const timer = setTimeout(() => wait(seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [seconds]);

  async function submit(action: "send" | "login") {
    if (pending.current) return;
    if (!accepted) return fail("请先阅读并同意隐私政策与用户协议");
    if (!/^1[3-9]\d{9}$/.test(smsPhone)) return fail("请输入 11 位手机号");
    if (action === "login" && smsCode.length !== 6) return fail("请输入 6 位验证码");
    if (action === "send" && seconds) return;
    if (action === "send" && process.env.NEXT_PUBLIC_TURNSTILE_SITEKEY && !token)
      return fail("请先完成人机验证");
    const controller = new AbortController();
    pending.current = controller;
    const signal = controller.signal;
    lock(action);
    fail("");
    try {
      if (action === "login") {
        await loginByPhone(smsPhone, smsCode, policies.revision, signal);
        if (!signal.aborted) router.replace(safeReturnPath(window.location.search));
      } else {
        sent("");
        code("");
        const result = await pb().send<{ ok: boolean; signName: string }>("/api/lemo/sms/phone-send", {
          method: "POST", requestKey: null, signal, redirect: "error",
          body: { acceptedRevision: policies.revision, smsPhone, turnstileToken: token },
        });
        if (signal.aborted) return;
        if (!result.ok || !result.signName) return fail("验证码发送失败，请重试");
        wait(60);
        sent(result.signName);
        codeField.current?.focus();
      }
    } catch (err) {
      if (!signal.aborted) fail(authErrorMessage(err, action === "login" ? "请检查手机号和验证码" : "验证码发送失败，请重试"));
    } finally {
      if (!signal.aborted) {
        if (action === "send") { challenge(""); reset(n => n + 1); }
        pending.current = null;
        lock(undefined);
      }
    }
  }

  return (
    <form className="lm-auth__form" noValidate onSubmit={e => { e.preventDefault(); void submit("login"); }}>
      <label className="lm-auth__field">
        <span className="lm-field__label">手机号</span>
        <input className="lm-input" id="sms-phone" type="tel" inputMode="numeric" autoComplete="tel-national"
          placeholder="中国大陆手机号" maxLength={11} readOnly={!!busy} enterKeyHint="next" value={smsPhone}
          onChange={e => { phone(e.target.value.replace(/\D/g, "")); code(""); sent(""); fail(""); }} />
      </label>
      <div className="lm-auth__field">
        <label htmlFor="sms-code" className="lm-field__label">短信验证码</label>
        <div className="lm-auth__code">
          <input className="lm-input" id="sms-code" ref={codeField} inputMode="numeric" autoComplete="one-time-code"
            placeholder="6 位验证码" maxLength={6} readOnly={busy === "login"} value={smsCode}
            onChange={e => { code(e.target.value.replace(/\D/g, "")); fail(""); }} />
          <Button type="button" variant="soft" loading={busy === "send"} disabled={!!busy || seconds > 0}
            onClick={() => void submit("send")}>{seconds ? seconds + " 秒后重发" : "获取验证码"}</Button>
        </div>
        {sender && <span className="lm-meta" role="status">已发送，请查收【{sender}】短信</span>}
      </div>
      <div className="lm-consent">
        <label><input type="checkbox" checked={accepted} disabled={busy === "login"} onChange={e => {
          consent(e.target.checked);
          pending.current?.abort();
          pending.current = null;
          lock(undefined);
          challenge("");
          sent("");
          code("");
          fail("");
        }} />我已阅读并同意</label>
        <Policies inline />
      </div>
      {accepted && !seconds && <Turnstile onToken={challenge} resetKey={round} />}
      {error && <span role="alert" className="lm-field__error">{error}</span>}
      <Button type="submit" block loading={busy === "login"} disabled={!!busy}>登录 / 注册</Button>
      <p className="lm-meta">首次验证自动注册，未满 14 周岁请勿注册。</p>
    </form>
  );
}
