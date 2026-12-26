"use client";

/**
 * 登录 / 注册（指南 31，路由 /login）
 *
 * 短信可用时用验证码登录或注册，关闭时保留账号注册。首次年龄声明在会话建立后弹出。
 *
 * 契约（不变）：
 * - 注册保留 Turnstile（一次性 token，发过 /verify 必须重挂控件）；
 * - 登录成功回 ?returnTo= 指向的站内路径（authFlow.safeReturnPath 挡开放重定向）；
 * - 演示一键登录与页脚明文凭据仅本地后端显示（isLocalBackend）；
 * - 错误贴字段：服务端 400/403 显示在表单内（authFlow.authErrorMessage）。
 */
import BrandMark from "@/components/ui/BrandMark";
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useForm, type UseFormRegisterReturn } from "react-hook-form";
import Link from "next/link";
import Policies from "@/components/ui/Policies";
import policies from "../../../mobile/www/policies.json";
import Button from "@/components/ui/Button";
import TopBar from "@/components/ui/TopBar";
import PhoneRecovery from "@/features/auth/PhoneRecovery";
import PhoneEntry from "@/features/auth/PhoneEntry";
import Turnstile from "@/components/ui/Turnstile";
import { useToast } from "@/components/ui/Toast";
import { authErrorMessage, safeReturnPath } from "@/features/auth/authFlow";
import { apiConfig } from "@/lib/config";
import {
  LOGIN_DEFAULT,
  REGISTER_DEFAULT,
  loginFormSchema,
  registerFormSchema,
  type LoginFormValues,
  type RegisterFormValues,
} from "@/lib/formSchemas";
import { pb, isLocalBackend, login as pbLogin, register as pbRegister } from "@/lib/pocketbase";

type Mode = "login" | "register";

/** 字段行：label + 输入 + 内联错误；password 类型带显隐切换（指南 31「密码显隐」） */
function Field(props: {
  id: string;
  label: string;
  type?: "text" | "email" | "password";
  placeholder?: string;
  autoComplete?: string;
  autoCapitalize?: "none" | "sentences" | "words" | "characters";
  autoCorrect?: "on" | "off";
  spellCheck?: boolean;
  enterKeyHint?: "enter" | "done" | "go" | "next" | "previous" | "search" | "send";
  error?: string;
  inputProps: UseFormRegisterReturn;
  maxLength?: number;
  hint?: string;
}) {
  const { id, label, type = "text", placeholder, error, inputProps, hint, ...rest } = props;
  const [revealed, setRevealed] = useState(false);
  const isPassword = type === "password";
  const inputType = isPassword && revealed ? "text" : type;
  return (
    <div className="lm-auth__field">
      <label className="lm-field__label" htmlFor={id}>
        {label}
      </label>
      <div className={isPassword ? "lm-auth__control lm-auth__control--secret" : "lm-auth__control"}>
        <input
          id={id}
          type={inputType}
          className={`lm-input ${error ? "lm-input--error" : ""}`}
          placeholder={placeholder}
          autoComplete={rest.autoComplete}
          autoCapitalize={rest.autoCapitalize}
          autoCorrect={rest.autoCorrect}
          spellCheck={rest.spellCheck}
          enterKeyHint={rest.enterKeyHint}
          maxLength={rest.maxLength}
          aria-invalid={Boolean(error)}
          {...inputProps}
        />
        {isPassword ? (
          <button
            type="button"
            className="lm-auth__reveal"
            aria-label={revealed ? "隐藏密码" : "显示密码"}
            aria-pressed={revealed}
            onClick={() => setRevealed((v) => !v)}
          >
            {revealed ? "隐藏" : "显示"}
          </button>
        ) : null}
      </div>
      {hint ? <span className="lm-meta">{hint}</span> : null}
      {error ? <span className="lm-field__error">{error}</span> : null}
    </div>
  );
}

