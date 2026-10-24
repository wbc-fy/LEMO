"use client";

/**
 * 登录 / 注册（路由 /login，批次2 真实账号体系；批次6① 邮箱验证门槛）
 * - 客户端组件：直接调 @/lib/pocketbase 的 login/register，会话经 AsyncAuthStore 落 localStorage；
 * - 三视图切换：登录（邮箱+密码）/ 注册（邮箱+句柄+昵称+密码×2）/ 验证引导
 *   （注册成功 → "验证邮件已发送，点链接后回来登录"，含重发入口），契约走 formSchemas（zod）；
 * - 服务端错误映射中文内联提示：400=凭证错、403=邮箱未验证（authRule 拒绝，探针实证
 *   形状可区分）→ 恒显"重发验证邮件"辅助入口（对错误形状不敏感的兜底）；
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
import { IconMail, IconWarn } from "@/components/ui/Icons";
import Turnstile from "@/components/ui/Turnstile";
import { useToast } from "@/components/ui/Toast";
import { apiConfig } from "@/lib/config";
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
  resendVerification,
} from "@/lib/pocketbase";

/** 服务端认证错误 → 用户可读中文（PB ClientResponseError 鸭子类型，不硬依赖 SDK 类型）。
 *  403 = users.authRule 拒绝，批次7 起规则是**双因子**：
 *  `verified = true && (isBanned != true || bannedUntil < @now)`——未验证邮箱与
 *  封禁中账号同样回 403 且 PB 响应无法区分两因（批次13 问题2 顺带修：原文案写死
 *  「尚未完成验证」会误导被封禁用户；合并文案两因都引导，不新增枚举探测面）。 */
function authErrorMessage(err: unknown, fallback: string): string {
  const e = err as {
    status?: number;
    message?: string;
    response?: { data?: Record<string, { message?: string }> };
  };
  const data = e?.response?.data;
  if (data?.handle) return "该句柄已被占用，换一个试试";
  if (data?.email) return "该邮箱已被注册，可直接登录";
  if (e?.status === 403)
    return "登录被拒绝：该邮箱尚未完成验证，或账号已被封禁。未验证请先点击验证邮件中的链接（可在下方重发）；若已验证，请联系管理员";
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
  error?: string;
  inputProps: UseFormRegisterReturn;
  maxLength?: number;
}) {
  const { id, label, type = "text", placeholder, autoComplete, error, inputProps, maxLength } = props;
  return (
    <div className="lm-col" style={{ gap: 4 }}>
      <label className="lm-field__label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        type={type}
        className={`lm-input ${error ? "lm-input--error" : ""}`}
        placeholder={placeholder}
        autoComplete={autoComplete}
        maxLength={maxLength}
        aria-invalid={Boolean(error)}
        {...inputProps}
      />
      {error ? <span className="lm-field__error">{error}</span> : null}
    </div>
  );
}

/** 内联链接式按钮（无独立 CSS 类，直接内联样式，视觉同文本链接） */
function LinkButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        background: "none",
        border: "none",
        padding: 0,
        color: "var(--lemo-primary)",
        textDecoration: "underline",
        cursor: "pointer",
        font: "inherit",
      }}
    >
      {children}
    </button>
  );
}

