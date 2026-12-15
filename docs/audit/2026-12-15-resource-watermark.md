# 资源水位采样：本机 Docker Desktop（2026-12-15）

> **采样环境：本机 Windows + Docker Desktop（Docker 29.2.1）。这是开发机，不是目标机。**
> 本文所有数字**不等同 2C2G 目标机验收**；目标机项见 §6，必须在服务器上按同一脚本重跑并签字。

## 1. 目的与边界

P4/V1 上线前要回答的问题是「这套服务在 2C2G 上跑得动吗」。本次只做可执行部分：

| 做得到的 | 做不到的（必须目标机） |
| --- | --- |
| 把 RC 的 web 构建产物**容器化起服务**，量真实镜像的 RSS/CPU/冷启动 | 2C2G 物理机的 swap/内存压力、CPU 争抢 |
| 固定采样口径（`scripts/p4-resource-sample.mjs`），结果可复跑、可对比 | 真实用户流量下的水位（本次是空载基线） |
| 验证 knowledge 容器**缺权重时 fail-closed** 的行为与耗时 | knowledge 加载 ONNX 后的 RSS 峰值与 `/healthz` 冷启动 |
| 与清单 §2.2 阈值逐项对表，标出「已测/未测」 | 全栈四容器同时驻留时的主机可用内存 |

## 2. 被测对象

| 项 | 值 |
| --- | --- |
| web 镜像 | `lemo-web:p4-evidence`（`docker build` 于本工作树 HEAD `5b4c3f3`，345MB） |
| 构建参数 | `NEXT_PUBLIC_POCKETBASE_URL=http://127.0.0.1:8090`、`NEXT_PUBLIC_LEMO_BACKEND=real` |
| 运行参数 | `--memory 512m --cpus 1`、`-p 3311:3000`、`LEMO_PB_SERVER_URL=http://host.docker.internal:8090` |
| 开关状态 | `LEMO_AGENT_ENABLED=true`、`LEMO_KNOWLEDGE_ENABLED=true`、`LEMO_KNOWLEDGE_MODE=answer`、`LEMO_AGENT_DIAGNOSTICS=1` |
| 数据面 | 隔离 PocketBase（`%TEMP%\lemo-p4-evidence`，8 条 kits + 8 条适配行夹具，**非生产**） |
| knowledge 镜像 | `lemo-knowledge:p4-evidence`（509MB，**无模型权重**，见 §5） |

> 采样时 `LEMO_KNOWLEDGE_URL` 指向 `lemo-knowledge-p4:8091`，而该容器因缺权重没起来，
> 因此 `diagnostics.index` 显示不可达。这是刻意保留的真实形态：**知识服务不可用时 web 必须照常服务**，
> 且 `knowledge.mode=answer` 下检索失败走「无证据」分支，不影响首页与聊天可用性（见回滚演练 §8）。

## 3. 方法（可复现命令）

```sh
# ① 构建（与生产同一份 Dockerfile；不吃本机 .next）
docker build -t lemo-web:p4-evidence \
  --build-arg NEXT_PUBLIC_POCKETBASE_URL=http://127.0.0.1:8090 \
  --build-arg NEXT_PUBLIC_LEMO_BACKEND=real .

# ② 起服务（512MiB / 1 CPU，与 compose 的 web 配额一致）
docker run -d --name lemo-web-p4 --network lemo-p4-net -p 3311:3000 \
  --memory 512m --cpus 1 \
  -e LEMO_PB_SERVER_URL=http://host.docker.internal:8090 \
  -e LEMO_AGENT_ENABLED=true -e LEMO_KNOWLEDGE_ENABLED=true -e LEMO_KNOWLEDGE_MODE=answer \
  -e LEMO_KNOWLEDGE_URL=http://lemo-knowledge-p4:8091 \
  -e LEMO_AGENT_DIAGNOSTICS=1 -e LEMO_INTERNAL_SECRET=<本机临时值> \
  lemo-web:p4-evidence

# ③ 冷启动 + 10 分钟稳态采样（脚本只读：docker inspect / docker stats --no-stream + 探针）
node scripts/p4-resource-sample.mjs --container lemo-web-p4 \
  --url http://127.0.0.1:3311/ --url http://127.0.0.1:3311/api/agent/diagnostics \
  --cold-start --duration 600 --interval 10 --out %TEMP%\lemo-p4-watermark.json
```

