# LEMO 脚本索引

以下命令从仓库根目录运行。各脚本的变量、目标环境和发版顺序以[部署手册](../docs/DEPLOY.md)及[运维手册](../docs/OPERATIONS.md)为准。

| 要做的事 | 入口 | 环境与输出 |
| --- | --- | --- |
| 启动本地开发 | [根 README](../README.md#本地开发) | 本地 Next.js / PocketBase |
| 启动 Windows 演示栈 | [local-up.ps1](local-up.ps1) | 桌面入口使用 E:/LEMO，浏览器打开本地演示站 |
| 基础回归 | `npm run typecheck`、`npm test` | 本地运行，检查类型与测试退出码 |
| 项目健康检查 | [页面体积](perf/page-budget.mjs)、[只读巡检](ops/project_health.py)、[定时器](ops/lemo-project-health.timer)、[服务](ops/lemo-project-health.service)、[报告时效检查](ops/health_status.py) | [安装、停用与判读](../docs/PROJECT-HEALTH.md)，分别使用隔离构建和宿主机现有记录 |
| 检查 3D 工作台 | `npm run verify:3d` | 本地 Edge CDP，见下方前置条件 |
| 改件链路验收 | `npm run verify:m1` | 目标 PocketBase 上创建并清理验收数据 |
| 发版步骤 | [release.mjs](release.mjs)、[deploy.mjs](deploy.mjs) | 按部署手册配置目标与凭据，记录版本和健康检查 |
| 查看生产资源与演练恢复 | [observe.sh](observe.sh)、[recovery-drill.sh](recovery-drill.sh) | 生产服务器执行，演练在临时隔离实例中恢复 |
| 展柜照片隔离压测 | [运行说明](../docs/CABINET-PHOTOS.md) | 无头浏览器、临时 PB 与本机对象服务 |
| 核对接口延迟、帖子读写容量和迁移契约 | [监测与演练手册](../docs/perf/database-capacity.md) | 既有 Caddy 日志的脱敏汇总、本机临时 PB 和内存 SQL 库 |
| 复跑备选后端 | [独立 Compose 与压测说明](../experiments/backend-lab-r2/README.md) | 本地独立网络、实验数据卷与 results/ |

# verify-3d.mjs —— 3D 预拼装真机验证脚本（12 项断言）

2026-10-18 自 `%TEMP%\verify-3d.mjs` **逐字节固化**（重构期唯一运行时验证闸门），断言逻辑零改动。

## 前置条件

1. **dev server 就绪**：`npm run dev`（http://localhost:3000；脚本自带 40×3s 探测，但建议先手动确认已起）
2. **Edge 以 CDP 调试模式启动**（必须用独立临时 profile；`.shots/edge-profile/` 含敏感数据**禁触**）：

   ```bash
   "/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" \
     --headless=new --remote-debugging-port=9222 \
     --user-data-dir="$TEMP/lemo-verify-profile-v2" \
     --disable-extensions --use-gl=swiftshader
   ```

   **环境封闭两条实测教训（2026-10-18）**：
   - profile 必须干净且**加 `--disable-extensions`**：混入第三方扩展时其 content script 报错
     （实测 `getAllPromptList`）会污染 [H] "console 清洁"断言 → 11/12 误报；
   - **重跑前必须清拼装存档**：Workbench 挂载即断点恢复 + 自动写档，满进度存档会让
     "下一步"按钮 disabled → [B] 推进 0 步误报失败。清档工具见下。

3. 截图自动落 `E:/LEMO/.shots/*.png`（脚本 L84 硬编码此路径；**仓库迁移时需同步修改**）

# clear-verify-storage.mjs —— 清拼装存档（verify / 截图前的环境准备）

```bash
node scripts/clear-verify-storage.mjs   # 删除 lemo.build.* 键（导航 /me 执行，不挂载工作台）
```

# shot-routes.mjs —— 全路由基线截图（重构前后 UI 对照）

```bash
node scripts/shot-routes.mjs [输出目录]   # 默认 %TEMP%\lemo-refactor-backup\ui-baseline\
```

13 路由 × 390/768/1200/1600px = 52 张。协议：截图前先清档；`/build/lm01` 固定排尾（写档特性）；前后两轮用同一 profile。主要服务 B6（components.css 域拆分）的视觉零漂移对照。

## 运行

```bash
npm run verify:3d    # = node scripts/verify-3d.mjs
```

退出码 0 = 12/12 全过；非 0 = 有断言失败（输出逐项 [A]-[H] 结果）。

## 断言覆盖

| 组 | 内容 |
|---|---|
| A | 导航 /build/lm01 + Canvas 存在 + 无 dev error overlay |
| B | 步骤推进 ×5（aria-label「下一步」） |
| C | 扫描点击零件 → 标注可见（partLabel3d） |
| D | 取消选中 → 标注隐藏 |
| E | 快速交替点击 ×6 + console 无竞态报错 |
| F | 水口开关（文本 /水口标记/）+ 徽标可见 + 截图 |
| G | 点选与步骤推进并发 ×4 |
| H | 全程 console 清洁（IGNORE：THREE.Clock 上游弃用警告） |

# gate/ —— 生产发版闸门探针骨架（每批复制改断言，2026-10-21 批次12/13 发版复盘固化）

- `gate/probe-skeleton.mjs`：REST 闸门骨架——api()/fillRequired/迁移 schema 元数据断言/探针账号流程/清零 ZERO_RESIDUE 全内建，头部十条避坑清单（§八.24/29/35/36/38/40 等生产实证坑）
- `gate/cdp-skeleton.mjs`：CDP 抽查骨架——Edge **全封闭启动参数默认带 `--disable-extensions`**（getAllPromptList 扩展噪音坑，本文件首录教训的固化落点）、raw WebSocket CDP、console 白名单按 entry.url、异常抓 exception.description、水合体检先行

```bash
# 凭据/生产地址只走环境变量（仓库绝不入生产 IP/超管凭据）：
LEMO_BASE=http://<生产IP>:8090 LEMO_SU_EMAIL=<超管邮箱> LEMO_SU_PASS=<超管密码> node scripts/gate/probe-skeleton.mjs
LEMO_WEB=http://<生产IP>:3000 node scripts/gate/cdp-skeleton.mjs
```

发版流程配合 `deploy.mjs` v2（nohup 脱管 + 串行构建 + 断线重跑自动续接 + 三查旧镜像假象闸门，§八.39）。

## 模型库每日采价

[独立追踪导购参考价](../docs/KIT_PRICES.md#每日固定导购参考价私有)使用 guide_watch.py 和 guide-pages.mjs，私有数据与下面的固定现货和搜索任务分开。

独立 Linux 采集机使用 Python 3.10+ 标准库，执行 `python3 -IB scripts/daily_quotes.py 私有目录 快照目录`。测试运行 `python -B scripts/test_daily_quotes.py`。私有目录存放按型号维护的 plan.json 数组，每行包含 kit（15 位模型 ID）、name、keyword、require（每项都要命中，项内用 | 分隔同义词）、可选 exclude、low 和 high（元，含边界）。万代高达加 grade 和 scale，figma 加三位字符串 figma，豪华版 name 包含 DX。清单不超过 100 款。按真实版本校验后替换，切勿把测试结果或私有清单提交 Git。

热门趋势使用正式清单中 100 个不同的模型 ID。采价前原子更新快照目录内的 hot-kits.json，短清单试采保留上一份正式名单。首次上线或换名单时，先同步脚本，以 lemo-quotes 用户执行 `python3 -IB /usr/local/lib/lemo/daily_quotes.py /opt/lemo/.model-sync/quote-pilot /opt/lemo/.model-sync/prices --ids-only`，只导出 ID，不请求电商接口。再按新编排重建 Web，检查 /api/kits/trends 返回 100 个 ID。Web 只读挂载快照目录，私有计划与样本不得放入该目录。

有 fixed.json 时走[固定店铺行情](../docs/KIT_PRICES.md#固定店铺行情)，同时安装 fixed_market.py。无清单时保留原搜索流程，每款每天只向购物省钱宝查询一次关键词，间隔至少 12 秒，出现限流或连续三次错误时停止。只比较有限搜索样本，无法保证全网最低和最终结算价。不同型号出现相同合格标题时拒收。私有 samples 文件保留约 30 天，用 judge 复查拒绝原因。快照按北京时间写入 all-日初小时.json，金额单位为分，复用 PocketBase 每五分钟导入。遇到同日不同内容的 all 文件则退出，不覆盖其他任务。导入后移除文件不会撤回已写入的历史报价。失败后对照 journal 和快照人工核对，禁止把空结果当零元写入。

服务器安装时使用无登录权限的 lemo-quotes 用户，独占私有目录，仅授予快照目录写权限。将脚本复制到 /usr/local/lib/lemo/，将 scripts/ops/lemo-quotes.service 和 .timer 放到 /etc/systemd/system/，执行 systemctl daemon-reload 与 systemctl enable --now lemo-quotes.timer。每天北京时间 03:10 运行。检查 systemctl list-timers lemo-quotes.timer 和 journalctl -u lemo-quotes.service。停用时执行 systemctl disable --now lemo-quotes.timer 并停止对应 service。采集任务不依赖 Web 镜像，后续更新需另行同步脚本。