function LoginForm({ onSwitch, onSuccess }: { onSwitch: () => void; onSuccess: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [serverError, setServerError] = useState("");
  const [resending, setResending] = useState(false);
  /* 批次6①：演示入口只在本地后端开放（生产隐藏，防人人静默变朱雀流） */
  const local = isLocalBackend();
  const {
    register,
    handleSubmit,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginFormSchema),
    defaultValues: LOGIN_DEFAULT,
    reValidateMode: "onChange",
  });

  const finish = () => {
    onSuccess();
    router.push("/me");
  };

  const onSubmit = handleSubmit(async (data) => {
    setServerError("");
    /* 人机闸门只留注册一处（2026-10-24 定调）：登录被脚本撞库的风险由 PB 侧
       authRule + 邮箱验证 + 后台封禁承担，不再在这里挂 Turnstile */
    try {
      await pbLogin(data.email, data.password);
      toast.show("登录成功，欢迎回来！", "success");
      finish();
    } catch (err) {
      setServerError(authErrorMessage(err, "邮箱或密码错误"));
    }
  });

  /** 批次6①：重发验证邮件（恒显辅助入口，对登录失败错误形状不敏感的兜底——
   *  未验证被 authRule 拒 403 时 serverError 已有精确引导，这里补"没收到邮件"场景） */
  const onResend = async () => {
    const email = getValues("email").trim();
    if (!email) {
      setServerError("请先填写注册邮箱，再重发验证邮件");
      return;
    }
    setResending(true);
    const sent = await resendVerification(email);
    setResending(false);
    toast.show(
      sent ? `验证邮件已发送至 ${email}，请查收（含垃圾箱）` : "发送失败，请稍后重试或联系管理员",
      sent ? "success" : "error",
    );
  };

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
    <form className="lm-col" style={{ gap: 14 }} onSubmit={onSubmit} noValidate>
      <Field
        id="login-email"
        label="邮箱"
        type="email"
        placeholder="you@example.com"
        autoComplete="email"
        error={errors.email?.message}
        inputProps={register("email")}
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
      {serverError ? <span className="lm-field__error">{serverError}</span> : null}
      <Button type="submit" block loading={isSubmitting}>
        登录
      </Button>
      {/* 批次6①：邮箱验证辅助入口（未收到/未点击验证邮件的用户由此补救） */}
      <p className="lm-meta" style={{ textAlign: "center" }}>
        <LinkButton onClick={() => void onResend()}>
          {resending ? "发送中…" : "邮箱未验证？重发验证邮件"}
        </LinkButton>
      </p>
      {local ? (
        <Button type="button" variant="soft" block disabled={isSubmitting} onClick={() => void demoLogin()}>
          用演示账号登录
        </Button>
      ) : null}
      <p className="lm-meta" style={{ textAlign: "center" }}>
        还没有账号？ <LinkButton onClick={onSwitch}>立即注册</LinkButton>
      </p>
    </form>
  );
}

/**
 * 注册表单（批次6①改造）：成功后不再自动登录/跳 /me（authRule 拒发 token），
 * 改回调 onRegistered(email, verificationSent) → 父级切「验证引导」第三视图。
 */
function RegisterForm({
  onSwitch,
  onRegistered,
}: {
  onSwitch: () => void;
  onRegistered: (email: string, verificationSent: boolean) => void;
}) {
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
      /* 闸门判定权在服务端：无 token 也要发一次 /verify，由路由按 TURNSTILE_SECRET 决定
         放行（未配置=本地/占位态）还是拒绝。写成"有 token 才校验"等于闸门不存在。 */
      const token = tsToken;
      setTsToken("");
      setTsRound((n) => n + 1);
      let v: Response;
      try {
        v = await fetch("/api/turnstile/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
        });
      } catch {
        setServerError("网络异常，请稍后重试");
        return;
      }
      if (!v.ok) {
        /* 4xx=题没解对，5xx=服务端到 CF 的路不通——两者以前共用一句"请先完成人机验证"，
           把我们的网络故障说成用户的错，还让人反复重解题 */
        setServerError(v.status >= 500 ? "人机验证服务暂时不可达，请稍后重试" : "请先完成人机验证");
        return;
      }
      try {
        const res = await pbRegister({
          email: data.email,
          password: data.password,
          handle: data.handle,
          name: data.name || undefined,
        });
        onRegistered(data.email, res.verificationSent);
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
    <form className="lm-col" style={{ gap: 14 }} onSubmit={onSubmit} noValidate>
      <Field
        id="reg-email"
        label="邮箱"
        type="email"
        placeholder="you@example.com"
        autoComplete="email"
        error={errors.email?.message}
        inputProps={register("email")}
      />
      <Field
        id="reg-handle"
        label="句柄（LEMO号）"
        placeholder="3-20 位小写字母、数字或下划线"
        autoComplete="username"
        maxLength={20}
        error={errors.handle?.message}
        inputProps={register("handle")}
      />
      <Field
        id="reg-name"
        label="昵称（选填）"
        placeholder="不填则默认用句柄"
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
      {serverError ? <span className="lm-field__error">{serverError}</span> : null}
      <Turnstile onToken={setTsToken} resetKey={tsRound} />
      <Button type="submit" block loading={isSubmitting}>
        注册
      </Button>
      <p className="lm-meta" style={{ textAlign: "center" }}>
        已有账号？ <LinkButton onClick={onSwitch}>返回登录</LinkButton>
      </p>
    </form>
  );
}