采样口径固定：每 10 秒一次 `docker stats --no-stream`，记录 `CPUPerc` / `MemUsage` / `PIDs`，
冷启动 = **容器 `State.StartedAt` → 首次 HTTP 200**（与清单 §2.2 的「冷启动到 `/healthz` ≤ 60s」对表；
本工作树的 web 没有 `/healthz`，`/healthz` 属 knowledge 服务，因此 web 侧用首页 200 作为可用判据）。

本次实际跑完 60 个样本、墙钟 717 秒（`docker stats` 单次本身要 1–2 秒，属已知开销）。

## 4. 采样结果（web 容器）

| 指标 | 实测 | 说明 |
| --- | --- | --- |
| RSS 峰值 | **78.29 MiB** | 512 MiB 配额的 **15.3%** |
| RSS 均值 | 76.4 MiB | 60 个样本 |
| 内存占比峰值 | 15.3% | `MemPerc` |
| CPU 峰值 / 均值 | **0.05% / 0.00%** | 空载，**不构成性能结论**（见 §4.1） |
| PIDs 峰值 | 11 | node 单进程 + 若干 worker 线程视图 |
| 重启次数 | 0 | `RestartCount=0` |
| OOM | false | `State.OOMKilled=false` |
| 冷启动 → 首页 200（首次运行该镜像） | **22,422 ms** | 采样脚本测；含首次请求冷缓存 |
| 冷启动 → 首页 200（再次启动） | **2,278 ms** | 同口径 curl 轮询，`MODE=answer` |
| 冷启动 → 首页 200（再次启动，`MODE=off`） | **2,681 ms** | 关知识不影响页面可用 |
| 热请求（第二次 `/`） | 50 ms | 稳态 |

### 4.1 必须写清的三个限制

1. **CPU 数字没有意义**：采样期只打 2 个探针 / 10s，没有业务流量。
   `docker stats --no-stream` 的 `CPUPerc` 是极短窗口采样，空载时几乎恒为 0。
   **不能**据此说「CPU 余量充足」。
2. **RSS 是空载基线**：78 MiB 只说明「启动后常驻内存」很小；真实流量下（SSE 流式回答、
   图片/3D 资源、PB 并发拉取）会显著上升，但离 512 MiB 上限仍有很大余量。
3. **22.4s vs 2.3s 的差异**：22.4s 是**该镜像第一次启动**（Next 的 RSC 数据缓存与路由首次编译都冷），
   之后每次启动稳定在 2.3–2.7s。给目标机的建议阈值仍按清单的 60s，**不要**用 2.3s 做容量承诺。

## 5. knowledge 容器：能测的部分（fail-closed）

仓库里**没有**模型权重（`services/knowledge/models/` 只有 `MANIFEST.example.json`；
正式权重是运行时只读挂载，见 compose 的 `${KNOWLEDGE_MODEL_DIR_HOST:-./services/knowledge/models}:/models:ro`），
因此正式模式（`KNOWLEDGE_EMBEDDER=onnx`）的 knowledge 容器在本机**起不来**，这是设计使然：

```sh
docker run -d --name lemo-knowledge-p4 --network lemo-p4-net --memory 512m --cpus 1 \
  -e KNOWLEDGE_MODE=formal -e KNOWLEDGE_EMBEDDER=onnx -e KNOWLEDGE_MODEL_DIR=/models \
  -v "$PWD/docs/help:/app/docs/help:ro" -v "$PWD/services/knowledge/models:/models:ro" \
  lemo-knowledge:p4-evidence
```

