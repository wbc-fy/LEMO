# 生产安全验收 Runbook（V3.0 第一批 · 合并后）

> 适用：`main` @ `dba650f` 之后的生产上线前验收。
> 执行人：**项目所有者 / 运维**。本文件只给操作、命令、判据与回滚，**不包含任何密钥**。
> 边界：本仓 CI 已证明代码行为；生产配置、凭据、第三方控制台状态必须由人工按下表复核。
> 关联：[SECURITY-MANUAL-ACCEPTANCE.md](../SECURITY-MANUAL-ACCEPTANCE.md) §7、
> [ALPHA_ACCEPTANCE.md](../mobile/ALPHA_ACCEPTANCE.md)、[DEPLOY.md](../DEPLOY.md)。

## 0. 通用约定

| 项 | 约定 |
| --- | --- |
| 记录位置 | 每步结果记入 `docs/OPERATIONS.md` 的本轮验收小节或团队知识库；**证据截图不入公开仓库**（含主机名/IP 的除外） |
| 密钥 | 只在服务器 `/opt/lemo/.env`；命令行不 `echo` secret；验收记录只写“已配置/未配置” |
| 变更窗口 | 任一步 FAIL → 停止后续步骤，按“回滚”列处理，不带病上线 |
| 回滚优先 | 配置可回滚 → 镜像可回滚 → 数据恢复（最后手段，需按 §4 演练过的路径） |
| 观测 | 每步前后看 `docker compose ps`、`docker compose logs --tail=100 <svc>`、`curl -I` |

环境变量（执行前 `cd /opt/lemo` 并 `set -a; . ./.env; set +a`，`set +a` 后不要在终端 echo）：

```
DOMAIN=<生产主域，例如 lemo67.com>
API_DOMAIN=<API 域，例如 api.lemo67.com>
PB_LOCAL=http://127.0.0.1:${PB_PORT:-8090}
WEB_LOCAL=http://127.0.0.1:${WEB_PORT:-3000}
```

## 1. 生产安全验收（按顺序执行）

### 1.1 迁移演练（发版前必做）

| 项 | 内容 |
| --- | --- |
| 操作 | 在服务器或本地用同版本 PocketBase 0.40.5 跑两段式演练 |
| 命令 | `PB_BINARY=/opt/lemo/pocketbase node scripts/migration-drill.mjs` |
| 判据 | 输出 `MIGRATION DRILL PASS`；全新库 + 存量升级两段全 ✓；失败退出码非 0 |
| 失败处理 | 不部署；保留日志；按 LESSONS §六 定位失败迁移 |
| 回滚 | 演练本身不碰生产库；无需回滚 |

### 1.2 备份恢复演练

| 项 | 内容 |
| --- | --- |
| 操作 | 用 PB 原生备份产物在**独立临时实例**恢复并校验 |
| 命令 | `PB_BINARY=/opt/lemo/pocketbase node scripts/restore-drill.mjs` |
| 判据 | `RESTORE DRILL PASS`：账号可登录、`users`/`mod_parts` 计数与 ID 集合一致、文件 SHA-256 一致 |
| 失败处理 | 不部署；先修恢复脚本或备份策略 |
| 回滚 | 临时目录删除即可；不接生产流量 |

### 1.3 生产配置预检

| 项 | 内容 |
| --- | --- |
| 操作 | 在**目标机**对真实 `.env` 跑预检（不要上传 `.env`） |
| 命令 | `npm run preflight -- --prod` |
| 判据 | 全部 PASS（27 项）；`LEMO_BACKUP_ACL_VERIFIED=1` 存在；无占位 `<...>` |
| 失败处理 | 按 ✗ 项修 `.env` 后重跑；禁止跳过 |
| 回滚 | 仅读检查，无副作用 |

### 1.4 安全镜像验收（真实 Docker）

