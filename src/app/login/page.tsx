"use client";

/**
 * 登录 / 注册（路由 /login，批次2 真实账号体系；11-17 推广期形态）
 * - 客户端组件：直接调 @/lib/pocketbase 的 login/register，会话经 AsyncAuthStore 落 localStorage；
 * - 两视图切换：登录（邮箱或用户名+密码）/ 注册（用户名+密码必填，邮箱/昵称选填），
 *   注册成功直接自动登录跳 /me（验证门槛推广期暂停，迁移 1795600000 可回滚）；
 * - 服务端错误映射中文内联提示：400=凭证错、403=封禁（authRule 推广期仅封禁子句）；
 * - 人机验证（Turnstile）只挂在**注册**视图：登录与发帖已于 2026-10-24 摘掉闸门，
 *   本文件里 `请先完成人机验证` 只可能来自注册表单；
 * - 演示入口生产门控（批次6①）：demo 一键登录按钮与页脚明文凭据仅本地后端显示
 *   （isLocalBackend()），公网部署自动隐藏——防止人人静默变朱雀流；
 * - 登录成功跳 /me；TopNavActions 经 authStore.onChange 自动切登录态（无需手动刷新）。
 */
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { useForm, type UseFormRegisterReturn } from "react-hook-form";
import Button from "@/components/ui/Button";
import TopBar from "@/components/ui/TopBar";
import Turnstile from "@/components/ui/Turnstile";
import { useToast } from "@/components/ui/Toast";
import { safeAuthReturn } from "@/features/auth/safeAuthReturn";
import { apiConfig, siteConfig } from "@/lib/config";
import {
  LOGIN_DEFAULT,
  REGISTER_DEFAULT,
  loginFormSchema,
  registerFormSchema,
  type LoginFormValues,
  type RegisterFormValues,
} from "@/lib/formSchemas";
import {
  isLocalBackend,
  login as pbLogin,
  register as pbRegister,
} from "@/lib/pocketbase";

/** 服务端认证错误 → 用户可读中文（PB ClientResponseError 鸭子类型，不硬依赖 SDK 类型）。
 *  403 = users.authRule 拒绝；推广期规则仅封禁子句
 *  `(isBanned != true || bannedUntil < @now)`（迁移 1795600000，验证门槛暂停）。 */
function authErrorMessage(err: unknown, fallback: string): string {
  const e = err as {
    status?: number;
    message?: string;
    response?: { data?: Record<string, { message?: string }> };
  };
  const data = e?.response?.data;
  if (data?.handle) return "该用户名已被占用，换一个试试";
  if (data?.email) return "该邮箱已被注册，可直接登录";
  if (e?.message?.includes("人机验证")) return e.message;
  if (e?.status === 403)
    return "登录被拒绝：账号已被封禁。若认为有误，请联系管理员";
  if (e?.status === 400) return fallback;
  return e?.message || "操作失败，请稍后重试";
}

/** 字段输入行（label + input + 内联错误），登录/注册两表单复用；
 *  inputProps 直接接收 register(name) 的返回值，避免跨泛型传递 register 函数本身 */
function Field(props: {
  id: string;
  label: string;
  type?: string;
  placeholder?: string;
  autoComplete?: string;
  autoCapitalize?: "none" | "sentences" | "words" | "characters";
  autoCorrect?: "on" | "off";
  spellCheck?: boolean;
  enterKeyHint?: "enter" | "done" | "go" | "next" | "previous" | "search" | "send";
  error?: string;
  inputProps: UseFormRegisterReturn;
  maxLength?: number;
}) {
  const {
    id,
    label,
    type = "text",
    placeholder,
    autoComplete,
    autoCapitalize,
    autoCorrect,
    spellCheck,
    enterKeyHint,
    error,
    inputProps,
    maxLength,
  } = props;
  const [visible, setVisible] = useState(false);
  return (
    <div className="lm-col lm-v31-auth-field">
      <label className="lm-field__label" htmlFor={id}>
        {label}
      </label>
      <div className={type === "password" ? "lm-v31-password" : undefined}>
      <input
        id={id}
        type={visible && type === "password" ? "text" : type}
        className={`lm-input ${error ? "lm-input--error" : ""}`}
        placeholder={placeholder}
        autoComplete={autoComplete}
        autoCapitalize={autoCapitalize}
        autoCorrect={autoCorrect}
        spellCheck={spellCheck}
        enterKeyHint={enterKeyHint}
        maxLength={maxLength}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
        {...inputProps}
      />
      {type === "password" ? (
        <button type="button" className="lm-v31-password__toggle" aria-controls={id} onClick={() => setVisible((v) => !v)}>
          {visible ? "隐藏密码" : "显示密码"}
        </button>
      ) : null}
      </div>
      {error ? <span id={`${id}-error`} className="lm-field__error" role="alert">{error}</span> : null}
    </div>
  );
}