实测：`StartedAt 17:04:19.759Z → FinishedAt 17:04:21.778Z`，
**2.02 秒内退出（exit 1，非 OOM）**，日志尾部：

```text
knowledge.embedding.EmbeddingError: 缺少 MANIFEST.json：/models
```

**这是正面证据**：缺权重时服务拒绝启动而不是降级成无向量服务（fail-closed），
且失败很快、不会把 512 MiB 配额耗在重试上。
**但 `/healthz` 冷启动（清单 §2.2 的 ≤60s）与 knowledge RSS 峰值（≤512 MiB）因此未测**——见 §6。

## 6. 与 2C2G 阈值对表

阈值来源：`docs/audit/2026-12-14-v1-production-checklist.md` §2.2。

| 清单项 | 阈值 | 本机实测 | 判定 |
| --- | --- | --- | --- |
| web RSS 峰值 | ≤ 512 MiB（其配额） | 78.29 MiB（15.3%） | ✅ 本机通过 |
| 冷启动 → 可用 200 | ≤ 60s | 首次 22.4s / 再次 2.3–2.7s | ✅ 本机通过 |
| OOM / 非预期重启 | 30 分钟 0 次 | 0 / 0（本次仅 12 分钟） | ⚠ 时长不足 30min |
| 主机 CPU 5 分钟均值 | ≤ 70% | 空载 0.00% | — 无流量，不适用 |
| knowledge RSS 峰值 | ≤ 512 MiB | **未测**（无权重） | ❌ 待目标机 |
| 冷启动 → `/healthz` 200 | ≤ 60s | **未测**（同上） | ❌ 待目标机 |
| 全栈容器配额之和 | ≤ 1.6 GiB | compose 配置口径 web 512 / PB 384 / knowledge 512 / worker 128 = 1.5 GiB | ⚠ 仅配置核对，非实测 |
| 主机可用内存（常驻后） | ≥ 250 MiB | 未测 | ❌ 待目标机 |
| 交换抖动 `si/so` | 接近 0 | 未测 | ❌ 待目标机（Windows 无对应 cgroup 指标） |
| 磁盘剩余 | ≥ 2 GiB | 未测 | ❌ 待目标机 |

> **结论只能写**：「web 容器在 512 MiB / 1 CPU 限制下，空载 RSS 78 MiB、冷启动首次 22.4s / 后续 ~2.3s，
> 本机口径下没有 OOM 与重启；knowledge 侧因缺权重未测」。**不得**写成「2C2G 验收通过」。

## 7. 目标机待测项（2C2G 必做）

- [ ] 在服务器上用同一脚本重跑：`node scripts/p4-resource-sample.mjs --container lemo-web --container lemo-pocketbase --container lemo-knowledge --url https://<域名>/ --cold-start --duration 1800 --interval 10`
      （30 分钟 soak，覆盖清单的 30min OOM 要求）。
- [ ] knowledge 侧：挂上正式权重后测 `/healthz` 冷启动与 RSS 峰值（ONNX 加载是 2C2G 的主要风险点，历史 34.7s）。
- [ ] 记录 `docker compose ps` 四容器同时驻留时的 `MemAvailable`、`memory.peak`、swap `si/so`（清单 §2.1 的命令）。
- [ ] 真实流量（或等效压测）下的 CPU 5 分钟均值与 SSE 并发到达 `LEMO_AI_MAX_CONCURRENT=2` 时的表现。
- [ ] 与本次基线对比：web RSS 若显著高于 78 MiB，先查是不是 3D/图片/SSE 缓存导致，而不是直接扩配额。

## 8. 附：数据与清理

- 原始采样 JSON：`%TEMP%\lemo-p4-watermark.json`（含 60 条样本，未入库；构建产物与临时数据按仓库守则不提交）。
- 采样后清理：`docker rm -f lemo-web-p4 lemo-knowledge-p4`、`docker network rm lemo-p4-net`、
  停掉隔离 PB、删 `%TEMP%\lemo-p4-evidence`。
