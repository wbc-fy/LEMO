/// <reference path="../pb_data/types.d.ts" />
/**
 * P2-E：agent_messages.citations 的防伪造闸门。
 *
 * 背景：agent_messages 的 PB 规则是记录级 ownerId 隔离，用户可以直连 PB 创建/更新
 * 自己的消息行；citations 是"可信来源元数据"，不能由浏览器直接写入伪造。
 *
 * 信任边界（与 agent.pb.js 的额度路由同口径）：
 * - 配了 LEMO_INTERNAL_SECRET：必须带 X-Lemo-Internal-Key 且哈希等长比较通过；
 * - 未配 secret：只有显式 LEMO_INTERNAL_ALLOW_OPEN=1（本地开关）才放行；
 * - 其余来源（含未带头的 Next 误配）一律把 citations 清空，但**不阻断消息本身**
 *   （对话可用性优先；引用只是附加信息）。
 * - 超管直写视为可信（运维/迁移场景）。
 *
 * 为什么 update 也清：客户端可改正文；若保留旧 citations，会出现"正文与来源不一致"。
 * 真实路由不更新消息，只创建/删除，因此不会误伤。
 *
 * 四铁律：必须在 finally 续 e.next()（本钩子不拒绝请求，只做字段回滚）。
 */
function citationsTrusted(e) {
  try {
    if (e.auth && typeof e.auth.isSuperuser === "function" && e.auth.isSuperuser()) return true;
    const internal = $os.getenv("LEMO_INTERNAL_SECRET") || "";
    if (!internal) return $os.getenv("LEMO_INTERNAL_ALLOW_OPEN") === "1";
    let got = "";
    try {
      const info = e.requestInfo();
      const hs = (info && info.headers) || {};
      got = String(
        hs["x_lemo_internal_key"] || hs["x-lemo-internal-key"] || hs["X-Lemo-Internal-Key"] || ""
      );
    } catch (err) {
      got = "";
    }
    return !!got && $security.sha256(got) === $security.sha256(internal);
  } catch (err) {
    return false;
  }
}

function guardCitations(e) {
  try {
    if (!e.record) return;
    if (!citationsTrusted(e)) e.record.set("citations", null);
  } catch (err) {
    /* 字段回滚失败也不阻断消息；读取端仍有授权二次校验 */
  } finally {
    e.next();
  }
}

onRecordCreateRequest(guardCitations, "agent_messages");
onRecordUpdateRequest(guardCitations, "agent_messages");