| 项 | 内容 |
| --- | --- |
| 操作 | 起隔离 compose 栈，验证限流、`/_/` 白名单、Next→PB 数据面 |
| 命令 | `npm run verify:security-docker` |
| 判据 | `SECURITY_DOCKER_PASS`（限流 429、白名单外 404、已认证 refresh 不被误伤、Next→PB 200） |
| 失败处理 | 保留容器日志；修配置后重跑；不部署 |
| 回滚 | `docker compose down`（**不加 `-v`**，保留数据卷） |

### 1.5 部署前回归

| 项 | 内容 |
| --- | --- |
| 操作 | 在合并后的 `main` 上跑本地闸门 |
| 命令 | `npx tsc --noEmit && npm test && npm run build` |
| 判据 | 0 错；测试全绿；build 成功（当前基线 917 passed / 35 skipped） |
| 失败处理 | 阻断发布，回 PR 修 |
| 回滚 | 无（未部署） |

### 1.6 部署

| 项 | 内容 |
| --- | --- |
| 操作 | 用仓库脚本部署（自动 tail 日志判读） |
| 命令 | `npm run deploy`（首次 `npm run deploy:init`） |
| 判据 | 退出码 0；`docker compose ps` 中 pocketbase/web healthy；日志无 `ERROR` |
| 失败处理 | 按 deploy 退出码定位（90 cd / 91 配置 / 92 版本 / 93 PB 构建 / 94 web 构建 / 96 镜像缺失） |
| 回滚 | `git checkout <上一个发版提交> && npm run deploy`；数据卷不动 |

### 1.7 外部超管登录（必须从**外部网络**验）

| 项 | 内容 |
| --- | --- |
| 操作 | 外部浏览器访问 `https://$API_DOMAIN/_/`，SSH 隧道再访问一次 |
| 命令 | `curl -s -o /dev/null -w '%{http_code}\n' https://$API_DOMAIN/_/` |
| 判据 | 白名单外 **404**；SSH 隧道/白名单内 **200**；旧超管口令登录失败、新口令成功 |
| 失败处理 | 查 `LEMO_ADMIN_ALLOW_IPS`、Caddy 配置；不得用内网成功代替 |
| 回滚 | 恢复上一版 Caddyfile/`.env` 后 `docker compose restart caddy` |

### 1.8 安全响应头

| 项 | 内容 |
| --- | --- |
| 操作 | 对主站与 API 域各查一次响应头 |
| 命令 | `curl -sI https://$DOMAIN/ \| grep -Ei 'strict-transport\|x-content-type\|x-frame\|content-security\|referrer-policy\|permissions-policy'`；`curl -sI https://$API_DOMAIN/` 同样 |
| 判据 | 主站：HSTS / nosniff / XFO=DENY / `frame-ancestors 'none'` / Referrer / Permissions 齐全；API 域：HSTS / nosniff / frame-ancestors |
| 失败处理 | 修 `proxy/Caddyfile` 后 `docker compose exec caddy caddy reload --config /etc/caddy/Caddyfile` |
| 回滚 | 还原 Caddyfile 上一版并 reload |

### 1.9 限流

| 项 | 内容 |
| --- | --- |
| 操作 | 游客错误口令爆破 + 已认证 refresh 压测 |
| 命令 | `npm run verify:security-docker`（含限流段）或按该脚本的 30 次并发手工复跑 |
| 判据 | 游客出现 429；已认证 refresh 不被误伤（0 个 429）；`LEMO_LIMIT_WINDOW_SCALE` 为空或 1 |
| 失败处理 | 检查 PB Settings → Rate limits；`LEMO_RATE_LIMITS_ENABLED=1` |
| 回滚 | 恢复 `.env` 后重启 pocketbase |

### 1.10 备份 ACL / SSE

| 项 | 内容 |
| --- | --- |
| 操作 | OSS 控制台确认桶私有、RAM 最小权限、SSE-KMS 或 SSE-OSS 已开 |
| 判据 | 匿名 GET 403/404；RAM 策略仅该桶 Put/Get/List；加密状态已开启；核查后 `.env` 置 `LEMO_BACKUP_ACL_VERIFIED=1` 并重跑 `npm run preflight -- --prod` PASS |
| 失败处理 | 未确认前不得写 `=1`；不得上线 |
| 回滚 | 关闭公网访问/回退 RAM 策略（控制台操作留痕） |

