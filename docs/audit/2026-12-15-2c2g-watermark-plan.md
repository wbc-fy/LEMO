# 2C2G 资源水位：目标机执行清单（2026-12-15）

> **状态：目标机执行清单，本工作树未执行。** 本地开发机（Windows + Docker Desktop）的实测数据已归档在
> [2026-12-15-resource-watermark.md](2026-12-15-resource-watermark.md)，本文**不重复跑**本机采样；
> 本文只定义在**生产目标机**（2 vCPU / 2 GiB）上怎么采、采多久、阈值多少、证据放哪。
>
> **阈值来源**：[V1 生产部署清单](2026-12-14-v1-production-checklist.md) §2.2（本文逐项沿用，不改数字）。
> **前置事实**：2026-12-13 只读核验记录目标机为 2 vCPU、内存约 **1.70 GiB**、采样时可用约 **0.65 GiB**
> （见 [V1.0 生产条件核验](2026-12-13-v1-production-check.md)）。这是“2C2G”必须先看的现实约束：
> 结论只能写“**本清单负载下通过**”，不得写“容量充足”。

## 1. 目的与边界

| 要回答 | 做法 |
| --- | --- |
| 全栈常驻后主机还有多少可用内存？ | `free -m` / `/proc/meminfo` 的 `MemAvailable`，30 分钟 × 每分钟 |
| 各容器真实用量与峰值？ | `docker stats --no-stream` × 10s；cgroup `memory.peak` / `memory.max_usage_in_bytes` |
| 有没有 OOM / 非预期重启？ | `docker inspect` 的 `State.OOMKilled`、`RestartCount`，开始/结束各一次 |
| knowledge 冷启动（ONNX 加载）是否 ≤ 60s？ | 重建 knowledge 容器 → 轮询 `/healthz` 200，记毫秒 |
| CPU / swap 是否异常？ | `vmstat`、`/proc/vmstat` 的 `pswpin/pswpout`、`/proc/loadavg` |
| 知识回合/检索延迟？ | 可选：零生成模型调用的 `POST /v1/retrieve` 采样（需所有者同意） |

**不做**：不在目标机 `npm run build`、不 `docker compose down -v`、不删卷、不改配置、不压测生成模型
（生成模型调用会烧费用，且不属于“资源水位”）。采样窗口内**不得发版**。

## 2. 目标机与前置条件

| 项 | 要求 | 记录 |
| --- | --- | --- |
| 主机 | 2 vCPU / 2 GiB（实际 1.70 GiB 可用内存需注明） | `lscpu`、`free -m`、`uname -a` |
| compose 工程 | `/opt/lemo`（以实际为准），web/pocketbase 常开 | `docker compose ps`、`docker compose images` |
| knowledge | 已挂载正式权重与两个库（help + models）；`/healthz` 可 200 | `docker compose exec -T knowledge ...` |
| 发版状态 | 已记录 `lemo-web:latest` 与 `lemo-web:prev-<ts>` 镜像 ID | `docker image inspect` |
| 备份 | 最近 PB 备份 < 24h | `docker compose exec -T pocketbase ls -t /pb/pb_data/backups \| head -1` |
| 批准 | 所有者批准采样窗口（30 分钟）与是否允许 `/v1/retrieve` 采样 | 聊天/工单编号 |
| 执行人 | 运维执行，第二人复核原始文件 | 姓名占位 |

## 3. 采样方案（30 分钟）

> 建议顺序：**先冷启动，再 30 分钟稳态**。冷启动会重启容器，必须在 soak 之前做，避免污染稳态样本。

### 3.1 准备结果目录

```sh
cd /opt/lemo
TS=$(date +%Y%m%d%H%M)
D=/opt/lemo/backups/2c2g-watermark-$TS
mkdir -p "$D/raw"
echo "# 2c2g watermark $TS" | tee "$D/raw/README.txt"
date -Is | tee -a "$D/raw/README.txt"
docker compose ps | tee "$D/raw/compose-ps.txt"
docker compose images | tee "$D/raw/compose-images.txt"
```

### 3.2 冷启动 → `/healthz` 200（≤ 60s 阈值）

