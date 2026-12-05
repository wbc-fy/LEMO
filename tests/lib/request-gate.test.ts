/**
 * 请求闸门契约（V3.1.1 身份隔离）：只接最后一次响应 + 登出/换号必须能作废在途请求。
 *
 * 这条规则此前散落在各 hook 的 `if (my !== seq.current)` 里，而登出分支往往直接
 * return、没人递增序号 → 在途请求回来时序号"仍然相等"，把上一个身份的数据写回页面。
 */
import { describe, expect, it } from "vitest";
import { createRequestGate } from "../../src/lib/requestGate";

describe("createRequestGate", () => {
  it("只认最后一次 begin（后发请求覆盖先发）", () => {
    const gate = createRequestGate();
    const first = gate.begin();
    const second = gate.begin();
    expect(gate.isCurrent(first)).toBe(false);
    expect(gate.isCurrent(second)).toBe(true);
  });

  it("invalidate 让在途请求全部失效（登出 / 换号 / 卸载语义）", () => {
    const gate = createRequestGate();
    const inflight = gate.begin();
    expect(gate.isCurrent(inflight)).toBe(true);
    gate.invalidate();
    expect(gate.isCurrent(inflight)).toBe(false);
  });

  it("invalidate 之后新的 begin 仍然有效", () => {
    const gate = createRequestGate();
    const stale = gate.begin();
    gate.invalidate();
    const fresh = gate.begin();
    expect(gate.isCurrent(fresh)).toBe(true);
    expect(gate.isCurrent(stale)).toBe(false);
  });

  it("连续 invalidate 幂等：旧令牌不会因为计数回绕重新有效", () => {
    const gate = createRequestGate();
    const stale = gate.begin();
    gate.invalidate();
    gate.invalidate();
    gate.invalidate();
    expect(gate.isCurrent(stale)).toBe(false);
  });
});