### 1.11 数据与账号处置（所有者）

| 项 | 内容 |
| --- | --- |
| 操作 | demo 账号封禁+随机口令；`ADMIN_USER_ID` 绑定；cast 种子账号处置；`legacyId` 只读诊断 |
| 命令 | `npm run ops:legacyid-diagnose`（只读，超管凭据仅环境变量） |
| 判据 | demo 固定口令登录失败；外部 `/_/` 404；诊断报告重复组已登记处置结论；有重复时退出码 1 属预期 |
| 失败处理 | 按 `SECURITY-MANUAL-ACCEPTANCE.md` §1/§5 逐项补 |
| 回滚 | 账号处置不可自动回滚；操作前导出该行 JSON（不含口令）留档 |

### 1.12 上线后 30 分钟观测

| 项 | 内容 |
| --- | --- |
| 操作 | 看错误率、429 比例、容器重启次数、备份任务 |
| 命令 | `docker compose ps`；`docker compose logs --since 30m --tail=200 pocketbase web caddy backup` |
| 判据 | 无容器重启循环；无 5xx 尖峰；备份 `BACKUP_OK`；`media_usage_recalc` 每 10 分钟有日志 |
| 失败处理 | 达阈值即回滚（§2 总表） |
| 回滚 | 见 §2 |

## 2. 回滚总表

| 变更 | 回滚动作 | 判据 |
| --- | --- | --- |
| 应用镜像（web/pb） | `git checkout <上一发版提交> && npm run deploy` | 站点 200、登录可用 |
| Caddy 配置 | 还原 `proxy/Caddyfile` 后 `caddy reload` | 头/白名单恢复 |
| `.env` 配置 | 还原备份 `.env`，`docker compose up -d --force-recreate pocketbase web` | preflight PASS |
| Worker 容器 | `COMPOSE_PROFILES` 去掉 `worker` 或 `docker compose stop worker` | 主站不受影响 |
| 数据（最后手段） | 停写 → 按 §1.2 验证过的恢复路径导入 → 启服 | 计数/文件校验一致 |

## 3. Worker 容器运行验证（R-16 收尾，需真实 Docker）

本机 Docker 未参与合并验收，以下必须在目标机执行。

| 步骤 | 命令 | 判据 |
| --- | --- | --- |
| 1. 拉起 | `COMPOSE_PROFILES=proxy,worker docker compose up -d worker` | `docker compose ps` 中 `lemo-worker` running，无重启循环 |
| 2. 只读根文件系统 | `docker inspect lemo-worker --format '{{.HostConfig.ReadonlyRootfs}}'` | `true` |
| 3. 权限 | `docker inspect lemo-worker --format '{{.HostConfig.CapDrop}} {{.HostConfig.SecurityOpt}} {{.HostConfig.PidsLimit}}'` | `[ALL] [no-new-privileges:true] 128` |
| 4. 非 root | `docker exec lemo-worker id -u` | 非 `0`（镜像 `USER node`） |
| 5. 只读验证 | `docker exec lemo-worker sh -c 'touch /app/x 2>&1'` | 报 Read-only file system |
| 6. tmpfs 可写 | `docker exec lemo-worker sh -c 'echo ok > /tmp/probe && cat /tmp/probe'` | 输出 `ok` |
| 7. 正常加工 | 上传一件合法 GLB → 等待 worker 领取 | `upload_jobs` 由 pending → succeeded；`processedKey` 回写 |
| 8. 超时隔离 | 用超大/畸形 GLB 触发复杂度闸门 | 任务 failed、worker 进程不退出、下一条仍可领取 |
| 9. 失败回滚 | `docker compose stop worker` 并移除 profile | 主站与 PB 不受影响 |

