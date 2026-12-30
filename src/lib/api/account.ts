import { sharedAccount } from "./core/site-routing";
import { apiConfig } from "../config";
import { isDemoSession, logout, pb, persistedUserId, sessionUserId } from "../pocketbase";

import { createAccountSettings } from "@lemo/auth/access";

export const { hideProfileDetails, closeAccount } = createAccountSettings({
  paired: () => sharedAccount, sessionUserId: () => sessionUserId(), persistedUserId: () => persistedUserId(),
  isDemoSession: () => isDemoSession(), token: () => pb().authStore.token, pbUrl: () => apiConfig.pbUrl,
  hide: id => pb().collection("users").update(id, { gender: "保密", region: "" }),
  logout: () => logout(), fetch: (url, init) => fetch(url, init),
});
