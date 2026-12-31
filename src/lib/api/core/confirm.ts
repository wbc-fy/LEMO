import { pb, toolPb } from "../../pocketbase";
import { sharedAccount } from "./site-routing";

// 不把原密码或工具端令牌交给本站管理接口。任何一步换号都中断本次表单。
export async function confirmedBody(body: Record<string, unknown>, purpose: "privacy" | "attest" | "exportDuty", signal?: AbortSignal) {
  if (!sharedAccount) return body;
  const { password, ...rest } = body;
  const site = pb().authStore, tools = toolPb(), current = site.token, original = tools.authStore.token;
  if (typeof password !== "string" || !password || !original || !current || site.record?.id !== body.accountId)
    throw Error("请重新核验身份");
  const {code} = await tools.send<{code:string}>("/api/lemo/international/identity", {
    method:"POST", body:{purpose,password}, requestKey:null, cache:"no-store", redirect:"error",
    signal:signal ?? AbortSignal.timeout(10000),
  });
  if (current !== site.token || original !== tools.authStore.token || site.record?.id !== body.accountId ||
      typeof code !== "string" || !/^[a-zA-Z0-9]{48}$/.test(code)) throw Error("核验未通过");
  return { ...rest, confirmation:code };
}