function LoginForm({
  onSwitch,
  onSuccess,
  onForgot,
}: {
  onSwitch: () => void;
  onSuccess: () => void;
  onForgot: () => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const [serverError, setServerError] = useState("");
  const local = isLocalBackend() && Boolean(apiConfig.demoPassword);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginFormSchema),
    defaultValues: LOGIN_DEFAULT,
    reValidateMode: "onChange",
  });

  const finish = () => {
    onSuccess();
    router.push(safeReturnPath(window.location.search));
  };

  const onSubmit = handleSubmit(async (data) => {
    setServerError("");
    /* 人机闸门只留注册一处：登录的撞库风险由 PB authRule 封禁子句 + 后台封禁承担 */
    try {
      await pbLogin(data.identity, data.password);
      toast.show("登录成功，欢迎回来！", "success");
      finish();
    } catch (err) {
      setServerError(authErrorMessage(err, "邮箱/用户名或密码错误"));
    }
  });

  const demoLogin = async () => {
    setServerError("");
    try {
      await pbLogin(apiConfig.demoEmail, apiConfig.demoPassword);
      toast.show("已用演示账号登录", "success");
      finish();
    } catch (err) {
      setServerError(authErrorMessage(err, "演示账号登录失败，请确认后端已启动"));
    }
  };

  return (
    <form className="lm-auth__form" onSubmit={onSubmit} noValidate>
      <Field
        id="login-email"
        label="用户名 / 邮箱"
        placeholder="用户名或邮箱"
        autoComplete="username"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="next"
        error={errors.identity?.message}
        inputProps={register("identity")}
      />
      <Field
        id="login-password"
        label="密码"
        type="password"
        placeholder="请输入密码"
        autoComplete="current-password"
        error={errors.password?.message}
        inputProps={register("password")}
      />
      <div className="lm-auth__forgot">
        <button type="button" className="lm-auth__link" onClick={onForgot}>
          忘记密码？
        </button>
      </div>
      {serverError ? <span className="lm-field__error" role="alert">{serverError}</span> : null}
      <Button type="submit" block loading={isSubmitting}>
        登录
      </Button>
      {local ? (
        <Button type="button" variant="soft" block disabled={isSubmitting} onClick={() => void demoLogin()}>
          用演示账号登录
        </Button>
      ) : null}
      <p className="lm-auth__switch">
        还没有账号？
        <button type="button" className="lm-auth__link" onClick={onSwitch}>
          立即注册
        </button>
      </p>
    </form>
  );
}

function RegisterForm({ onSwitch, onSuccess }: { onSwitch: () => void; onSuccess: () => void }) {
  const router = useRouter();
  const [serverError, setServerError] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [tsToken, setTsToken] = useState("");
  /* CF 的 token 一次性：每次发出 /verify 就 +1 重挂控件，否则改完再点会拿死 token */
  const [tsRound, setTsRound] = useState(0);
  const busyRef = useRef(false);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerFormSchema),
    defaultValues: REGISTER_DEFAULT,
    reValidateMode: "onChange",
  });

  const onSubmit = handleSubmit(async (data) => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      setServerError("");
      if (!accepted) {
        setServerError("请先阅读并同意隐私政策与用户协议");
        return;
      }
      const token = tsToken;
      setTsToken("");
      setTsRound((n) => n + 1);
      try {
        await pbRegister({
          acceptedRevision: policies.revision,
          turnstileToken: token,
          email: data.email,
          password: data.password,
          handle: data.handle,
        });
        onSuccess();
        router.push(safeReturnPath(window.location.search));
      } catch (err) {
        setServerError(authErrorMessage(err, "注册失败，请检查填写内容"));
      }
    } finally {
      busyRef.current = false;
    }
  });

  return (
    <form className="lm-auth__form" onSubmit={onSubmit} noValidate>
      <Field
        id="reg-handle"
        label="用户名（LEMO号）"
        placeholder="3-20 位小写字母、数字或下划线"
        autoComplete="username"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="next"
        maxLength={20}
        error={errors.handle?.message}
        inputProps={register("handle")}
      />
      <Field
        id="reg-email"
        label="邮箱（选填）"
        type="email"
        placeholder="填写邮箱可进行账号找回"
        autoComplete="email"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="next"
        error={errors.email?.message}
        inputProps={register("email")}
      />
      <Field
        id="reg-password"
        label="密码"
        type="password"
        placeholder="至少 8 位"
        autoComplete="new-password"
        error={errors.password?.message}
        inputProps={register("password")}
      />
      <Field
        id="reg-password-confirm"
        label="确认密码"
        type="password"
        placeholder="再次输入密码"
        autoComplete="new-password"
        error={errors.passwordConfirm?.message}
        inputProps={register("passwordConfirm")}
      />
      {serverError ? <span className="lm-field__error" role="alert">{serverError}</span> : null}
      <div className="lm-consent">
        <label><input type="checkbox" checked={accepted} disabled={isSubmitting} onChange={event => {
          setAccepted(event.target.checked);
          setTsToken("");
          setServerError("");
        }} />我已阅读并同意</label>
        <Policies inline />
      </div>
      {accepted && <Turnstile onToken={setTsToken} resetKey={tsRound} />}
      <Button type="submit" block loading={isSubmitting}>
        注册
      </Button>
      <p className="lm-auth__switch">
        已有账号？
        <button type="button" className="lm-auth__link" onClick={onSwitch}>
          返回登录
        </button>
      </p>
    </form>
  );
}

/** 忘记密码面板：PB requestPasswordReset 只在后端配置了 SMTP 时可用，
 *  发不出去就如实告知（不假装已发送）。 */
