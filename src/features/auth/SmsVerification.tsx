"use client";

import { useEffect, useState } from "react";
import Button from "@/components/ui/Button";
import Turnstile from "@/components/ui/Turnstile";
import { pb } from "@/lib/pocketbase";
import { authErrorMessage } from "./authFlow";

export type SmsInput = { smsPhone: string; smsCode: string };
type Props = { token: string; reset: () => void; change: (v?: SmsInput) => void };

export function SmsVerification({ register }: { register?: Props }) {
  const [status, setStatus] = useState<{ enabled: boolean; bound: boolean }>();
  const [token, setToken] = useState("");
  const [round, setRound] = useState(0);
  const [smsPhone, phone] = useState("");
  const [smsCode, code] = useState("");
  const [sent, setSent] = useState(false);
  const [seconds, wait] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const change = register?.change;
  useEffect(() => {
    let active = true;
    pb().send<{ enabled: boolean; bound: boolean }>("/api/lemo/sms/status", { method: "GET", requestKey: null })
      .then(value => {
        if (!active) return;
        setStatus(value);
        if (value.enabled) change?.({ smsPhone: "", smsCode: "" });
      })
      .catch(() => { if (active) setError("未能读取手机号验证设置，请刷新重试"); });
    return () => { active = false; };
  }, [change]);
  useEffect(() => {
    if (seconds <= 0) return;
    const timer = setTimeout(() => wait(seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [seconds]);

  if (!status?.enabled) return error ? <p role="alert">{error}</p> : null;
  if (status.bound && !register) return <p className="lm-meta">手机号已验证</p>;
  async function submit(bind: boolean) {
    if (busy) return;
    const turnstileToken = register?.token ?? token;
    if (!bind && !turnstileToken) return setError("请先完成人机验证");
    setBusy(true);
    setError("");
    try {
      if (bind) {
        await pb().send("/api/lemo/sms/bind", { method: "POST", body: { smsPhone, smsCode } });
        phone(""); code(""); setStatus({ enabled: true, bound: true });
      } else {
        await pb().send("/api/lemo/sms/send", { method: "POST", body: { smsPhone, turnstileToken, bindAccount: !register } });
        wait(60); setSent(true); code(""); register?.change({ smsPhone, smsCode: "" });
      }
    } catch (err) {
      setError(authErrorMessage(err, "请检查手机号和验证码后重试"));
    } finally {
      if (!bind) {
        register?.reset();
        setToken(""); setRound(n => n + 1);
      }
      setBusy(false);
    }
  }
  return <div className="lm-auth__field">
    <label className="lm-field__label" htmlFor="sms-phone">中国大陆手机号</label>
    <p className="lm-meta">{register ? "新用户注册需要验证手机号。" : "自愿绑定，不影响现有功能。"}阿里云负责发送和校验，乐模加密保存号码和核验时间，不公开号码。</p>
    <input id="sms-phone" className="lm-input" type="tel" inputMode="numeric" autoComplete="tel-national"
      value={smsPhone} maxLength={11} disabled={busy} required={!!register} placeholder="11 位手机号" onChange={e => {
        phone(e.target.value.replace(/\D/g, "")); code(""); setSent(false); register?.change({ smsPhone: "", smsCode: "" });
      }} />
    {!register && <Turnstile onToken={setToken} resetKey={round} />}
    <Button type="button" variant="soft" loading={busy} disabled={seconds > 0 || !/^1[3-9]\d{9}$/.test(smsPhone)}
      onClick={() => void submit(false)}>{seconds ? seconds + " 秒后重发" : "获取短信验证码"}</Button>
    {sent && <>
      <label className="lm-field__label" htmlFor="sms-code">短信验证码（5 分钟内有效）</label>
      <input id="sms-code" className="lm-input" inputMode="numeric" autoComplete="one-time-code"
        value={smsCode} maxLength={6} disabled={busy} required={!!register} placeholder="6 位数字" onChange={e => {
          const value = e.target.value.replace(/\D/g, "");
          code(value); register?.change({ smsPhone, smsCode: value });
        }} />
      {!register && <Button type="button" disabled={busy || smsCode.length !== 6} onClick={() => void submit(true)}>确认绑定</Button>}
    </>}
    {error && <span role="alert" className="lm-field__error">{error}</span>}
  </div>;
}
