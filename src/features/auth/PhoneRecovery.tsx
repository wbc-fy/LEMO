"use client";

import { useEffect, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import Turnstile from "@/components/ui/Turnstile";
import { pb } from "@/lib/pocketbase";

export default function PhoneRecovery({ onEmail, onClose, account }: {
  onEmail?: () => void;
  onClose: () => void;
  account?: { id: string; handle: string };
}) {
  const [handle, setHandle] = useState(account?.handle ?? "");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [token, setToken] = useState("");
  const [round, setRound] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [sender, setSender] = useState("");
  const [busy, setBusy] = useState<"send" | "reset" | null>(null);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    if (seconds <= 0) return;
    const timer = setTimeout(() => setSeconds(seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [seconds]);

  function clearChallenge() {
    setCode(""); setPassword(""); setConfirm(""); setSender(""); setError("");
  }
  async function submit(reset: boolean) {
    if (pending.current || done) return;
    if (account && pb().authStore.record?.id !== account.id) return setError("请刷新账号");
    const identity = handle.trim().toLowerCase();
    if (!/^[a-z0-9_]{3,20}$/.test(identity)) return setError("请填写正确的乐模号");
    if (!/^1[3-9]\d{9}$/.test(phone)) return setError("请填写已绑定的中国大陆手机号");
    if (!reset && !token) return setError("请先完成人机验证");
    if (reset) {
      if (!sender || code.length !== 6) return setError("请填写 6 位验证码");
      if (!password.trim() || Array.from(password).length < 8 || new TextEncoder().encode(password).length > 72)
        return setError("密码至少 8 位，最多 72 字节");
      if (password !== confirm) return setError("两次输入的密码不一致");
    }
    const { signal } = pending.current = new AbortController();
    setBusy(reset ? "reset" : "send");
    setError("");
    try {
      const fields = { handle: identity, smsPhone: phone };
      const result = await pb().send<{ ok: boolean; signName?: string }>(
        reset ? "/api/lemo/sms/reset" : "/api/lemo/sms/request-reset",
        { method: "POST", signal, requestKey: null, body: reset
          ? { ...fields, smsCode: code, password, passwordConfirm: confirm }
          : { ...fields, turnstileToken: token } });
      if (signal.aborted) return;
      if (!result.ok || (!reset && !result.signName)) throw Error();
      if (reset) {
        clearChallenge(); setPhone(""); setHandle(""); setDone(true);
        if (account && pb().authStore.record?.id === account.id) {
          pb().authStore.clear();
          window.location.replace("/login");
        }
      } else {
        setCode(""); setSender(result.signName!); setSeconds(60);
      }
    } catch (err) {
      if (signal.aborted) return;
      const status = (err as { status?: number })?.status;
      setError(status === 429 ? "请求过多，请稍后再试" :
        status !== 400 ? "暂时无法完成请求，请稍后重试或使用邮箱找回" :
        reset ? "请核对乐模号、手机号和验证码，验证码可能已失效" : "请重新完成人机验证");
    } finally {
      pending.current = null;
      if (!signal.aborted) {
        setBusy(null);
        if (!reset) { setToken(""); setRound(n => n + 1); }
      }
    }
  }
  if (done) return <div className="lm-auth__form">
    <p role="status">密码已重置，旧登录会话已失效。请使用新密码登录。</p>
    <Button block onClick={onClose}>返回登录</Button>
  </div>;
  return <form className="lm-auth__form" noValidate onSubmit={e => { e.preventDefault(); void submit(!!sender); }}>
    {account ? <p className="lm-meta">设置后需要重新登录。</p> :
      <p className="lm-meta">请输入乐模号和该账号已验证的手机号。验证通过后可设置新密码。</p>}
    <label className="lm-auth__field">乐模号
      <input className="lm-input" autoComplete="username" autoCapitalize="none" maxLength={20}
        value={handle} readOnly={!!account} disabled={!!busy} onChange={e => { setHandle(e.target.value); clearChallenge(); }} />
    </label>
    <label className="lm-auth__field">已绑定手机号
      <input className="lm-input" type="tel" inputMode="numeric" autoComplete="tel-national" maxLength={11}
        value={phone} disabled={!!busy} onChange={e => { setPhone(e.target.value.replace(/\D/g, "")); clearChallenge(); }} />
    </label>
    <Turnstile onToken={setToken} resetKey={round} />
    <Button type="button" variant="soft" loading={busy === "send"} disabled={!!busy || seconds > 0}
      onClick={() => void submit(false)}>{seconds ? seconds + " 秒后重发" : "获取短信验证码"}</Button>
    {sender && <>
      <p role="status" className="lm-meta">若乐模号与绑定手机号匹配，请注意查收来自【{sender}】的短信。</p>
      <label className="lm-auth__field">短信验证码（5 分钟内有效）
        <input className="lm-input" autoComplete="one-time-code" inputMode="numeric" maxLength={6}
          value={code} disabled={!!busy} onChange={e => setCode(e.target.value.replace(/\D/g, ""))} />
      </label>
      <label className="lm-auth__field">新密码
        <input className="lm-input" type="password" autoComplete="new-password" placeholder="至少 8 位，最多 72 字节"
          value={password} disabled={!!busy} onChange={e => setPassword(e.target.value)} />
      </label>
      <label className="lm-auth__field">确认新密码
        <input className="lm-input" type="password" autoComplete="new-password"
          value={confirm} disabled={!!busy} onChange={e => setConfirm(e.target.value)} />
      </label>
      <Button type="submit" block loading={busy === "reset"} disabled={!!busy}>重置密码</Button>
    </>}
    {error && <span role="alert" className="lm-field__error">{error}</span>}
    {onEmail && <Button type="button" variant="soft" disabled={!!busy} onClick={onEmail}>使用邮箱找回</Button>}
    <Button type="button" variant="soft" disabled={!!busy} onClick={onClose}>{account ? "取消" : "返回登录"}</Button>
  </form>;
}
