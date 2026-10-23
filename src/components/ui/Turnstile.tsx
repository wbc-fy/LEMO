"use client";

import { Turnstile as CfTurnstile } from "@marsidev/react-turnstile";
import { useEffect, useRef } from "react";

interface TurnstileProps {
  onToken: (token: string) => void;
  siteKey?: string;
  /** 换一次值就重挂控件、重新出一道题。CF 的 token 是**一次性**的：服务端校验过（无论
   *  成功还是失败）之后重复用同一个 token，siteverify 回 `already-seen-response`。
   *  不重挂的后果=用户填的句柄撞车 → 改完句柄再点注册 → 被弹回"请先完成人机验证"，
   *  而控件明明还显示"已通过验证"，等于死循环（调用方在每次发 /verify 后自增）。 */
  resetKey?: number;
}

export default function Turnstile({ onToken, siteKey, resetKey = 0 }: TurnstileProps) {
  const key = process.env.NEXT_PUBLIC_TURNSTILE_SITEKEY ?? siteKey ?? "";

  /* 只有"当前还挂着的那只控件"能写父组件的 token。resetKey 一变本实例就卸载，而 CF 的
     callback 由它自己排队，可能在 remove() 之后才落进这里——那条旧 token 已经被 /verify
     消费过，写回去会把新控件刚拿到的好 token 盖成死 token，下一次提交必 403。
     effect 里写回 true 是为了 StrictMode 的"挂载→卸载→再挂载"不把活控件也一起门掉。 */
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const emit = (token: string) => {
    if (alive.current) onToken(token);
  };

  // 占位符（.env.production.example 的 <…> 原样构建进来）当未配置：拿假 key 渲染
  // 只会让 CF 报错 → 永远拿不到 token → 服务端硬闸门把用户全锁在门外
  if (!key || key.startsWith("<")) return null;

  return (
    <div style={{ minHeight: 65 }}>
      <CfTurnstile
        key={resetKey}
        siteKey={key}
        options={{ theme: "light", size: "flexible", execution: "render" }}
        onSuccess={emit}
        onExpire={() => emit("")}
        onError={() => emit("")}
      />
    </div>
  );
}
