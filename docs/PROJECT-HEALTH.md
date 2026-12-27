# 项目健康检查

发布负责人在每次 PR 上检查代码与产物。生产宿主机每 15 分钟汇总一次现有记录，值守人员每天及发版后核对报告时间与各项结果。缺少证据时标为未知。巡检只写本机报告和系统日志，不发送外部告警，不自动修复或调用付费服务。

## 每次 PR

| 检查项 | 证据 | 发现问题后先做什么 |
| --- | --- | --- |
| 循环依赖 | [全站依赖测试](../tests/perf/project-architecture.test.ts)扫描 `src` 内的相对路径与 `@/` 静态值导入和再导出，忽略类型、动态加载和样式 | 按输出的闭环逐条看引用。优先把共同类型、状态和存储键移到双方都能依赖的模块 |
| 主要页面体积 | [浏览器回归](../tests/e2e/specs/page-budget.spec.ts)读取同轮隔离构建的首载脚本清单 | 从页面入口向下检查新增静态导入、共享布局和数据常量。先看实际产物再决定是否延后加载 |
| 项目地图 | [地图检查](../tests/module-map.test.ts)核对仓库内链接、章节、前端业务目录和数据访问目录 | 入口、账号规则、同步、部署或恢复范围变化时，同行检查[模块地图](MODULES.md)与[数据地图](DATA-MAP.md)是否说明读写归属、失败行为与验收入口。目录检查无法判断文字含义 |
| 弱网与恢复 | [断网冷启动](../tests/e2e/specs/cabinet-cold.spec.ts)、[保存与重试](../tests/e2e/specs/cabinet-save.spec.ts)、[隔离恢复](../scripts/restore-drill.mjs) | 核对账号、九图封面、未确认记录、防重与恢复后的合成数据和文件。生产恢复另看下面的证据 |

在独立工作树复核。现有 `npm test` 包含依赖、模块地图和用合成数据执行的巡检测试。完整 `npm run test:e2e` 包含页面体积检查。可在其结束后运行 `node scripts/perf/page-budget.mjs .e2e-next` 重新查看 12 个页面的表格。

[体积基线](../scripts/perf/page-budget.mjs)取自 #392 的隔离生产构建。合并共享脚本、所有父布局和页面的 JS 路径，按路径去重，每个文件独立 gzip 后相加。上限为基线增加 10% 后向上取整到 KiB。结果不含 CSS、图片、按需模块和服务端响应，实际加载速度另用[首屏测量](../scripts/perf/README.md)核对。调整基线须随 PR 列出同口径前后值、引入原因和受影响路由，禁止用跳过测试代替。

## 生产定时巡检

[定时器](../scripts/ops/lemo-project-health.timer)按宿主机北京时间在每小时 04、19、34、49 分触发，允许 15 秒调度偏差。关机错过的窗口在定时器重新启动时补一次。同一个[单次服务](../scripts/ops/lemo-project-health.service)不会重叠执行，每次最多 60 秒，CPU 上限为单核的 10%，内存上限为 160 MiB。

服务使用动态账号和独立网络空间。只读挂载数据库及其 WAL、SHM、备份目录、复制成功标记和 API 日志。屏蔽部署目录与 Docker 套接字，无需注入业务凭据。输入不可读时先查挂载和文件权限，禁止放宽生产数据权限或改用特权运行来消除未知项。

### 每日与上线后复核

在有权查看运维报告的宿主机上执行。先看最近和下次触发时间、执行结果，再核对报告。服务执行完毕后处于 `inactive` 属于正常现象，定时器应保持 `active`。

```sh
systemctl list-timers --all lemo-project-health.timer
systemctl show lemo-project-health.service -p Result -p ExecMainStatus
sudo journalctl -t lemo-project-health-result -n 2 -o cat --no-pager
sudo cat /var/lib/lemo-project-health/latest.json
```

在含[报告检查工具](../scripts/ops/health_status.py)的工作树根目录，可通过标准输入复核最新报告。工具按运行机器的系统时间判定时效，先确认时钟同步。

```sh
sudo cat /var/lib/lemo-project-health/latest.json | python3 -IB scripts/ops/health_status.py -
```

退出码 0 表示五项正常，1 表示有项目需复核，2 表示没有已知异常但有证据不足的项目。工具会同时列出需复核和未知项。退出码 3 表示报告缺失、不可读、格式无效、时间在未来或距采集已达 20 分钟。此时先查看 `sudo journalctl -u lemo-project-health.service -n 30 --no-pager`，再按下文临时复查。旧报告不能证明当前正常。

巡检进程返回 1 或 2 仍可产生有效报告。服务在私有目录内写入 `.pending`，校验单份 JSON 的时间字段、五个项目名和状态枚举，记入本机日志后再原子替换权限为 `0600` 的 `latest.json`。没有输出、校验失败或超时会保留上一份报告。日志历史按宿主机的 journal 保留策略管理。

