import { createInteractionSync } from "@lemo/community/interaction-sync";
import { toolsOnly } from "./site-routing";
import { pb, sessionUserId } from "../../pocketbase";
import { isUniqueConflict, q, rk } from "./records";
import type { Row } from "./records";
import { completeInteraction, readInteractionIds, readPendingInteractions, writeInteractionIds } from "../interaction-storage";
import { INTERACTION_EVENT, internationalEdition, isPublicationId } from "../../config";

const { syncInteraction, refreshInteractionIds, hasFavoriteReadFailure, reconcileInteractions } = createInteractionSync({
  sessionUserId: () => sessionUserId(),
  token: () => pb().authStore.token,
  allowed: (kind, id, active) => !(toolsOnly && kind === "like" && active) && !(internationalEdition && isPublicationId(id)),
  q: value => q(value), rk: () => rk(), isUniqueConflict: error => isUniqueConflict(error),
  completeInteraction: (...args) => completeInteraction(...args),
  readInteractionIds: (...args) => readInteractionIds(...args),
  readPendingInteractions: (...args) => readPendingInteractions(...args),
  writeInteractionIds: (...args) => writeInteractionIds(...args),
  records: () => pb().collection("user_interactions"),
  list: ownerId => pb().collection("user_interactions").getFullList<Row>({
    filter: `ownerId=${q(ownerId)}`, sort: "created,id", fields: "id,kind,postId", requestKey: rk(),
  }),
  notify: () => window.dispatchEvent(new Event(INTERACTION_EVENT)),
});
export { syncInteraction, refreshInteractionIds, hasFavoriteReadFailure };

let observedInteractionSession = false;

export let interactionSession: { ownerId: string | null; ready: Promise<void> } | undefined;
/** 登录和换号时按当前账号加载，公开数据的服务端调用不建立订阅。 */
export function observeInteractionSession(): Promise<void> {
  const refresh = () => {
    const ownerId = sessionUserId();
    if (interactionSession?.ownerId === ownerId) return;
    interactionSession = { ownerId, ready: ownerId ? reconcileInteractions(ownerId) : Promise.resolve() };
    window.dispatchEvent(new Event(INTERACTION_EVENT));
  };
  if (!observedInteractionSession) {
    pb().authStore.onChange(refresh);
    observedInteractionSession = true;
  }
  refresh();
  return interactionSession?.ready ?? Promise.resolve();
}