/** 内联链接式按钮（无独立 CSS 类，直接内联样式，视觉同文本链接） */
function LinkButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="lm-v31-auth-link"
    >
      {children}
    </button>
  );
}

function LoginForm({ onSwitch, onSuccess }: { onSwitch: () => void; onSuccess: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [serverError, setServerError] = useState("");
  /* 批次6①：演示入口只在本地后端开放（生产隐藏，防人人静默变朱雀流） */
  const local = isLocalBackend();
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
    router.replace(returnDestination());
  };

  const onSubmit = handleSubmit(async (data) => {
    setServerError("");
    /* 人机闸门只留注册一处（2026-10-24 定调）：登录被脚本撞库的风险由 PB 侧
       authRule 封禁子句 + 后台封禁承担，不再在这里挂 Turnstile */
    try {
      await pbLogin(data.identity, data.password);
      toast.show("登录成功，欢迎回来！", "success");
      finish();
    } catch (err) {
      setServerError(authErrorMessage(err, "邮箱/用户名或密码错误"));
    }
  });

  /** 演示账号一键登录（首访本会自动登录；此处供显式登出后快速回到演示态） */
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
    <form className="lm-col lm-v31-auth-form" onSubmit={onSubmit} noValidate>
      <Field
        id="login-email"
        label="用户名 / 邮箱"
        placeholder="邮箱或用户名（LEMO号）"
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
      {serverError ? <span className="lm-field__error" role="alert">{serverError}</span> : null}
      <Button type="submit" block loading={isSubmitting}>
        登录
      </Button>
      {local ? (
        <Button type="button" variant="soft" block disabled={isSubmitting} onClick={() => void demoLogin()}>
          用演示账号登录
        </Button>
      ) : null}
      <p className="lm-meta lm-v31-auth-switch">
        还没有账号？ <LinkButton onClick={onSwitch}>立即注册</LinkButton>
      </p>
    </form>
  );
}

/**
 * 注册表单（11-17 推广期形态）：用户名+密码必填、邮箱/昵称选填；
 * 成功后自动登录（register 内 authWithPassword）→ onSuccess + 跳 /me。
 * 邮箱选填提示：填写邮箱可进行账号找回（密码重置走 email）。
 */
