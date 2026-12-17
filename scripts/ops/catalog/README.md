# 持续扩库

在 /opt/lemo 运行。Web 镜像必须在本地构建，服务器只加载。Web 仍使用只读 public-covers 挂载。爬取容器使用当前镜像内的 Node 22、SQLite 和 sharp，无网络服务端口，无数据库和 OSS 凭据。

## 首次部署

1. 先备份 PocketBase、原有图库清单和图像哈希。确认本机已有 rclone/rclone:1.76.0 和 Web 镜像。将原图与缩略图的 SHA-256（每行一个）放入 .model-sync/continuous/hashes，目录 0700，文件 0600。此目录及 public-covers 必须持久化并纳入备份。
2. 先上线支持 live.sha256 的 Web，检查 /kits 与原有图片，确认数据卷路径、OSS 桶及 CDN 配置与 publish.py 一致。使用 systemd-analyze verify 检查两个单元。安装到 /etc/systemd/system 后执行 systemctl daemon-reload 和 systemctl enable --now lemo-catalog.timer。无需对每批数据构建 Web。
3. journalctl -u lemo-catalog.service 查看扫描页码、待核原因、入库数量、对象数及批次摘要。检查 systemctl list-timers lemo-catalog.timer 和 .model-sync/continuous/last-scan.json 更新时间。state/queue.db 保存游标和候选，按 reason 分组复核。receipts 保存已提交的图源、参数、证据及哈希。pending 文件需与库中 ID 和来源核对，成功的下轮自动补记。

## 运行边界

- 核能矩阵、模寿、摩动核、藏玩阁各自每小时轮换一个官方分类。直接对照官网目录与详情，品番、版本、类型或产品线未确认时留待复核。原图只接受对应厂商详情的固定图片路径。国内候选优先，每轮至多核验 10 条，计入全局限额。state/queue.db 的 domestic 表按商品页去重，存储待核原因与重试时间。domestic.ready 为本轮通过数，最终入库以发布回执及数据库为准。
- 零售目录统计见 last-scan.json 的 retail 字段，分别报告原始条数、符合范围、已有型号和可进入深核的条数，跨站可能重复。该流程仅使用本地规则、SQLite 和 sharp，无大模型推理。
- 每轮结束 5 分钟后再扫。单轮各站至多 100 条，每小时回看首页，其余页顺序轮转。按已有热门清单、多站同名信号和厂商轮转排序，保留积压队列名额。采集侧限 0.4 CPU、256 MiB，内存或磁盘不足时跳过。401、403、429 退避 6 小时。连续失败需查看日志。
- 只接收登记厂商与明确产品线。单一版本，目录与详情一致，至少一项规格、两张可验证的高清图。寿屋美国官网及 Good Smile US 对应厂商须有有效条码，其他渠道须有独立站点同条码或两张匹配图，并核对名称、系列、比例及类型。自动匹配可能误判，需定期抽查。图片出处随资料展示，转载许可另行核实。
- 每轮最多深核 24 条、写入 8 款。OSS 只写内容寻址对象，CDN 逐文件回读，再原子切换增量图库，逐个验证站内签名路由，最后通过隔离目录的固定事务脚本只插入新记录。参数作为 JSON 传入。老图库优先，绝不改写既有记录。入库失败时图库可含尚未展示的对象，下轮重试，冲突需人工核对。不得直接清空哈希或将运行数据提交到 Git。
- 暂停执行 systemctl disable --now lemo-catalog.timer，等待正在运行的服务结束。仅回滚错误批次时先核对用户引用和图库依赖，保留已入库对象。可将 live.sha256 原子恢复到与数据库匹配的清单版本，保留最近四版。回退到旧版 Web 会隐藏增量图片，需同步评估。恢复使用 systemctl enable --now lemo-catalog.timer。

## 官微队列与日统计

五个厂商 UID 在 src/lib/weiboAccounts.json。每 6 小时检查一次新浪公开列表，优先查带规格的机甲和机娘。按帖子 ID 去重，每轮至多核验 10 条，与官网、零售共用 8 款发布上限。401、403、429 暂停六小时，不使用登录态。原帖必须匹配作者名、UID、文章地址，仅读取正文图片。结构化新品按名称、类型、规格、既有产品线解析。特殊排版经人工核对后可在 weibo-posts.mjs 添加正文锚点与指定原图。九宫格疑似切片、版本不明及图片不足均不发布。

查看 .model-sync/continuous/last-scan.json 的 weibo 字段了解队列状态。daily.json 按北京时间当日已完成回执和当前库中的 ID、来源交叉统计自动新增，含全部来源，按厂商拆分。候选数和 ready 均不代表已写库。回滚旧版前先恢复兼容的图库指针及数据库快照，避免旧版无法识别新图源。
