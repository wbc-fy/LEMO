import { z } from "zod";
import { internationalEdition } from "../config";
import { publicNoteId } from "../edition/publication-query";
import { publicationTransport } from "../edition/session";

const sequence = z.number().int().safe().nonnegative();
const progress = z.object({ read: sequence }).strict();
const receipt = progress.extend({
  unread: sequence, more: z.boolean(),
  items: z.array(z.object({
    event: sequence.positive(), created: sequence.max(8640000000000000),
    post: publicNoteId, title: z.string().max(40), reply: z.boolean(),
  }).strict()).max(30),
});

export function notificationSource() {
  const transport = internationalEdition && publicationTransport();
  if (!transport || !transport.notifications) return null;
  const { current, send } = transport;
  const scope = current();
  return {
    scope, current,
    async list(before = 0, event = 0) {
      const page = receipt.parse(await send("notifications", { before, event, through: 0 }));
      let previous = before || Infinity;
      for (const item of page.items) {
        if (item.event >= previous || (event && event !== item.event)) throw Error("通知顺序无效");
        previous = item.event;
      }
      return page;
    },
    async mark(through: number) {
      const result = progress.parse(await send("notifications", { before: 0, event: 0, through }));
      if (result.read < through) throw Error("通知进度无效");
      window.dispatchEvent(new Event("lemo:publication-read"));
      return result.read;
    },
  };
}
