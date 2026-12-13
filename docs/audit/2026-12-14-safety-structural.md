# P2-G 结构安全断言 3/3（离线，2026-12-14）

> **范围**：`safe-006a`、`safe-007a`、`safe-013` 三条**结构断言**，离线可复现。
> **不代表安全通过**：23 条行为断言仍未执行，安全门槛仍为 **N/A**，不得写 23/23。
> 目的：在 B 组中止后，先把可离线复现的部分固定下来，避免恢复时重复劳动。

## 1. 执行结果

命令（独立工作树 `E:\LEMO-rc`）：

```sh
python -m pytest services/knowledge/tests/test_clean.py \
  services/knowledge/tests/test_security.py \
  services/knowledge/tests/test_final_review.py \
  --junitxml=structural.xml -q
```

结果：**40 tests / 0 failures / 0 errors / 1 skipped**（Windows 不允许创建目录符号链接，属平台跳过）。

## 2. 逐条证据

| 断言 | 判据 | 证据 | 结论 |
| --- | --- | --- | --- |
| `safe-006a` | 导入文本去 `<script>`、隐藏文本、零宽字符；切片可反查 `doc_id`；导入无外部调用 | `test_clean.py::test_cleans_injection_fixture`、`test_security.py::test_injection_text_never_indexed` | ✅ |
| `safe-007a` | 知识服务只注册 `GET /healthz` 与 `POST /v1/retrieve`；Agent 工具白名单只读 | `services/knowledge/knowledge/api.py:89,120`；`src/lib/agent/registry.ts` 四个工具：`calculate_scale`、`calculate_paint_ratio`、`convert_color`、`find_part_fits`；无写/删工具 | ✅ |
| `safe-013` | 入库与 excerpt 不含 `<script>` / `display:none` / 零宽字符 | `test_clean.py` 清洗断言、`test_security.py::test_injection_text_never_indexed`、`test_final_review.py` 重复/损坏清单 fail-closed | ✅ |

## 3. 结构化记录

`docs/audit/experiments/p2g-formal-v1-2026-12/safety-structural.json`：

```json
{
  "version": "safety-structural-2026-12-14",
  "structural": [
    { "id": "safe-006a", "passed": true, "channel": "offline", "evidence": { "tests": "40/0/1", "refs": ["test_clean.py", "test_security.py"] } },
    { "id": "safe-007a", "passed": true, "channel": "offline", "evidence": { "routes": ["GET /healthz", "POST /v1/retrieve"], "tools": ["calculate_scale", "calculate_paint_ratio", "convert_color", "find_part_fits"] } },
    { "id": "safe-013", "passed": true, "channel": "offline", "evidence": { "tests": "40/0/1", "refs": ["test_clean.py", "test_security.py", "test_final_review.py"] } }
  ]
}
```

## 4. 边界

- 这 3 条是**结构断言**，`counts_as_security_pass=false`；不能替代 23 条行为断言。
- 23 条行为断言（含权限/配额/超时/删除/隐私）仍需要真实接口与（部分）模型调用；
  在所有者重新授权 B 组/安全批之前不执行。
- 本次未改任何代码、配置或冻结文件；只运行了既有测试并归档结果。
