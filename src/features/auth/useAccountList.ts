"use client";

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "./useAuth";

export type AccountListStatus = "login" | "loading" | "error" | "ready";

// 账号变化时立即隐藏上一份结果。身份未就绪、重试或卸载后，旧请求不能再回填。
export function useAccountList<T>(read:()=>Promise<T[]>) {
  const {user,loggedOut,ready} = useAuth();
  const myId = user?.id ?? null;
  const [owner,setOwner] = useState(myId);
  const [items,setItems] = useState<T[]>([]);
  const [status,setStatus] = useState<AccountListStatus>("loading");
  const [attempt,setAttempt] = useState(0);
  const retry = useCallback(()=>setAttempt(n=>n+1),[]);
  useEffect(()=>{
    setOwner(myId);
    setItems([]);
    setStatus(!myId && ready ? "login" : "loading");
    if (!myId || !ready) return;
    let active = true;
    read().then(rows=>{
      if (!active) return;
      setItems(rows);
      setStatus("ready");
    }).catch(()=>{
      if (active) setStatus("error");
    });
    return ()=>{active=false;};
  },[myId,ready,loggedOut,attempt,read]);
  const visible = !!myId && ready && myId === owner;
  const current:AccountListStatus = visible ? status : myId || !ready ? "loading" : "login";
  return {myId,status:current,items:visible ? items : [],setItems,retry};
}
