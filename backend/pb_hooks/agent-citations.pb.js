/// <reference path="../pb_data/types.d.ts" />
/**
 * P2-E / R1：agent_messages.citations 的防伪造与可见性闸门。
 *
 * 背景：agent_messages 的 PB 规则是记录级 ownerId 隔离，用户可以直连 PB 创建/更新
 * 自己的消息行；citations 是"可信来源元数据"，不能由浏览器直接写入伪造。
 *
 * 信任边界（与 agent.pb.js 的额度路由同口径，**全部逻辑内联在 handler 作用域**）：
 * - 配了 LEMO_INTERNAL_SECRET：必须带 X-Lemo-Internal-Key 且 sha256 等长比较通过；
 * - 未配 secret：只有显式 LEMO_INTERNAL_ALLOW_OPEN=1（本地开关）才放行。
 *   ⚠️ 这是本地开发便利开关，**不具备防伪造能力**；生产必须不设置它。
 * - 超管直写视为可信（运维/迁移场景）。
 * - 其余来源一律清除 citations；清除失败则拒绝写入（失败关闭），绝不吞异常后保留伪造值。
 *
 * JSVM 铁律（LESSONS §八.8）：handler 不得引用同文件顶层辅助函数/常量；
 * 因此 create / update / enrich 三个 handler 各自内联凭证核验与字段处理。
 * 允许路径必须在 finally 里 e.next()；拒绝分支 throw 不 next（§八.20）。
 *
 * 字段可见性：迁移把 citations 设为 hidden；只有 onRecordEnrich 确认
 * "超管或（本人 + 内部凭证）" 时才 unhide——Next 历史路由带内部头读取后，
 * 再由 parseStoredCitations 按当前 20 篇授权注册表二次校验。
 */
onRecordCreateRequest(
  (e) => {
    let allow = false;
    try {
      if (!e.record) throw new ApiError(503, "消息记录不可用，请稍后重试");

      /* 测试专用故障注入（生产不设该 env 即为死代码）：验证钩子异常不会被静默放行。 */
      let fault = "";
      try {
        fault = $os.getenv("LEMO_FAULT_AGENT_CITATIONS") || "";
      } catch (err) {
        fault = "";
      }
      if (fault === "verify") throw new ApiError(503, "引用安全校验不可用，请稍后重试");

      let trusted = false;
      try {
        if (e.auth && typeof e.auth.isSuperuser === "function" && e.auth.isSuperuser()) {
          trusted = true;
        } else {
          const internal = $os.getenv("LEMO_INTERNAL_SECRET") || "";
          if (internal) {
            let got = "";
            try {
              const hs = (e.requestInfo().headers) || {};
              got = String(
                hs["x_lemo_internal_key"] || hs["x-lemo-internal-key"] || hs["X-Lemo-Internal-Key"] || ""
              );
            } catch (err) {
              got = "";
            }
            try {
              got = String(e.request.header.get("X-Lemo-Internal-Key") || got);
            } catch (err) {
              /* header.get 不可用时保留 requestInfo 的值 */
            }
            trusted = !!got && $security.sha256(got) === $security.sha256(internal);
          } else {
            /* 本地开放模式：仅为开发便利，不具备防伪造能力；生产不得设置。 */
            trusted = $os.getenv("LEMO_INTERNAL_ALLOW_OPEN") === "1";
          }
        }
      } catch (err) {
        trusted = false;
      }

      if (!trusted) {
        try {
          e.record.set("citations", null);
        } catch (err) {
          throw new ApiError(503, "无法安全清除引用元数据，请稍后重试");
        }
        allow = true;
        return;
      }

      /* 可信写入：hidden 字段不会进入 requestInfo().body 的常规字段集，
         必须用 bindBody + DynamicModel 取回；只有拿到数组才 set，避免把缺省 null 当清空。 */
      try {
        const body = new DynamicModel({ citations: nullArray() });
        e.bindBody(body);
        if (body.citations !== null && body.citations !== undefined) {
          e.record.set("citations", body.citations);
        }
      } catch (err) {
        try {
          e.record.set("citations", null);
        } catch (clearErr) {
          throw new ApiError(503, "无法安全处理引用元数据，请稍后重试");
        }
      }
      allow = true;
    } finally {
      if (allow) e.next();
    }
  },
  "agent_messages"
);