/**
 * 注册成功后的「验证引导」第三视图（批次6①）：
 * verificationSent=true → 引导查收邮件点链接后回来登录；
 * false（本机未配 SMTP 是常态）→ 明示账号已建成 + 重发按钮 + 联系管理员兜底
 * （生产 DEPLOY.md 记录：超管可在 /_/ 后台手动勾 verified）。
 */
function SentView({
  email,
  verificationSent,
  onBackToLogin,
}: {
  email: string;
  verificationSent: boolean;
  onBackToLogin: () => void;
}) {
  const toast = useToast();
  const [resending, setResending] = useState(false);

  const onResend = async () => {
    setResending(true);
    const sent = await resendVerification(email);
    setResending(false);
    toast.show(
      sent ? `验证邮件已发送至 ${email}，请查收（含垃圾箱）` : "发送失败，请稍后重试或联系管理员",
      sent ? "success" : "error",
    );
  };

  return (
    <div className="lm-col" style={{ gap: 14, textAlign: "center" }}>
      {verificationSent ? (
        <IconMail size={40} strokeWidth={1.6} style={{ color: "var(--lemo-success)" }} />
      ) : (
        <IconWarn size={40} strokeWidth={1.6} style={{ color: "var(--lemo-warning)" }} />
      )}
      <h2 style={{ fontSize: 18, fontWeight: 700 }}>
        {verificationSent ? "注册成功，请验证邮箱" : "注册成功，但验证邮件发送失败"}
      </h2>
      <p className="lm-meta" style={{ lineHeight: 1.8 }}>
        {verificationSent ? (
          <>
            验证邮件已发送至 <b>{email}</b>（没收到的话看看垃圾箱）。
            <br />
            点击邮件中的「验证邮箱地址」链接后，回到本页登录即可。
          </>
        ) : (
          <>
            账号已创建（{email}），但验证邮件暂时发不出去。
            <br />
            可以点击下方「重发验证邮件」重试；若持续失败，请联系管理员协助完成验证。
          </>
        )}
      </p>
      <Button block onClick={onBackToLogin}>
        去登录
      </Button>
      <Button variant="soft" block loading={resending} onClick={() => void onResend()}>
        重发验证邮件
      </Button>
    </div>
  );
}

export default function LoginPage() {
  /* 三视图（批次6①）：login / register / sent（注册成功后的验证引导） */
  const [mode, setMode] = useState<"login" | "register" | "sent">("login");
  const [sentInfo, setSentInfo] = useState<{ email: string; verificationSent: boolean } | null>(null);
  // 登录成功后强制重挂表单（清空字段），并触发上层 useAuth 重读会话
  const [nonce, setNonce] = useState(0);
  const onSuccess = () => setNonce((n) => n + 1);
  /* 批次6①：页脚演示凭据仅本地后端明文展示（生产隐藏） */
  const local = isLocalBackend();

  return (
    <>
      <TopBar title={mode === "sent" ? "验证邮箱" : "登录 / 注册"} showBack backHref="/" />
      <div className="lm-page" style={{ maxWidth: 420 }}>
        <section className="lm-panel lm-col" style={{ gap: 18, padding: 24 }}>
          {mode === "sent" && sentInfo ? (
            <SentView
              email={sentInfo.email}
              verificationSent={sentInfo.verificationSent}
              onBackToLogin={() => setMode("login")}
            />
          ) : (
            <>
              <div className="lm-col" style={{ gap: 4 }}>
                <h1 style={{ fontSize: 22, fontWeight: 700 }}>
                  {mode === "login" ? "欢迎回来" : "加入乐模"}
                </h1>
                <p className="lm-meta">
                  {mode === "login"
                    ? "登录以同步你的展柜、笔记与收藏"
                    : "注册一个账号，开启你的数字展柜（需邮箱验证）"}
                </p>
              </div>
              {mode === "login" ? (
                <LoginForm key={`login-${nonce}`} onSwitch={() => setMode("register")} onSuccess={onSuccess} />
              ) : (
                <RegisterForm
                  key={`reg-${nonce}`}
                  onSwitch={() => setMode("login")}
                  onRegistered={(email, verificationSent) => {
                    setSentInfo({ email, verificationSent });
                    setMode("sent");
                  }}
                />
              )}
            </>
          )}
        </section>
        {local && mode !== "sent" ? (
          <p className="lm-meta" style={{ textAlign: "center" }}>
            演示账号：{apiConfig.demoEmail} / {apiConfig.demoPassword}
          </p>
        ) : null}
      </div>
    </>
  );
}
