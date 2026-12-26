"use client";

import { useEffect, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import Turnstile from "@/components/ui/Turnstile";
import Sheet from "@/components/ui/Sheet";
import PhoneRecovery from "./PhoneRecovery";
import { pb } from "@/lib/pocketbase";
import { authErrorMessage } from "./authFlow";

export type SmsInput = { smsPhone: string; smsCode: string };
type Props = { ageBand?: string; token: string; reset: () => void; change: (v?: SmsInput) => void };

export function SmsVerification({ register, account, resetOnly }: {
  register?: Props;
  account?: { id: string; handle: string };
  resetOnly?: boolean;
}) {
  const [resetting, show] = useState(false);
  const [status, setStatus] = useState<{ enabled: boolean; bound: boolean }>();
  const [token, setToken] = useState("");
  const [round, setRound] = useState(0);
  const [smsPhone, phone] = useState("");
  const [password, setPassword] = useState("");
  const [smsCode, code] = useState("");
  const [sentBy, setSentBy] = useState("");
  const [seconds, wait] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const change = register?.change;
  // 撤回同意或离开页面时，旧请求不能回填手机号或重置下一轮人机验证。
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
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
  if (status.bound && !register) {
    if (!account) return <p className="lm-meta">手机号已验证</p>;
    return <>
      <Button type="button" variant="soft" aria-haspopup="dialog" onClick={() => show(true)}>用短信设置密码</Button>
      {resetting && <Sheet open title="设置密码" className="lm-age-sheet" onClose={() => show(false)}>
        <PhoneRecovery account={account} onClose={() => show(false)} />
      </Sheet>}
    </>;
  }
  if (resetOnly) return null;
  async function submit(bind: boolean) {
    if (busy) return;
    const turnstileToken = register?.token ?? token;
    if (!bind && !turnstileToken) return setError("请先完成人机验证");
    const controller = new AbortController();
    pending.current = controller;
    const signal = controller.signal;
    setBusy(true);
    setError("");
    try {
      if (bind) {
        await pb().send("/api/lemo/sms/bind", { method: "POST", signal, requestKey: null, body: { smsPhone, smsCode, password } });
        if (signal.aborted) return;
        setPassword(""); phone(""); code(""); setStatus({ enabled: true, bound: true });
      } else {
        setSentBy(""); code(""); register?.change({ smsPhone, smsCode: "" });
        const result = await pb().send<{ ok: boolean; signName: string }>("/api/lemo/sms/send", { method: "POST", signal, requestKey: null, body: { smsPhone, turnstileToken, bindAccount: !register, ageBand: register?.ageBand } });
        if (signal.aborted) return;
        if (!result.ok || !result.signName) return setError("未确认短信发送成功，请稍后重试");
        wait(60); setSentBy(result.signName);
      }
    } catch (err) {
      if (!signal.aborted) setError(authErrorMessage(err, "请检查手机号和验证码后重试"));
    } finally {
      if (!signal.aborted && !bind) {
        register?.reset();
        setToken(""); setRound(n => n + 1);
      }
      if (!signal.aborted) setBusy(false);
    }
  }
  return <div className="lm-auth__field">
    <label className="lm-field__label" htmlFor="sms-phone">中国大陆手机号</label>
    <p className="lm-meta">{register ? "新用户注册需要验证手机号。" : "发布、评论、点赞和私信需要绑定，绑定后也可用手机号找回密码。"}阿里云负责发送和校验，乐模加密保存号码和核验时间，不公开号码。</p>
    <input id="sms-phone" className="lm-input" type="tel" inputMode="numeric" autoComplete="tel-national"
      value={smsPhone} maxLength={11} disabled={busy} required={!!register} placeholder="11 位手机号" onChange={e => {
        phone(e.target.value.replace(/\D/g, "")); code(""); setPassword(""); setSentBy(""); register?.change({ smsPhone: "", smsCode: "" });
      }} />
    {!register && <Turnstile onToken={setToken} resetKey={round} />}
    <Button type="button" variant="soft" loading={busy} disabled={seconds > 0 || !/^1[3-9]\d{9}$/.test(smsPhone)}
      onClick={() => void submit(false)}>{seconds ? seconds + " 秒后重发" : "获取短信验证码"}</Button>
    {sentBy && <>
      <p className="lm-meta" role="status">验证码已发送，请注意查收来自【{sentBy}】的短信。</p>
      <label className="lm-field__label" htmlFor="sms-code">短信验证码（5 分钟内有效）</label>
      <input id="sms-code" className="lm-input" inputMode="numeric" autoComplete="one-time-code"
        value={smsCode} maxLength={6} disabled={busy} required={!!register} placeholder="6 位数字" onChange={e => {
          const value = e.target.value.replace(/\D/g, "");
          code(value); register?.change({ smsPhone, smsCode: value });
        }} />
      {!register && <label className="lm-auth__field">当前密码
        <input className="lm-input" type="password" autoComplete="current-password" disabled={busy}
          value={password} onChange={e => setPassword(e.target.value)} />
      </label>}
      {!register && <Button type="button" disabled={busy || !password || smsCode.length !== 6} onClick={() => void submit(true)}>确认绑定</Button>}
    </>}
    {error && <span role="alert" className="lm-field__error">{error}</span>}
  </div>;
}
