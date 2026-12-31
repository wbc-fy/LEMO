import { verdict } from "../../scripts/lib/green-protocol.mjs";
import { isSubject } from "../../international/archive/protocol.mjs";
import { runModeration } from "./index.mjs";

// 只转换审核服务响应。国内检测器会上传到指定地域的临时桶，国际任务由调用方注入传输端。
function reviewerFor(service) {
  async function inspect(kind, value, context) {
    const response = await service[kind](value, context);
    return { verdict: verdict(response), reference: response.body.requestId };
  }
  return {
    text: (text, context) => inspect("text", text, context),
    image: (bytes, context) => inspect("image", bytes, context),
  };
}

// 仅在独立后台进程调用。每次独占一份接收器，无论任务结果如何均关闭连接。
export async function runReviewTask(options = {}) {
  if (options.enabled !== true) return "off";
  const { owner, openIntake, service, issueReceipt, publicationPermit } = options;
  if (!isSubject(owner) || ![openIntake, service?.text, service?.image, issueReceipt]
    .every(fn => typeof fn === "function")) return "error";
  if (publicationPermit !== undefined && typeof publicationPermit !== "function") return "error";
  try {
    const reviewer = reviewerFor(service);
    const intake = openIntake();
    try {
      if (typeof intake.reject !== "function" || typeof intake.close !== "function") return "error";
      if (publicationPermit && typeof intake.authorize !== "function") return "error";
      let binding;
      const state = await runModeration({
        enabled: true, owner, intake, reviewer,
        issueReceipt(request) {
          binding = { ...request.binding };
          return issueReceipt(request);
        },
        finishRejected: (subject, { ticket, nonce, error }) =>
          intake.reject(subject, ticket, nonce, error ? "error" : "risk"),
      });
      if (state !== "clear" || !publicationPermit) return state;

      // 仅传递本次双签审核已核实的绑定。展示方只能交付同一稿件的独立许可。
      const permit = structuredClone(await publicationPermit({ ...binding }));
      const record = permit?.record;
      if (record?.kind !== "publication" || record.decision !== "allow" ||
          !Object.keys(binding).every(key => record[key] === binding[key])) return "error";
      await intake.receive({ record, signature: permit.signature });
      const grant = await intake.authorize(owner, binding.id, binding.ticket);
      return grant?.id ? "authorized" : "error";
    } finally {
      intake.close();
    }
  } catch {
    return "error";
  }
}
