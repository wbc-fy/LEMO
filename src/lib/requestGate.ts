/**
 * 请求闸门（V3.1.1）：给"只接最后一次响应"的异步竞态一个可单测的最小件。
 *
 * 用法（身份隔离的关键动作是登出时 invalidate）：
 *   const gate = useRef(createRequestGate());
 *   const token = gate.current.begin();       // 发起请求前取号
 *   await fetch(...);
 *   if (!gate.current.isCurrent(token)) return; // 期间有更新的请求 → 丢弃
 *   setState(...);
 *   // 登出 / 换号 / 卸载：gate.current.invalidate()
 *
 * 为什么不能只写 `if (my !== seq.current)` 就完事：登出分支往往直接 return，
 * 没人递增 seq，在途请求回来时序号仍然"相等"，于是把上一个身份的数据写回页面。
 * invalidate() 就是为了让这个分支也显式作废在途请求。
 */
export interface RequestGate {
  /** 开始一次请求，返回本次令牌（递增）。 */
  begin(): number;
  /** 令牌仍是最新一次 begin 的结果。 */
  isCurrent(token: number): boolean;
  /** 作废所有在途令牌（登出 / 换号 / 卸载）。 */
  invalidate(): void;
}

export function createRequestGate(): RequestGate {
  let current = 0;
  return {
    begin() {
      current += 1;
      return current;
    },
    isCurrent(token: number) {
      return token === current;
    },
    invalidate() {
      current += 1;
    },
  };
}