onRecordUpdateRequest(
  (e) => {
    let allow = false;
    try {
      if (!e.record) throw new ApiError(503, "消息记录不可用，请稍后重试");

      let fault = "";
      try {
        fault = $os.getenv("LEMO_FAULT_AGENT_CITATIONS") || "";
      } catch (err) {
        fault = "";
      }
      if (fault === "verify") throw new ApiError(503, "引用安全校验不可用，请稍后重试");

      let trusted = false;
      try {
        if (e.auth && typeof e.auth.isSuperuser === "function" && e.auth.isSuperuser()) {
          trusted = true;
        } else {
          const internal = $os.getenv("LEMO_INTERNAL_SECRET") || "";
          if (internal) {
            let got = "";
            try {
              const hs = (e.requestInfo().headers) || {};
              got = String(
                hs["x_lemo_internal_key"] || hs["x-lemo-internal-key"] || hs["X-Lemo-Internal-Key"] || ""
              );
            } catch (err) {
              got = "";
            }
            try {
              got = String(e.request.header.get("X-Lemo-Internal-Key") || got);
            } catch (err) {
              /* header.get 不可用时保留 requestInfo 的值 */
            }
            trusted = !!got && $security.sha256(got) === $security.sha256(internal);
          } else {
            trusted = $os.getenv("LEMO_INTERNAL_ALLOW_OPEN") === "1";
          }
        }
      } catch (err) {
        trusted = false;
      }

      if (!trusted) {
        /* 客户端改正文时旧引用必须一起清除，避免正文与来源不一致。 */
        try {
          e.record.set("citations", null);
        } catch (err) {
          throw new ApiError(503, "无法安全清除引用元数据，请稍后重试");
        }
        allow = true;
        return;
      }

      try {
        const body = new DynamicModel({ citations: nullArray() });
        e.bindBody(body);
        if (body.citations !== null && body.citations !== undefined) {
          e.record.set("citations", body.citations);
        }
      } catch (err) {
        try {
          e.record.set("citations", null);
        } catch (clearErr) {
          throw new ApiError(503, "无法安全处理引用元数据，请稍后重试");
        }
      }
      allow = true;
    } finally {
      if (allow) e.next();
    }
  },
  "agent_messages"
);

/**
 * 字段可见性：citations 在 schema 层 hidden（API/实时默认不序列化）。
 * 仅超管，或"本人记录 + 内部凭证"（Next 历史路由）恢复序列化；
 * 浏览器持普通用户 token 直读永远拿不到原始引用字段。
 */
onRecordEnrich((e) => {
  try {
    let trusted = false;
    let owner = false;
    try {
      const auth = e.requestInfo?.auth;
      if (auth && typeof auth.isSuperuser === "function" && auth.isSuperuser()) {
        trusted = true;
        owner = true;
      } else if (auth && auth.id && e.record) {
        owner = String(auth.id) === e.record.getString("ownerId");
        const internal = $os.getenv("LEMO_INTERNAL_SECRET") || "";
        if (internal) {
          let got = "";
          try {
            const hs = (e.requestInfo.headers) || {};
            got = String(
              hs["x_lemo_internal_key"] || hs["x-lemo-internal-key"] || hs["X-Lemo-Internal-Key"] || ""
            );
          } catch (err) {
            got = "";
          }
          trusted = !!got && $security.sha256(got) === $security.sha256(internal);
        } else {
          /* 本地开放模式：仅为开发便利，不代表有防伪造能力。 */
          trusted = $os.getenv("LEMO_INTERNAL_ALLOW_OPEN") === "1";
        }
      }
    } catch (err) {
      trusted = false;
      owner = false;
    }
    if (trusted && owner) e.record.unhide("citations");
  } finally {
    e.next();
  }
}, "agent_messages");
