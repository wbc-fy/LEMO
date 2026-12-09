# P2-F 合并与本地运行验收记录（2026-12-10）

> 本次记录：PR #138 合并、main CI、以及"**本地运行验收完成**"的定位。
> 本记录**不**代表生产整机容量验收完成，也不解除 4C4G / 独立节点部署要求。

## 1. 合并事实

| 项 | 值 |
| --- | --- |
| PR | [#138](https://github.com/wbc-fy/LEMO/pull/138) |
| 审查基准 HEAD | `a09d9c7871f2adb522339d7cf74f086f8dfadec1` |
| CI（合并前） | [run 48404243421](https://github.com/wbc-fy/LEMO/actions/runs/48404243421) 七项全绿 |
| 合并方式 | merge commit（未 squash） |
| **合并 SHA** | **`27726f900ce209245c88f1ad77ac84c5bc0c80d7`** |
| main CI（合并后） | [run 48410631478](https://github.com/wbc-fy/LEMO/actions/runs/48410631478) 七项全绿 |
| 生产部署 | **未执行**（禁止） |

## 2. 所有者当轮授权原文要点

- 批准 PR #138 合并；
- 确认采用 CRLF 方案：`.gitattributes` 固定 `docs/help/*.md` 检出行尾，保留 20 篇正式语料原授权字节与 SHA-256；
- 不授权修改文档内容、授权哈希、Embedding 模型、Hybrid v4 与检索参数；
- 禁止生产部署。

CRLF 方案与 20/20 原授权字节一致的证据见 [P2-F 最终验收](2026-12-10-knowledge-p2f-final-acceptance.md) §F2 与
`docs/audit/experiments/p2f-formal-index-2026-12-10/manifest.json`。

## 3. 定位：本地运行验收完成

**已完成（本地 / 隔离容器）**：

- Linux 容器内构建的 formal 索引：20 docs / 59 chunks / 59 vectors，`auth_health=ok`、`mode=formal`、
  Hybrid v4 指纹与 `index_version` 与冻结值一致；
- 核心集 23/25、回归 11/12、负例 20/20（与 P1-B 正式基线一致）；
- 2C2G / 4C4G 两组联合运行（真实 Next + PB + 知识服务 + 隔离 fake provider）：
  answer 组知识回合 p95 119ms / 90.5ms，off 组知识网络请求 0/0，无 OOM/重启；
- 并发（双用户 200×2、同用户超限 429）、取消不泄漏槽、知识断开降级、索引版本异常降级；
- 81 次 soak 无 OOM，内存峰值趋稳（**短窗口，不等于长期无泄漏**）。

**未完成 / 仍未通过**：

- 真实生成模型质量评测（P2-G 才做；本轮 fake provider 不代表回答质量）；
- 生产整机容量验收：本轮是**独立容器配额**下的联合运行，不是父级共享 cgroup，也不是整机压测；
- 4C4G / 独立节点部署要求**继续有效**，2C2G 通过不取消该要求。

## 4. 与 P2-G 的衔接

- P2-G 工作树：`E:\LEMO-knowledge-p2g`，分支 `feat/knowledge-p2g`，基线即本次合并 SHA；
- P2-G 只做真实模型评测准备，不扩建检索设施，不改语料/参数/模型；
- 真实模型评测在获得合规测试凭据前保持 **BLOCKED**（见
  [凭据与许可审查](2026-12-10-p2g-credential-review.md)）。