function ForgotPanel({ onClose }: { onClose: () => void }) {
  const [email, setEmail] = useState("");
  const [available, setAvailable] = useState(false);
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    pb().send<{ enabled: boolean }>("/api/lemo/sms/status", { method: "GET", requestKey: null, signal: controller.signal })
      .then(status => { if (!controller.signal.aborted) setAvailable(status.enabled === true); })
      .catch(() => { /* 短信状态不可用时保留邮箱找回 */ });
    return () => controller.abort();
  }, []);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);

  if (phone) return <PhoneRecovery onEmail={() => setPhone(false)} onClose={onClose} />;
  const submit = async () => {
    const value = email.trim();
    if (!value) {
      setFailed(true);
      setMessage("请填写注册时使用的邮箱");
      return;
    }
    setBusy(true);
    setFailed(false);
    setMessage("");
    try {
      await pb().collection("users").requestPasswordReset(value);
      setMessage("如果该邮箱已注册，重置邮件会在几分钟内送达。");
    } catch {
      setFailed(true);
      setMessage("重置邮件请求失败，请稍后重试或联系管理员。");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="lm-auth__form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {available ? <Button type="button" variant="soft" disabled={busy}
        onClick={() => { setMessage(""); setPhone(true); }}>使用手机号找回</Button>
        : <p className="lm-meta">目前仅支持通过账号邮箱找回密码。</p>}
      <div className="lm-auth__field">
        <label className="lm-field__label" htmlFor="forgot-email">
          注册邮箱
        </label>
        <input
          id="forgot-email"
          type="email"
          className="lm-input"
          placeholder="you@example.com"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </div>
      {message ? (
        <span className={failed ? "lm-field__error" : "lm-meta"} role={failed ? "alert" : "status"}>
          {message}
        </span>
      ) : null}
      <Button type="submit" block loading={busy}>
        发送重置邮件
      </Button>
      <p className="lm-auth__switch">
        <button type="button" className="lm-auth__link" onClick={onClose}>
          返回登录
        </button>
      </p>
      <p className="lm-auth__note">无法通过以上方式找回时，请联系管理员核实账号归属。</p>
    </form>
  );
}

export default function LoginPage() {
  /* 三视图：login / register / forgot（忘记密码是轻量面板，不占独立路由） */
  const [selected, setMode] = useState<Mode | "forgot">();
  const [sms, setSms] = useState<boolean>();
  const [failed, fail] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => { controller.abort(); fail(true); }, 5000);
    pb().send<{ enabled: boolean }>("/api/lemo/sms/status", {
      method: "GET", requestKey: null, signal: controller.signal, cache: "no-store",
    }).then(status => {
      if (typeof status.enabled !== "boolean") throw Error();
      if (!controller.signal.aborted) setSms(status.enabled);
    }).catch(() => { if (!controller.signal.aborted) fail(true); }).finally(() => clearTimeout(timer));
    return () => { clearTimeout(timer); controller.abort(); };
  }, [attempt]);
  const mode = selected ?? (sms ? "register" : "login");
  const [nonce, setNonce] = useState(0);
  const onSuccess = () => setNonce((n) => n + 1);
  const local = isLocalBackend() && Boolean(apiConfig.demoPassword);
  const title = mode === "register" && !sms ? "注册" : "登录";

  return (
    <>
      <TopBar title={title} showBack backHref="/" />
      <div className="lm-page lm-auth">
        <header className="lm-auth__brand">
          <h1 className="lm-auth__logo">
            <BrandMark size={64} /> <span>乐模</span>
          </h1>
          <p className="lm-auth__tagline">记录你的模型生活</p>
        </header>

        {sms === undefined && !failed ? <p className="lm-meta" role="status">加载中…</p> : mode === "forgot" ? (
          <section className="lm-auth__panel">
            <ForgotPanel key={`forgot-${nonce}`} onClose={() => setMode("login")} />
          </section>
        ) : (
          <>
            <div className="lm-auth__tabs" role="tablist" aria-label="登录或注册">
              {(sms ? ["register", "login"] as const : ["login", "register"] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={mode === key}
                  className={mode === key ? "lm-auth__tab lm-auth__tab--active" : "lm-auth__tab"}
                  onClick={() => setMode(key)}
                >
                  {sms ? (key === "login" ? "密码登录" : "手机登录") : (key === "login" ? "登录" : "注册")}
                </button>
              ))}
            </div>

            <section className="lm-auth__panel">
              {mode === "login" ? (
                <LoginForm
                  key={`login-${nonce}`}
                  onSwitch={() => setMode("register")}
                  onSuccess={onSuccess}
                  onForgot={() => setMode("forgot")}
                />
              ) : sms ? <PhoneEntry /> : failed ? (
                <Button variant="secondary" onClick={() => { fail(false); retry(n => n + 1); }}>重新加载注册方式</Button>
              ) : (
                <RegisterForm key={`reg-${nonce}`} onSwitch={() => setMode("login")} onSuccess={onSuccess} />
              )}
            </section>
          </>
        )}

        <Link className="lm-btn lm-btn--soft" href="/help#safety">投诉举报与账号申诉</Link>
        {mode === "login" && <p className="lm-auth__note"><Policies inline /></p>}
        {local ? (
          <p className="lm-auth__note">
            演示账号：{apiConfig.demoEmail} / {apiConfig.demoPassword}
          </p>
        ) : null}
      </div>
    </>
  );
}
