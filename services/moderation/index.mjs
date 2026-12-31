import { once } from "../../scripts/lib/green-protocol.mjs";
import { createHash } from "node:crypto";
import { isSubject } from "../../international/archive/protocol.mjs";

const digest = bytes => createHash("sha256").update(bytes).digest("hex");

// 只供受信后台进程注入 openPublicationIntake 的返回值。每次最多处理一稿，
// 不读取环境、不开定时器、不代签，也不调用作者或展示授权入口。
// reviewer.text / image 接收内容和本次任务的摘要上下文，返回 { verdict, reference }。
// issueReceipt 接收 { binding, nonceHash, expires, items }，仅返回含两份 Base64 签名的 envelope。
// finishRejected 可选，须像 intake 一样在每次调用时重新核验资格，再交给 publicationReview。
export async function runModeration(options = {}) {
  if (options.enabled !== true) return "off";
  const { owner, intake, reviewer, issueReceipt, finishRejected } = options;
  if (!isSubject(owner) || ![intake?.claim, intake?.image, intake?.receive, reviewer?.text,
    reviewer?.image, issueReceipt].every(fn => typeof fn === "function") ||
    (finishRejected !== undefined && typeof finishRejected !== "function")) return "error";

  let task;
  const items = [];
  // 审核端返回逐项凭据引用。签发端须独立核对引用及本次任务，不能把本地 none 当作签发依据。
  async function inspect(kind, value) {
    const hash = digest(value);
    const result = await reviewer[kind](value, {
      nonceHash: digest(task.nonce), expires: task.expires, index: items.length, digest: hash,
    });
    if (result?.verdict === "manual" || result?.verdict === "risk") return "manual";
    if (result?.verdict !== "none" || typeof result.reference !== "string" ||
        !result.reference.trim() || result.reference.length > 512) throw Error("审核凭据无效");
    items.push({ digest: hash, reference: result.reference });
    return "none";
  }

  async function reject(state, results = []) {
    // 只允许负向收尾。未接入拒绝通道时保留私稿，原领取租约到期失效。
    if (finishRejected) {
      await finishRejected(owner, {
        action: "finish", ticket: task.ticket, nonce: task.nonce,
        results, error: state === "error",
      });
    }
    return { state };
  }

  async function call(request) {
    if (request.action === "claim") {
      task = await intake.claim(owner);
      if (!task) return null;
      if (task.binding?.owner !== owner || task.binding.ticket !== task.ticket ||
          !Number.isInteger(task.images) || task.images < 0 || task.images > 9 ||
          typeof task.text !== "string" || !task.text) throw Error("审核任务无效");
      return task;
    }
    if (request.action === "image") return intake.image(owner, task.ticket, task.nonce, request.index);
    if (request.action !== "finish" || request.error || Date.now() >= task.expires) return reject("error");
    if (items.length !== task.images + 1 || request.results.some(value => value !== "none")) return reject("risk", request.results);

    let envelope;
    try {
      envelope = structuredClone(await issueReceipt({
        binding: { owner, id: task.binding.id, ticket: task.ticket, fingerprint: task.binding.fingerprint },
        nonceHash: digest(task.nonce), expires: task.expires, items,
      }));
    } catch {
      return reject("error");
    }
    // 只路由本次审核回执。完整性、双签、资格和租约均由原接收端在提交时核验。
    const record = envelope?.record;
    if (Date.now() >= task.expires || record?.kind !== "review" || record.decision !== "clear" ||
        !["owner", "id", "ticket", "fingerprint"].every(key => record[key] === task.binding[key]) ||
        envelope.report?.source !== "service" || !envelope.receiptSignature || !envelope.evidenceSignature) return reject("error");
    try {
      const result = await intake.receive({ nonce: task.nonce, envelope });
      return { state: result?.state === "clear" ? "clear" : "error" };
    } catch {
      // 解码失败可能发生在票据消耗前。已消耗或已撤权时，接收器会拒绝再次收尾。
      return reject("error");
    }
  }

  try {
    return await once(call, {
      text: text => inspect("text", text),
      image: bytes => inspect("image", bytes),
    });
  } catch (error) {
    // 不透传可能包含原件、接口参数或票据的异常。
    return !task && error?.code === "REVIEW_NEXT" ? "next" : "error";
  }
}