```sh
# 仅重建 knowledge（不 --build；回滚/采样都不允许重建镜像）
docker compose up -d --no-build --force-recreate knowledge
START=$(date +%s%3N)
for i in $(seq 1 240); do
  if docker compose exec -T knowledge \
      python -c "import json,urllib.request;print(json.load(urllib.request.urlopen('http://127.0.0.1:8091/healthz'))['status'])" \
      2>/dev/null | grep -q ok; then
    END=$(date +%s%3N); echo "healthz_ms=$((END-START))" | tee "$D/raw/coldstart-knowledge.txt"; break
  fi
  sleep 0.5
done
[ -f "$D/raw/coldstart-knowledge.txt" ] || echo "healthz_ms=TIMEOUT" | tee "$D/raw/coldstart-knowledge.txt"

# 同时记 web 首页可用时间（外部 URL 更接近用户路径）
S2=$(date +%s%3N)
until curl -fsS -o /dev/null "https://<你的域名>/"; do sleep 0.5; done
E2=$(date +%s%3N); echo "web_home_ms=$((E2-S2))" | tee "$D/raw/coldstart-web.txt"
```

记录 `/healthz` 完整 JSON（含 `index_version`、`retrieval_config_sha256`、`secondary` 是否为 null）：

```sh
docker compose exec -T knowledge \
  python -c "import json,urllib.request;print(json.dumps(json.load(urllib.request.urlopen('http://127.0.0.1:8091/healthz')),ensure_ascii=False,indent=2))" \
  | tee "$D/raw/healthz.json"
```

### 3.3 主机水位（30 分钟，每分钟一次）

```sh
for i in $(seq 1 30); do
  date -Is
  free -m
  vmstat 1 2 | tail -1
  awk '/^(MemAvailable|SwapFree|SwapTotal|Committed_AS):/{print}' /proc/meminfo
  cat /proc/loadavg
  echo '---'
  sleep 60
done | tee "$D/raw/host-watermark.log"
```

- `vmstat` 最后一列是 `si/so`（swap in/out），持续非 0 = 内存不足。
- `MemAvailable` 是“还能用多少”的权威口径（不是 `free` 的 free 列）。

### 3.4 容器水位与配额（30 分钟，每 10 秒一次）

```sh
for i in $(seq 1 180); do
  date -Is
  docker stats --no-stream --format '{{.Name}} cpu={{.CPUPerc}} mem={{.MemUsage}} mempct={{.MemPerc}} pids={{.PIDs}}'
  echo '---'
  sleep 10
done | tee "$D/raw/docker-stats.log"
```

> `docker stats --no-stream` 单次本身要 1–2 秒（已知开销），180 次约 35–40 分钟墙钟；
> 若要求严格 30 分钟，把循环改成 150 次并在 README 写明实际时长。**不要**为了凑时长删样本。

### 3.5 cgroup 峰值与配额

```sh
{
  for c in $(docker compose ps -q); do
    id=$(docker inspect -f '{{.Id}}' "$c")
    name=$(docker inspect -f '{{.Name}}' "$c")
    echo "== $name id=$id"
    # cgroup v2（常见路径，按发行版二选一）
    cat "/sys/fs/cgroup/system.slice/docker-$id.scope/memory.peak" 2>/dev/null \
      || cat "/sys/fs/cgroup/docker/$id/memory.peak" 2>/dev/null \
      || true
    # cgroup v1 回退
    cat "/sys/fs/cgroup/memory/docker/$id/memory.max_usage_in_bytes" 2>/dev/null || true
    # 限额与当前值
    cat "/sys/fs/cgroup/system.slice/docker-$id.scope/memory.max" 2>/dev/null \
      || cat "/sys/fs/cgroup/docker/$id/memory.max" 2>/dev/null \
      || cat "/sys/fs/cgroup/memory/docker/$id/memory.limit_in_bytes" 2>/dev/null || true
  done
} | tee "$D/raw/cgroup-peak.txt"
```

> cgroup 路径随 systemd/容器运行时版本不同而不同；**找不到路径就把 `ls` 结果也留档**，不要填造数字。