风险提示：`read_only` 下若 worker 需要写临时文件而 `TMPDIR` 未指向 `/tmp`，会直接失败；
本批已在 Dockerfile 固定 `TMPDIR=/tmp`，步骤 6 必须验证通过。

## 4. 正式签名与发布

| 步骤 | 操作 | 判据 |
| --- | --- | --- |
| 1 | 所有者本地保留 release keystore（不入库、不进聊天） | 证书 SHA-256 指纹记录在密码库 |
| 2 | 配置 CI secrets：`LEMO_ANDROID_KEYSTORE_BASE64` / `_PASSWORD` / `_KEY_ALIAS` / `_KEY_PASSWORD` | Actions 中 secret 存在且未被打印 |
| 3 | 手动跑 `Android app` workflow，勾选 `build_release` | job success；`apksigner verify` 通过 |
| 4 | 核对元数据 | `applicationId=com.lemo67.app`、`versionCode/Name` 与预期一致、证书指纹与密码库一致 |
| 5 | 发布后同步清单 | `public/app-version.json` 的 `latestVersionCode` 改为实际值并随站点部署 |
| 回滚 | 已发布的 APK 不能撤回；提高 `latestVersionCode` 指向修复版；必要时在清单里把 `minSupportedVersionCode` 提到旧版本号 | 旧包提示升级 |

**未发布前**：`latestVersionCode` 必须保持 `1`（当前即 1）。

## 5. Android 真机内测（A1–A12）

详细清单见 [ALPHA_ACCEPTANCE.md](../mobile/ALPHA_ACCEPTANCE.md) §4。每台设备记录：
`型号 / Android 版本 / WebView 版本 / 结果 / 证据`。未执行项保持“未验证”，不得写成通过。

重点项与当前状态：

| 项 | 关注点 | 当前状态 |
| --- | --- | --- |
| A1 安装/覆盖 | 证书一致才能覆盖；minSdk 23 设备启动 | 未验证 |
| A2 注册 | Turnstile 真实 secret | 未验证 |
| A3 登录持久化 | 杀进程后仍登录 | 未验证 |
| A4/A5 上传 | 图片、GLB/STL；失败提示 | 未验证 |
| A6 下载 | 真实 OSS 预签名、206 总长、重定向拒绝、去重 | 未验证 |
| A7 3D 工作台 | 含系统「移除动画」；**依赖站点部署修复** | 未验证 |
| A8 展柜同步 | 双端一致 | 未验证 |
| A9 弱网 | 离线页/重试 | 未验证 |
| A10 崩溃恢复 | 最多 2 次自动恢复 | 未验证 |
| A11 外链 | 系统浏览器打开 | 未验证 |
| A12 键盘/安全区 | 输入不被遮挡 | 未验证 |

## 6. 验收结论记录模板

```
日期：
执行人：
main 提交：dba650f（或发版时实际提交）
1.1 迁移演练：PASS/FAIL 证据：
1.2 恢复演练：PASS/FAIL 证据：
1.3 生产预检：PASS/FAIL 证据：
1.4 安全镜像：PASS/FAIL 证据：
1.5 本地回归：PASS/FAIL 证据：
1.6 部署：退出码 证据：
1.7 外部超管：状态码 证据：
1.8 安全头：逐项 ✓/✗ 证据：
1.9 限流：429 数量 证据：
1.10 备份 ACL/SSE：已核查/未核查 证据：
1.11 账号处置：逐项 证据：
1.12 30 分钟观测：结论 证据：
Worker 1–9：逐项 证据：
正式签名：指纹/版本 证据：
真机 A1–A12：通过/未通过 证据：
结论：可上线 / 不可上线（未通过项：）
```

## 7. 授权与边界

- 生产部署需所有者当轮明示；本 runbook 不构成部署授权。
- 任一步未通过即整体不可上线；`已关闭` 与“可上线”都不能靠 CI 单独推导。
- 不获取、不输出、不入库任何生产凭据；OSS 控制台操作由所有者完成并留痕。
