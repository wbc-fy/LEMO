import { isAbsolute } from "node:path";
import { pathToFileURL } from "node:url";
import { isSubject } from "../../international/archive/protocol.mjs";
import { runReviewTask } from "./worker.mjs";

// 命令参数由受信平台固定。输入只允许一个社区号，不能通过任务载荷指定模块、凭据或审核结论。
export async function runCommand(args, input, openIntake) {
  if (!args.length) return "off";
  if (args.length !== 2 || !["--once", "--once-with-permit"].includes(args[0]) || !isAbsolute(args[1])) return "error";
  try {
    let owner = "";
    for await (const chunk of input) {
      owner += chunk.toString("utf8");
      if (owner.length > 34) return "error";
    }
    owner = owner.replace(/\r?\n$/, "");
    if (!isSubject(owner)) return "error";
    const adapter = await import(pathToFileURL(args[1]).href);
    const publicationPermit = args[0] === "--once-with-permit" ? adapter.publicationPermit : undefined;
    if (args[0] === "--once-with-permit" && typeof publicationPermit !== "function") return "error";
    return await runReviewTask({
      enabled: true, owner, openIntake, service: adapter.service, issueReceipt: adapter.issueReceipt, publicationPermit,
    });
  } catch {
    return "error";
  }
}