function RegisterForm({
  onSwitch,
  onSuccess,
}: {
  onSwitch: () => void;
  onSuccess: () => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const [serverError, setServerError] = useState("");
  const [tsToken, setTsToken] = useState("");
  /* 每次发出 /verify 就 +1 重挂控件（见 Turnstile 的 resetKey）：CF 的 token 是一次性的，
     校验过就作废。不重挂的话，「句柄已被占用」这类注册失败后用户改完再点，会拿同一个
     死 token 再打一次 siteverify → 服务端 403 → 前端弹"请先完成人机验证"，而控件上明明
     还写着已通过——看起来就像"验证过了却注册不了"。 */
  const [tsRound, setTsRound] = useState(0);
  /* 防重入用 ref 不用 isSubmitting：Button 的 disabled 要等下一次 render 才落到 DOM，
     同一 tick 内的二连点（快速双击/脚本合成事件）照样能进两次 onSubmit。发布页
     busyRef 同因（publish/page.tsx:116）。这里不加的后果被一次性 token 放大：
     第二次带死 token 打 /verify → 403「请先完成人机验证」，可账号其实已经建好了。 */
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
      // 一次性 token 由 PocketBase 在创建用户时消耗。
      const token = tsToken;
      setTsToken("");
      setTsRound((n) => n + 1);
      try {
        await pbRegister({
          turnstileToken: token,
          email: data.email,
          password: data.password,
          handle: data.handle,
          name: data.name || undefined,
        });
        toast.show("注册成功，欢迎加入乐模！", "success");
        onSuccess();
        router.replace(returnDestination());
      } catch (err) {
        setServerError(authErrorMessage(err, "注册失败，请检查填写内容"));
      }
    } finally {
      /* 成功路径也会走到这里：此时 mode 已切到 sent，RegisterForm 即将卸载，
         复位 ref 只为"注册失败留在本页重试"那条路径服务 */
      busyRef.current = false;
    }
  });

  return (
    <form className="lm-col lm-v31-auth-form" onSubmit={onSubmit} noValidate>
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
        id="reg-name"
        label="昵称（选填）"
        placeholder="不填则默认用用户名"
        autoComplete="nickname"
        maxLength={30}
        error={errors.name?.message}
        inputProps={register("name")}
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
      <Turnstile onToken={setTsToken} resetKey={tsRound} />
      <Button type="submit" block loading={isSubmitting}>
        注册
      </Button>
      <p className="lm-meta lm-v31-auth-switch">
        已有账号？ <LinkButton onClick={onSwitch}>返回登录</LinkButton>
      </p>
    </form>
  );
}

/* B3 收口：登录/注册成功回原站内任务（?returnTo= 只收本站相对路径，防开放重定向） */
function returnDestination(): string {
  if (typeof window === "undefined") return "/me";
  const params = new URLSearchParams(window.location.search);
  return safeAuthReturn(params.get("returnTo")) ?? safeAuthReturn(params.get("next")) ?? "/me";
}

export default function LoginPage() {
  /* 两视图（11-17 推广期）：login / register；注册成功自动登录跳 /me，验证引导视图已废 */
  const [mode, setMode] = useState<"login" | "register">("login");
  // 登录成功后强制重挂表单（清空字段），并触发上层 useAuth 重读会话
  const [nonce, setNonce] = useState(0);
  const onSuccess = () => setNonce((n) => n + 1);
  /* 批次6①：页脚演示凭据仅本地后端明文展示（生产隐藏） */
  const local = isLocalBackend();

  return (
    <>
      <TopBar title={mode === "login" ? "登录" : "注册"} showBack backHref="/" centerTitle />
      <div className="lm-page lm-signin lm-v31-auth">
        <section className="lm-col lm-signin__panel">
          <div className="lm-v31-auth-brand">
            <h1>{siteConfig.en} <span>{siteConfig.name}</span></h1>
            <p className="lm-meta">记录你的模型生活</p>
          </div>
          <div className="lm-tabs lm-v31-auth-tabs" role="group" aria-label="账号操作">
            <button type="button" className={`lm-tab${mode === "login" ? " lm-tab--active" : ""}`} aria-pressed={mode === "login"} onClick={() => setMode("login")}>登录</button>
            <button type="button" className={`lm-tab${mode === "register" ? " lm-tab--active" : ""}`} aria-pressed={mode === "register"} onClick={() => setMode("register")}>注册</button>
          </div>
          {mode === "login" ? (
            <LoginForm key={`login-${nonce}`} onSwitch={() => setMode("register")} onSuccess={onSuccess} />
          ) : (
            <RegisterForm
              key={`reg-${nonce}`}
              onSwitch={() => setMode("login")}
              onSuccess={onSuccess}
            />
          )}
        </section>
        {local ? (
          <p className="lm-meta lm-signin__hint">
            演示账号：{apiConfig.demoEmail} / {apiConfig.demoPassword}
          </p>
        ) : null}
          <p className="lm-meta lm-v31-task-hint">邮箱选填。未绑定邮箱的账号无法通过邮件找回。</p>
      </div>
    </>
  );
}
