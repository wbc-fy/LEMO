import { pb } from "@/lib/pocketbase";

type Sent = { ok: boolean; signName: string };
type Recovery = { handle: string; smsPhone: string };
type Credentials = { smsCode: string; password: string };
type Challenge = { smsPhone: string; turnstileToken: string };

// 短信操作由调用者控制取消，不自动重试或合并请求。
export function requestLoginCode(smsPhone: string, turnstileToken: string, acceptedRevision: string, signal: AbortSignal) {
  return pb().send<Sent>("/api/lemo/sms/phone-send", {
    method: "POST", requestKey: null, signal, redirect: "error",
    body: { acceptedRevision, smsPhone, turnstileToken },
  });
}

export function getSmsStatus() {
  return pb().send<{ enabled: boolean; bound: boolean }>("/api/lemo/sms/status", { method: "GET", requestKey: null });
}

export function requestVerificationCode(body: Challenge & { bindAccount: boolean; ageBand?: string }, signal: AbortSignal) {
  return pb().send<Sent>("/api/lemo/sms/send", { method: "POST", signal, requestKey: null, body });
}

export function bindPhone(body: Credentials & { smsPhone: string }, signal: AbortSignal) {
  return pb().send("/api/lemo/sms/bind", { method: "POST", signal, requestKey: null, body });
}

export function requestPasswordReset({ handle, smsPhone, turnstileToken }: Recovery & Challenge, signal: AbortSignal) {
  return pb().send<{ ok: boolean; signName?: string }>("/api/lemo/sms/request-reset", {
    method: "POST", signal, requestKey: null, body: { handle, smsPhone, turnstileToken },
  });
}

export function resetPassword(body: Recovery & Credentials & { passwordConfirm: string }, signal: AbortSignal) {
  return pb().send<{ ok: boolean; signName?: string }>("/api/lemo/sms/reset", { method: "POST", signal, requestKey: null, body });
}