### 3.6 OOM / 重启（开始与结束各一次）

```sh
docker inspect -f '{{.Name}} oom={{.State.OOMKilled}} restarts={{.RestartCount}} status={{.State.Status}} started={{.State.StartedAt}}' \
  $(docker compose ps -q) | tee "$D/raw/inspect-start.txt"
# ... 30 分钟采样结束后再跑一次，输出到 inspect-end.txt
```

### 3.7 知识检索延迟（可选，需所有者同意；零生成模型调用）

只在 owner 明确同意时执行；不调用生成模型、不计费：

```sh
for i in $(seq 1 50); do
  S=$(date +%s%3N)
  curl -fsS -o /dev/null -X POST http://127.0.0.1:8091/v1/retrieve \
    -H "Content-Type: application/json" \
    --data-binary '{"query":"发布笔记最多几张图","top_k":5}'
  E=$(date +%s%3N); echo "retrieve_ms=$((E-S))"
  sleep 1
done | tee "$D/raw/retrieve-latency.log"
```

> 若 knowledge 只在内网/容器网络，用 `docker compose exec -T knowledge` 内的 python 发请求，别从公网打。
> 这条不是必须项；**没有做就写“未采样”**，不要用历史数字顶替。

## 4. 阈值（沿用清单 §2.2，不改数字）

| 指标 | 阈值 | 采样方式 | 判定 |
| --- | --- | --- | --- |
| 主机可用内存（全栈常驻后） | ≥ 250 MiB | `MemAvailable` 30 分钟最低值 | 低于则不得开答案模式 |
| 全栈容器配额之和 | ≤ 1.6 GiB | compose 配置核对（web 768 / PB 384 / knowledge 512 / worker 128 为参考） | 配置口径，非实测 |
| knowledge RSS 峰值 | ≤ 512 MiB（其配额） | cgroup `memory.peak` / `docker stats` 最大 `MemUsage` | 超限先降并发，不靠扩容掩盖 |
| OOM / 非预期重启 | 30 分钟 soak 内 **0** | `OOMKilled=false`、`RestartCount` 不增长 | 任意一次即不合格 |
| 冷启动到 `/healthz` 200 | ≤ 60s | 3.2 的 `healthz_ms` | 2C2G 上 ONNX 加载是主要风险（历史 34.7s） |
| 知识回合 p95 | ≤ 1500ms（硬门槛） | 端到端指标（`agent_usage_requests.knowledgeMetrics.timings`）或近似采样 | 目标 ≤ 500ms；冷/热分列 |
| 检索 p95 | ≤ 500ms（目标） | 3.7（若采样）或服务端指标 | 硬门槛看端到端知识回合 |
| 主机 CPU 5 分钟均值 | ≤ 70% | `/proc/loadavg` + `vmstat`；持续 > 90% 超 60s 不合格 | 空载数字不能证明余量 |
| 磁盘剩余 | ≥ 2 GiB | `df -h /opt/lemo /var/lib/docker` | 含索引、备份、日志轮转 |
| 交换抖动 | `si/so` 接近 0 | `vmstat` 的 si/so、`/proc/vmstat` 的 `pswpin/pswpout` 差值 | 持续换页视为内存不足 |

> **结论写法**：只能写“上述负载下通过/不通过”。**不得**写“2C2G 容量充足”；也不得用本机
> `2026-12-15-resource-watermark.md` 的 78 MiB 数字代替目标机结果。

## 5. 留证格式与存放

```
/opt/lemo/backups/2c2g-watermark-<ts>/
├── raw/
│   ├── README.txt            # 时间、执行人、主机、命令版本、实际采样时长
│   ├── compose-ps.txt / compose-images.txt
│   ├── coldstart-knowledge.txt / coldstart-web.txt / healthz.json
│   ├── host-watermark.log
│   ├── docker-stats.log
│   ├── cgroup-peak.txt
│   ├── inspect-start.txt / inspect-end.txt
│   └── retrieve-latency.log  # 可选，未做则无此文件
├── SUMMARY.md                # 按 §4 阈值逐项填实测/判定/证据文件
└── SHA256SUMS                # sha256sum raw/* SUMMARY.md
```

