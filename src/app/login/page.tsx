"use client";

/**
 * 登录 / 注册（路由 /login，批次2 真实账号体系）
 * - 客户端组件：直接调 @/lib/pocketbase 的 login/register，会话经 AsyncAuthStore 落 localStorage；
 * - 双模式切换：登录（邮箱+密码）/ 注册（邮箱+句柄+昵称+密码×2），契约走 formSchemas（zod）；
 * - 服务端错误（凭证错误 / 句柄·邮箱已占用）映射为中文内联提示，不直接抛栈；
 * - 演示提示：一键用演示账号登录（demo@lemo.local / demo12345678）；
 * - 成功后跳 /me；TopNavActions 经 authStore.onChange 自动切登录态（无需手动刷新）。
 */
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { useForm, type UseFormRegisterReturn } from "react-hook-form";
import Button from "@/components/ui/Button";
import TopBar from "@/components/ui/TopBar";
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
import { login as pbLogin, register as pbRegister } from "@/lib/pocketbase";

/** 服务端认证错误 → 用户可读中文（PB ClientResponseError 鸭子类型，不硬依赖 SDK 类型） */
function authErrorMessage(err: unknown, fallback: string): string {
  const e = err as {
    status?: number;
    message?: string;
    response?: { data?: Record<string, { message?: string }> };
  };
  const data = e?.response?.data;
  if (data?.handle) return "该句柄已被占用，换一个试试";
  if (data?.email) return "该邮箱已被注册，可直接登录";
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
    router.push("/me");
  };

  const onSubmit = handleSubmit(async (data) => {
    setServerError("");
    try {
      await pbLogin(data.email, data.password);
      toast.show("登录成功，欢迎回来！", "success");
      finish();
    } catch (err) {
      setServerError(authErrorMessage(err, "邮箱或密码错误"));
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
      <Button type="button" variant="soft" block disabled={isSubmitting} onClick={() => void demoLogin()}>
        用演示账号登录
      </Button>
      <p className="lm-meta" style={{ textAlign: "center" }}>
        还没有账号？ <LinkButton onClick={onSwitch}>立即注册</LinkButton>
      </p>
    </form>
  );
}

function RegisterForm({ onSwitch, onSuccess }: { onSwitch: () => void; onSuccess: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [serverError, setServerError] = useState("");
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
    setServerError("");
    try {
      await pbRegister({
        email: data.email,
        password: data.password,
        handle: data.handle,
        name: data.name || undefined,
      });
      toast.show("注册成功，已自动登录！", "success");
      onSuccess();
      router.push("/me");
    } catch (err) {
      setServerError(authErrorMessage(err, "注册失败，请检查填写内容"));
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
      <Button type="submit" block loading={isSubmitting}>
        注册并登录
      </Button>
      <p className="lm-meta" style={{ textAlign: "center" }}>
        已有账号？ <LinkButton onClick={onSwitch}>返回登录</LinkButton>
      </p>
    </form>
  );
}

export default function LoginPage() {
  const [mode, setMode] = useState<"login" | "register">("login");
  // 登录/注册成功后强制重挂表单（清空字段），并触发上层 useAuth 重读会话
  const [nonce, setNonce] = useState(0);
  const onSuccess = () => setNonce((n) => n + 1);

  return (
    <>
      <TopBar title="登录 / 注册" showBack backHref="/" />
      <div className="lm-page" style={{ maxWidth: 420 }}>
        <section className="lm-panel lm-col" style={{ gap: 18, padding: 24 }}>
          <div className="lm-col" style={{ gap: 4 }}>
            <h1 style={{ fontSize: 22, fontWeight: 700 }}>
              {mode === "login" ? "欢迎回来" : "加入乐模"}
            </h1>
            <p className="lm-meta">
              {mode === "login"
                ? "登录以同步你的展柜、笔记与收藏"
                : "注册一个账号，开启你的数字展柜"}
            </p>
          </div>
          {mode === "login" ? (
            <LoginForm key={`login-${nonce}`} onSwitch={() => setMode("register")} onSuccess={onSuccess} />
          ) : (
            <RegisterForm key={`reg-${nonce}`} onSwitch={() => setMode("login")} onSuccess={onSuccess} />
          )}
        </section>
        <p className="lm-meta" style={{ textAlign: "center" }}>
          演示账号：{apiConfig.demoEmail} / {apiConfig.demoPassword}
        </p>
      </div>
    </>
  );
}