### 新宿主机安装与停用

生产已启用 #394 的脚本副本，Web 发版不会更新副本或定时器。新机先确认使用 systemd、北京时间、Python 3.10+、jq 和 systemd-cat。按实际 Compose 卷逐项核对服务中的来源路径。以下步骤仅用于首次安装，从已评审的发布版本执行，目标目录须由管理员控制。已有同名文件或定时任务时先核对归属和差异，保留原件。

```sh
set -eu
for file in /usr/local/lib/lemo/project_health.py /etc/systemd/system/lemo-project-health.service /etc/systemd/system/lemo-project-health.timer
do
  sudo test ! -e "$file" && sudo test ! -L "$file" || exit 1
done
systemd-analyze verify scripts/ops/lemo-project-health.service scripts/ops/lemo-project-health.timer
if ! sudo test -d /usr/local/lib/lemo
then
  sudo install -d -o root -g root -m 0755 /usr/local/lib/lemo
fi
sudo install -o root -g root -m 0644 scripts/ops/project_health.py /usr/local/lib/lemo/
sudo install -o root -g root -m 0644 scripts/ops/lemo-project-health.service scripts/ops/lemo-project-health.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl start lemo-project-health.service
```

先按上文核对本次报告时间、权限和五项结果。确认采集成功后执行 `sudo systemctl enable --now lemo-project-health.timer`，等下一个定时窗口，确认自动触发时间、日志、最新报告同步推进。

停用时执行 `sudo systemctl disable --now lemo-project-health.timer`，等待当次服务完成，保留报告和日志。更新或回退时先停用，对照发布版本恢复配套的脚本及两个单元，执行 `sudo systemctl daemon-reload`，重新试跑验收后再启用。整个过程无需重启业务容器或恢复数据库。

## 临时复查与结果判读

[只读巡检](../scripts/ops/project_health.py)在有权读取卷的 Linux 宿主机运行，需 Python 3.10+。以下命令在仓库根目录执行。先核对 Compose 的实际挂载，替换自定义卷名。脚本只读取本机文件，不加载环境密钥，不登录或写入服务，不下载云端备份。

```sh
v=/var/lib/docker/volumes
python3 -B scripts/ops/project_health.py \
  --pb-data "$v/lemo_pb_data/_data" \
  --last-success "$v/lemo_backup_state/_data/last-success" \
  --api-log "$v/lemo_caddy_logs/_data/access-api.log"
```

只保存输出的汇总、检查时间和服务版本，不复制原始日志、数据库、用户标识或凭据。退出码 0 表示所有检查有证据且在阈值内，1 表示至少一项需复核，2 表示仅有正常和证据不足的项目。逐项查看 `unknown`，其他项目的通过不能替代缺失证据。

| 输出 | 口径和首版提醒值 | 下一步 |
| --- | --- | --- |
| `cabinetWrite1h` | 当前 API 日志末尾最多 16 MiB，最近 1 小时内的藏品、虚拟收藏、收藏集、图集、改件关联及场景写入。分别统计 HTTP 409、429、5xx 和其余非 2xx。没有样本、格式异常或截断且无法覆盖时间窗时标为未知，已发现的异常优先提示 | 先区分拒绝、限流和服务错误。代理日志只反映到达服务器的请求，不推断 400 的业务原因，也无法判断客户端离线队列或草稿。不要自动清队列或重放请求 |
| `uploadJobs` | 查看排队数、运行数、最老等待秒数和过期租约。等待达到 15 分钟或有过期租约时提示 | 查 worker 存活、心跳与对象存储可用性，核对原任务归属和回执，再判断是否需要重试 |
| `localBackup` | 最新本地 ZIP 距今应小于 24 小时，中央目录中应有非空的 `data.db` | 查磁盘和备份任务。仅检查目录，不解包、不替换生产数据 |
| `offsiteCopy` | 异地复制成功时间应在 26 小时内，给每日窗口留出 2 小时余量 | 查最近的 `BACKUP_OK` 或 `BACKUP_FAILED`。时间标记只能证明上次复制流程结束 |
| `productionDrill` | 最近一次生产恢复记录建议在 30 天内，且异地来源、数据库完整性、文件读取和非空清单均通过，缺失文件数为零 | 对照[恢复手册](RELEASE-CHECKLIST.md)。生产记录后续增长可导致数量不同。不得用 CI 合成演练、回滚副本或复制成功时间替代生产恢复记录 |

这些时间阈值用于提醒复核，不触发自动修复。生产恢复演练涉及云存储读取、临时恢复和演练记录写入，需按项目费用及操作授权单独安排。任何生产数据恢复都要先核对备份后的新增写入。
