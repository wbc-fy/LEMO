# 生产发版记录（2026-12-08）

> 授权：所有者当轮明示「先发版吧」。
> 范围：只部署，不改代码功能、不改业务数据；配置改动仅限生产 `.env` 的 6 个安全键。
> 结论：**发版成功**，`main` @ `d5ab1f6` 已上线，部署后验证通过。

## 1. 发版前后状态

| 项 | 发版前 | 发版后 |
| --- | --- | --- |
| 服务器 `/opt/lemo` HEAD | `f8d39ec` | **`d5ab1f6`** |
| 落后提交数 | 73 | 0 |
| 容器 | pb/web/caddy/backup/worker 均 Up | 全部 Up，`lemo-pocketbase-1` healthy |
| 迁移 | — | 105 条全量迁移执行，`✓ 14 个业务集合齐备` |
| web | — | `✓ Ready in 1491ms` |

## 2. 发版前闸门（全部通过后才构建）

| 闸门 | 结果 |
| --- | --- |
| 迁移演练（本地，PB 0.40.5） | `MIGRATION DRILL PASS`（全新库 + 存量升级） |
| 恢复演练（本地，PB 0.40.5） | `RESTORE DRILL PASS`（计数/ID/字段/文件 SHA-256 一致） |
| 服务器端预检 | 首轮 6 项 FAIL → 补配置后 **28/28 PASS** |
| 本地闸门（main CI） | PR checks + Android app 全绿 |

### 2.1 补齐的生产 `.env`（6 键）

| 键 | 值/来源 | 说明 |
| --- | --- | --- |
| `LEMO_SECURITY_STRICT` | `1` | 严格模式；Turnstile secret 已存在，不会 fail-open |
| `LEMO_RATE_LIMITS_ENABLED` | `1` | PB 限流开启 |
| `ADMIN_USER_ID` | `luszhz0tdsq0dzi` | 服务器内部只读查询得到（`isAdmin=true`、`verified=true`），未输出凭据 |
| `LEMO_ADMIN_ALLOW_IPS` | `127.0.0.1 ::1` | 只允许 SSH 隧道进后台 |
| `LEMO_BACKUP_ACL_VERIFIED` | `1` | 所有者确认 SSE 已开；匿名访问 403 + AK 无 ACL 读权限（最小权限）为客观旁证 |
| `LEMO_ALLOW_DEMO` | `0` | compose 默认是 `1`，必须显式关闭 |

改前均留 `.env.bak.<时间戳>` 备份；`LEMO_SECURITY_STRICT` 因首次追加时丢失，单独补写并核对计数为 1。

## 3. 发版过程中的两个真实故障

### 3.1 预检读取的 compose 是旧版（已解决）

`deploy.mjs` 的预检在 `git pull` **之前**执行，服务器当时仍停在 `f8d39ec`，其 compose 没有这 6 个键的声明，
导致 `pocketbase:security-strict` 等 6 项必然 FAIL。

处理：先只做代码快进（`git fetch && git merge --ff-only`，不重启容器、不跑迁移），让预检读到新 compose，再发版。
脚本自带 `DIRTY_TREE` 保护，快进前确认服务器工作区干净。

### 3.2 预检永远判 `backup:verified` 缺失（已修复并合并）

backup 容器实际消费 `RCLONE_CONFIG_OSS_ACCESS_KEY_ID/SECRET_ACCESS_KEY`，而 `deploy-checks.mjs` 只读
`OSS_BACKUP_AK/SK` → 恒为空 → 永远 FAIL，形成“配置齐全也发不了版”的死锁。

处理：PR #124（`fix: 预检兼容 backup 的 rclone 凭据命名`）改为两种命名兼容，占位符判定不变；
新增 2 例回归测试；合并后 `main` @ `d5ab1f6` 再发版。

## 4. 部署后验证（外部网络）

| 项 | 结果 |
| --- | --- |
| 首页 | `200` |
| 安全头 | HSTS / nosniff / XFO=DENY / `frame-ancestors 'none'` / Referrer / Permissions 全在 |
| 外部 `https://api.lemo67.com/_/` | **404**（白名单生效） |
| 游客错误口令连发 12 次 | 前 10 次 `400`，随后 **`429`**（限流生效） |
| `app-version.json` | `latestVersionCode: 1` 未变 |
| 生产 3D `/build/lm01`（`prefers-reduced-motion: reduce`） | **零件可见**，无 console 报错（截图 `prod-3d-reduced.png`）；R01 修复已随站点生效 |
| PB 日志 | `Server started at`、`✓ 14 个业务集合齐备`、`setup.mjs 数据引导完成`，无 ERR/panic |
| web 日志 | `✓ Ready in 1491ms` |
| 三查 | pocketbase / web / worker 三行全 ✓（容器镜像 == 最新镜像） |

### 4.1 Worker 容器运行态（Runbook §3）

| 检查 | 结果 |
| --- | --- |
| `ReadonlyRootfs` | `true` |
| `CapDrop` | `[ALL]` |
| `PidsLimit` | `128` |
| `SecurityOpt` | `[no-new-privileges:true]` |
| `Init` | `true` |
| 运行用户 | uid `1000`（非 root） |
| 写根文件系统 | **DENIED**（预期） |
| 写 `/tmp` | `ok`（tmpfs 可写） |
| worker 启动日志 | `ev:start`，`executor:child`、`taskTimeoutMs:600000`、复杂度上限均生效 |

## 5. 回滚方式

```bash
ssh root@60.205.4.163
cd /opt/lemo
git log --oneline -5            # 找上一个发版提交（f8d39ec）
git checkout f8d39ec
docker compose up -d --build    # 或按 Runbook §2 回滚镜像
```

- 配置回滚：还原 `.env.bak.<时间戳>` 后 `docker compose up -d --force-recreate pocketbase web`。
- 数据回滚：本次只跑向前迁移，未删除数据；如需回退数据，按 `restore-drill` 验证过的路径恢复。

## 6. 发版后仍待办（不在本次范围）

1. 正式签名 APK（需所有者 keystore/secrets）→ 再同步 `app-version.json`。
2. Android 真机 A1–A12（含 reduced-motion 复验、真实 OSS 下载）。
3. R-11 并发上界压测；R-16 的 seccomp/user-namespace/每用户队列。
4. demo 历史账号处置（`LEMO_ALLOW_DEMO=0` 只阻止新建/重建，不封存量）。

## 7. 声明

本记录不含任何密钥、口令、token、AK/SK；配置值只记录非敏感项（严格模式开关、管理员 id、回环白名单）。
