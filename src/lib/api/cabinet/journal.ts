import { cabinetOwner, cabinetClient } from "./identity";
import { sessionUserId } from "@/lib/pocketbase";
import { createJournal } from "@lemo/cabinet/journal";

export const { readJournal, writeJournal } = createJournal({
  cabinetOwner: id => cabinetOwner(id),
  sessionUserId: () => sessionUserId(),
  send: (path, options) => cabinetClient().send(path, options),
});