- 服务器上的原始目录保留 90 天；**提交仓库的只有脱敏后的 `SUMMARY.md` + `SHA256SUMS` + 必要节选**。
- 日志脱敏：不带 `LEMO_AI_API_KEY`、`LEMO_INTERNAL_SECRET`、SMTP/OSS 凭据；
  `printenv` 只取开关项（`LEMO_*_ENABLED`、`MODE`、`GRAY_PERCENT`、`FALLBACK_MODEL` 等），**不要整份 env 落盘**。
- 每份证据标注采集时间、主机、容器镜像 ID（`docker inspect` 的 `.Image`）。
- 结论页签字：执行人、复核人、所有者；写明“未执行项”而不是留空。

## 6. 与本地已测数据的关系（不重复跑本机）

| 本机已测（[resource-watermark](2026-12-15-resource-watermark.md)） | 目标机是否已有结论 |
| --- | --- |
| web 容器 RSS 峰值 78.29 MiB（512 MiB 配额 15.3%）、均值 76.4 MiB | ❌ 未测，需目标机全栈常驻后重测 |
| web 冷启动首页 200：首次 22.4s / 后续 2.3–2.7s | ❌ 未测；目标机按 60s 阈值 |
| 12 分钟内 0 OOM / 0 重启 | ⚠ 时长不足 30min；目标机必须 30 分钟 |
| knowledge 缺权重时 **2.02s fail-closed 退出**（正面证据） | 不代表有权重时的 `/healthz` 冷启动与 RSS |
| CPU 空载 0.00% | ❌ 无业务流量，不构成结论 |
| 主机 MemAvailable / swap / 磁盘 / cgroup peak | ❌ 本机（Windows）无对应指标，全部待目标机 |

**动作**：本机数据只作为“web 空载基线”对照；目标机若 web RSS 显著高于 78 MiB，先查 3D/图片/SSE 缓存，
不要第一时间扩配额。

## 7. 执行后的判定模板（填在 SUMMARY.md）

```markdown
# 2C2G 水位结论（<日期>）

- 主机：<CPU> / <内存>；镜像：web=<id>、pb=<id>、knowledge=<id>
- 采样：<开始> → <结束>，实际 <分钟>；样本：host <n> 条 / docker stats <n> 条
- 负载说明：<空载 / 灰度流量 / 是否调用 /v1/retrieve>；生成模型调用：0 次

| 指标 | 阈值 | 实测 | 证据文件 | 判定 |
| --- | --- | --- | --- | --- |
| MemAvailable 最低 | ≥250 MiB | | host-watermark.log | 通过/不通过 |
| knowledge RSS 峰值 | ≤512 MiB | | cgroup-peak.txt / docker-stats.log | |
| OOM / 重启 | 0 | | inspect-*.txt | |
| /healthz 冷启动 | ≤60s | | coldstart-knowledge.txt | |
| CPU 5 分钟均值 | ≤70% | | host-watermark.log / loadavg | |
| swap si/so | 接近 0 | | host-watermark.log | |
| 磁盘剩余 | ≥2 GiB | | df 输出 | |

结论：本清单负载下 <通过/不通过>；未执行项：<列出>；后续动作：<降并发/关 answer/关 knowledge/扩容提案>。
```

## 8. 禁止事项

- ❌ 采样窗口内发版、改配置、跑 `npm run build`、`docker compose down -v`、删卷；
- ❌ 为凑阈值删样本/改日志/手抄数字；找不到 cgroup 路径就用“未采集”如实标注；
- ❌ 把服务器整份 `env`、含凭据的输出、用户数据写进日志或提交仓库；
- ❌ 用本机 Docker Desktop 数字或历史引用的数字冒充目标机结果；
- ❌ 把“本清单负载下通过”写成“容量充足/可无限放量”。

## 9. 签字

| 项 | 负责人 | 日期 | 结论 |
| --- | --- | --- | --- |
| 采样执行（§3） | （待填） | | |
| 原始文件复核（§5） | （待填） | | |
| 阈值判定（§4） | （待填） | | |
| 所有者签收 | （待填） | | |
