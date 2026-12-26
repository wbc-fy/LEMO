# LEMO 项目经验教训（坑记录）

### 手机号登录与首次年龄确认

- 旧绑定允许同号多账号，不能从匹配的凭据中任选一个账号签发令牌。以独立的私有唯一索引匹配短信登录账号，校验挑战时区分用途。新入口同样需要校验并保存用户提交的协议版本。
- 首次选择要落在登录成功之后。用服务端待确认状态区分新注册和未分龄存量账号，覆盖中途刷新、跨账号切换、同号重登、未成年人不得自行升龄。原生页面和表单都可能有提示区域，浏览器断言按表单限定范围。

### 商品标题带中文仍漏译角色名

- “变形金刚 Thundercracker”“Dhalsim 特别配色”和“高达基地限定 MS CAGE”均可能通过汉字检查。扫描与提交应共用主体名规则，先核对增量记录身份再判断译名，不能凭历史补录记录直接跳过。
- 完整名称映射可能只有品类译文。验证时同时检查详情展示、原名检索和中文检索，确保旧译表没有遮住新译名。

### 公开内容改删记录与反向代理

- 登录应用看到的对端可能是内网反代。对照网关对端和后端用户来源字段，并用账号、时间、方法和对象交叉核对，不能拿浏览器标识充当硬件标识。
- 改稿时新值可能是私人草稿。数据库只按变更前的公开状态与父记录判断，验证浏览计数不落版本、待审内容不入库及事务回滚。隔离改件测试需给出符合归属规则的模型键。

### 轻采成功可能掩盖深采排序失败

- 只读容器在大队列排序落盘时可能报 SQLite 6410。先排序主键再读详情，给临时目录单独设限，保留容器总内存上限。
- 验证要覆盖真实深采规模，分别核对执行回执、补图结果和实际入库数。巡检首页间隔需考虑同站轮转周期。

### 待审图集仅带文件凭证仍然返回 404

- 图集文件字段受保护，下载钩子另行检查待审内容的登录身份。仅带文件凭证或仅带登录凭证都会失败。
- 本人查看图集时按需申请短时文件凭证，同时在请求头传登录凭证。切换账号不复用凭证，缩略图、主图、灯箱走相同读取路径。回归覆盖游客、其他账号和凭证过期。

### 自动化中心取最近运行记录

- 现象：高频任务最后执行时间正确，最近六条记录却落后数小时。
- 原因：实机 journalctl 同时指定起点和条数时，截取的可能是时间窗开头的日志。
- 对策：显式反向读取，解析时按时间还原，保留最近的异常和末尾记录。调度状态、退出结果与业务计数分别呈现。

### 编辑公开藏品后部分照片破图

- 修改名称等公开内容也会触发重新审核。只在切换公开范围时刷新审核状态，会让旧副本继续匿名取图，缓存的首图可能掩盖后续照片的 404。
- 每次写入都从同一份回执更新审核标记、版本和照片地址，包含最后一次封面回写。回归要在不刷新页面的情况下重新打开详情，并用本人、其他账号、游客分别请求每张图片。

### 展柜保存按钮出现旋转长弧

- 底栏的 `.footer span` 会把按钮里的加载图标也拉宽。仅需文字反馈时，直接设置 `disabled` 和 `aria-busy`，避免通用按钮的 `loading` 同时插入图标。

### 账号分类与独立登录限制

- 登录条件在 JSVM 中可序列化为字符串但直接全等比较失败。迁移先 String 转换再核对原规则，保留封禁条件，验证原账号与旧会话。
- 旧记录并发写回可能覆盖新的分类或停用状态。用数据库版本约束拒绝旧值，并同时验证停用、恢复和重复登记。公开互动直接校验分类，保留各入口原有的封禁异常处理。

### 采集容器找不到 zod

- 症状：定时器正常，采集在载入 modelSync.ts 时退出。全依赖开发环境无法复现。
- 根因：万代巡检复用目录卡片解析，静态导入同时引入 Web 校验依赖。运行镜像按 Web 所需文件裁剪。
- 对策：卡片解析独立为不依赖第三方包的模块，在 test:ops 阻止巡检导入 zod。定时任务验收同时检查服务退出码和最近成功巡检时间。

- 本机验收 /kits/sync 时，构建前同时设置 NEXT_PUBLIC_LEMO_BACKEND=mock 和 LEMO_LOCAL_SYNC_PANEL=1。否则页面在构建时短路为静态 404，仅启动时设置开关无法恢复。

### 中文介绍和中文商品名分别检查

- 介绍、品类和日文中的汉字都可能让缺译商品被跳过。逐条对照静态译表、同一档案的增量译名及原名。完整名称内可能含有排除符，字面命中仅限名称字段，条码查询仍只认条码。
- 仅在运行时挂载的采集脚本不在 Next 依赖追踪范围。构建运行镜像时检查 zod、sharp，另用无网络挂载验证采集入口。

### 分享入口与访客页面要使用同一个公开地址

- 症状：复制失败后地址栏仍是管理页，旧展品在自己的展柜可见，公开链接却查不到。
- 原因：复制操作没有展示目标地址。列表对空 legacyId 回退到真实 id，分享查询只匹配 legacyId。
- 对策：复制、预览、二维码共用公开地址。分享校验和访客页按同一规则查询，空 legacyId 才用真实 id，始终限制柜主、公开与审核状态。回归要退出账号再打开链接。

### 公开审核要同时校验提交人、原作者和值守状态

- 管理员代改不能代替作者完成手机号绑定或分龄。测试代改要提供原作者记录。夜间切换可能发生在领取与回执之间，领取、取图和回写都要核对当前模式。
- 历史补记使用对象版本和上一笔流水号双重校验。合成测试库已有示例稿件，跨页按 ID 查找，不能把第一页当成全部数据。

### 原名里成对的短横线被当成排除条件

- 商品全名含有独立的日文副名，两端短横线用于标注。只把单侧前缀当作排除符，并回归单独搜索副名及正常排除语法。长句超过词组上限时，补空格、拆型号后的整句不再等于原名，需保留字面匹配。

### 采集到同一条码仍等待第二来源

- RG 元祖 2.0 的三家渠道条码相同，去掉短词、数字和通用词后标题没有交集。先核对来源、厂商、产品形态、比例、等级和版本冲突，再用校验过的条码或厂商品番。恢复候选时要先读取对端条码。商品详情的查询参数也可能包含唯一标识，不能一律删掉。

### 照片投稿的审核时序

- 含新照片的笔记先声明 hasImages，等照片落库再派单。本地稿首次同步也要带上标志。用本批次索引让服务端写最终封面文件名，避免第二次补写改变稿件版本、重复预扣。比较性能时分别量上传回执和公开时间，交错跑关闭与模拟开启两组，同时验证私人写入和访客不可见。

### 分龄与监护授权

分龄状态的上下文只在隐私设置和帮助页更新。无关页面的脚本延迟到达时，全局上下文更新可能导致已渲染的页面节点被重建。验证时延后小乐对话脚本，检查原节点保持连接。

适龄阅读按年龄段默认额度开放，家庭管理只能收紧。撤回有效关联不能恢复当日额度。改为未成年时同时清理推送设备，入队和投递前复核账号状态。

首次自报成年与监护授权分开。仅允许未分龄的登录账号为自己首次申报成年免二次验密，事务内仍要按最新年龄段拒绝自行升龄。

监护人拿到配对码只代表发起申请。核验前只返回编号和状态，避免从时长反推出分龄。撤回监护与重置用时必须分离，跨设备复用同一分钟。受限页面保留求助与个人信息申请，按压监听放在共同外层。

### 审核预算与结果数

- 金额按万分之一元记整数，逐项放行要核对预期结果数。不要把金额当成结果数，也不要把跳过的图片算成已审。升级时用历史分账、并发末笔和提前转人工验证。

### 公开机审与费用边界

- 同时验证代理拦截和后端拒绝，日志脱敏用合成请求头验证。即使总风险为 none，明细缺失或为空也要留给人工。

- 图文分步写入时，带 hasImages 的正文不能单独派发。用临时库验证旧稿结果、双领取、停写、整稿预扣、跨月和私有字段。预算留在独立账本，超时不代表云端未计费。SDK 测试替换传输及临时上传，不允许真实调用。

### 公开投影和私信核查

- 审核队列按字段列出公开部分，避免导出整行。核对匿名、作者、管理员和结案后四种视角。私信重试先查幂等标识，再与普通发送共用限流计数。

### 待审内容与文件是两条路径

- PocketBase 行不可见时，非保护文件仍可能被直链取走。下载钩子的响应头要通过 `e.requestEvent.response` 设置。用匿名、本人、管理员分别检查原图和缩略图，不能只断言匿名失败，否则钩子自身出错也会让测试看似通过。
- 笔记先建行再补图。首次写入就携带带图意图，并对真实文件变更重新判定。放行时在同一事务检查待审版本、状态和停写开关，登记失败要回滚状态。

### 并行迁移与 Windows 临时库

- 不同分支可能提交时间前缀相同的迁移。合并后用完整文件名核对 `_migrations`，同时检查索引和触发器是否实际生效。已执行的文件保留原名。
- Windows 并行构建时，临时库执行全部迁移可能超过 30 秒。把建库、就绪等待和业务请求分开计时，先看失败阶段。用 `PB_BINARY` 指向项目的 PocketBase 可执行文件，只把隔离数据放进临时目录，避免临时目录下的开发模式 SQL 日志撑满子进程缓冲区。

### 历史迁移演练的钩子依赖

- 短信演练按迁移版本截取旧库，但会加载当前展柜钩子。临时夹具须在两侧同样提供独立值守依赖，保持短信为最后一条迁移，并验证单步回滚确实针对短信。线上仍按原时间戳迁移，配置表读取错误不能当作正常值守。

### 弹层内的异步加载与返回记录

- 访客第一次打开藏品时，留言区分包还没到，外层抽屉被挂起。开发环境的重复挂载又让同一历史记录排了两次返回，第一次 popstate 到达前就退到了上一个页面。
- 给异步子组件自己的加载边界，复用历史记录时撤销上个实例排队的清理。验证时从其他页面进入访客展柜，冷启动打开详情，等待留言出现，再用系统返回确认只关闭一层。

- Esc 关闭菜单后立即按回车，上一轮 `history.back()` 可能已经发出但尚未触发 `popstate`，复用同一记录的新菜单会被误关。区分排队中与已发出的返回，后者到达时为已重开的菜单补回一条记录。Radix 还会延迟将焦点还给按钮，若菜单已重开，需要阻止旧回调抢焦点。验证时延后返回事件，检查焦点与下一次返回只关顶层。

### 详情跳转与积压回队

Japan Figure 的原地址可能 302 到同站 /en-cn/products/，只改下载器仍会卡在规范链接。按原地址、实际落地页和页面 canonical 交叉核实，不能忽略其他商品路径或变体参数。补查命中应在 SQL 限量前排入深核，按登记页和实核条码识别异名旧款。ready 还要经过上传和发布，不能用作新增数。

### 目录回绕与零新增

每页 100 条的零售目录在第 251 页可能返回 HTTP 400。既要限制下一页，也要修复已有越界游标，否则每次小时首页复查后还会回到同一个坏页。目录内容未变时，补查时钟需独立于最近抓取时间。资源退让也可正常退出，不能只看 systemd 的 success 或中文资料队列是否为空。以正式商品创建时间和发布回执核对入库。

### 回执、身份与处置分开验证

回执只能查公开答复和提交复核，不能证明账号归属。站内举报结案时必须在同一写事务检查原状态、保存审计并通过事务内的 e.app 续链。用临时 SQLite 触发器模拟审计写失败，断言原记录仍待处理。独立数据库连接要在测试夹具移除目录前关闭，否则 Windows 会锁住 WAL 共享文件。

### 归档成功要有独立证据

只对比文件长度无法发现同长度改写。归档按批次签名，独立保管最新摘要，回读核对后才推进本机进度。缺少可信锚点时无法判断历史尾部是否被整体回退。写入端禁止同步删除，客户端不覆盖选项不能代替存储端保留锁。演练应覆盖带 WAL 的数据库、轮转日志、重试和中途恢复失败。

### 检查卷空间不需要挂载整个数据库

在目标卷内使用空文件只读挂载并查询 statfs。Docker Desktop 共享盘可能出现可用 inode 数大于总数，此时只舍弃 inode 指标。用容器实测挂载模式和容量结果，避免只通过模拟数据。

### 全库采价的混款与断档

- 固定店铺日汇总原有客户端严格比较返回结构。仅在读取独立平台快照时附带 reference 标志，固定样本不加字段。平台数不能充当店铺数，跨来源不计算涨跌。
- 更新仓库中的服务单元不会自动更新宿主机。发布后检查 systemctl cat 的 ExecStartPost、采集用户实际可读的索引、最新快照日期以及站点真实接口。

- 同一型号跨店的优惠价不能连成涨跌曲线。国内文章有人民币数字仍需检查是否标注国内无销售，预订文章使用发布日期和独立类别。短词匹配需回到原始 SKU 或型号复核。低至 10 元的完整机娘导购记录需人工核对。

- 品牌加英文全名常查不到国内商品。先分开统计无商品、标题未通过和详情失败。短词可能撞到其他品类，例如 NA H63V 能搜到断路器。用完整编号、品牌和版本复核详情，按型号去重对比同一批样本。资料页的展示盒预售价不能当作本体标价。

- 搜索页仍列出巡界使玄扞，详情却返回 404。单条详情失效时保留失败记录并继续排队。搜索入口异常、限流或明确要求等待仍然触发站点冷却。

- 单盒 F91 也会命中“1号机与2号机套组”，另有未启动配色和机甲外形的充电器。排除混款与周边后要同步复筛已有候选，避免旧误判留在报表。

- 黑豹和矛隼出现在同一商品标题时，即使命中品牌、编号和全名也可能串款。“非 RG”也能命中等级正则。发现页和详情都要检查排斥词，搜索候选不能写入固定店铺行情。
- 公共目录包含不可售和分期规格。登记链接匹配后还要核验全价、规格、币种和可售字段。抓取当天记录一次，禁止把商品创建或修改时间当作历史报价。

### 固定导购误拒整盒同款

- 标题全量去标点会把 2.0 当成 X20A 的一部分，万代拼装又会撞上代拼。带小数的版本词按原文数字边界核实，整盒配件例外仅限确认过的型号和组合描述。
- Python 标准库解析站点规则时可能丢弃路径末尾的问号。导购入口复用 robots-parser 做路径判断，规则缺失异常、拒绝或访问受限时不得继续。导购页没有可靠 SKU 与实时库存，独立留样。

### 模型行情切换样本后出现虚假涨幅

- 搜索最低价可能随店铺缺报跳涨。旧快照缺少店铺与规格，不能用于同店比较。
- 固定来源保留原始时间、店铺和规格，每店每日只计一次。缺日或样本变化时隐藏涨跌，回归覆盖低价店缺报、跨年及同秒异价。

### 压测进程退出后丢失已完成的展示图计时

- 统一等待高清完成才保存结果时，中断会丢掉之前已解码的照片时间。数据库更新时间只能说明落库，HTTP 200 也不能证明解码成功。
- 每节点独占追加日志，逐张记录解码和高清确认事件并刷盘。回放只读完整行，拒绝混批和重复节点，缺图不输出整批完成时间。
- 先在独立临时库复现进程中断。恢复统计不重发上传，清理按独立对象清单逐项复核。

### 日志留存要同时核对时间、份数、空间和运行配置

180 天可能短于六个自然月。Caddy 的轮转份数会提前淘汰记录，2.4.6 的 0 又会回退默认值。单文件挂载在 Git 替换文件后可能继续指向旧 inode。改用目录挂载、启动摘要及容器内实际 writer 复核。访问日志按需创建，冷启动不能要求文件已经存在，验收应使用无敏感标记证明写入后再检查脱敏。

### 询价后误触发真实扣费

- 给出预算目标后直接试调，或允许定时任务消耗上轮剩余额度，都会在未获本次同意时产生费用。按工作守则红线 15 先说明费用并取得明确同意。测试用模拟计费接口，覆盖未授权、超出授权次数和定时任务仍有余额三种情况，断言真实请求数为零。

### 桌宠延迟加载

- 仅延迟渲染仍会把小乐台词和等级模块静态引入首页。将空闲调度放进轻量入口，用 React.lazy 按需加载桌宠，再用首页依赖图和点击回归核对。

### 手机号核验与公开写入

- 私信自定义路由直接保存记录，必须与集合写入分别校验。草稿更新要在服务端还原受保护状态后判断。整份展柜同步只比较新增或改变的公开作品，不能因为历史公开内容仍存在就拒绝私人保存。加入新写入口时用未绑定账号直连临时库验证。

### 模型搜索结果缺名与跨版检索

- 搜索页在换词、翻页和重试时可能只有 ID。处理译名时先检查名称，防止对空值执行替换导致整组结果丢失。外站同系列其他版本也可能在标题中完整包含原名，检查版本限定和独立来源，未经证实的武器不能跨版复用。

### 换词后快捷筛选沿用上次输入

- 刚从拼音切回中文就点等级，输入框退回旧拼音。防抖期间展示的筛选项仍属于上一个查询。输入与已提交词相同且输入法组合结束后才展示筛选项。综合页还要验证简介同义词的排序，避免前三被补充标签挤满。

### 搜索排除编号和跨页顺序

- 原词可识别 RX782，排除词直接按子串判断却漏掉 RX-78-2，还会把 MGEX 当成 MG。正选和排除复用同一个字段判断，分别检查编号、等级与版本边界。
- 单页内排序不能找回后页的同名作品。用较早同名作品和一整页较新简介提及验证首位、跨段偏移、分页失败重试和 ID 去重。
- 搜「星尘」只找到「星尘级」时，按唯一结果自动选型会隐藏同名改件。完整名称或编号唯一命中才自动选，部分匹配保留原词。
- PocketBase 列表 GET 会自动重试。只注入一次 503 会跳过手动重试入口，应持续注入到旧结果和重试按钮都已确认，再放行同一页。
- 搜索卡片的匹配说明独立显示在标题下。回归同时检查适配原因和作者行作品类型，并覆盖改件发现页的共用卡片测试。

### 搜索不能在相近结果里放宽型号

- RX782 2.0 曾因字符重合排出 RX-178，排除初音反而给初音加分。先把型号、版本、等级、比例与排除条件从文字里分开，再对剩余候选做纠错。抽样看首位与前五，空结果另测乱码、错版和错条码，模型库和全站搜索分别验返回 ID。

### 品牌连写与英文模型别名

- 「万代元祖2.0」漏检时，分别看分词和档案检索文本。品牌、别名和版本可能分属三个字段，整款译名也会跳过逐词翻译。检索独立读取词表别名，用不同厂商和版本验证两个入口的精确结果。

### 模型详情有中文，搜索仍漏检

- 详情单品说明、产品线和搜索索引各自取数，中文展示名也可能只翻了系列。按同一档案核对品牌、原名及来源后再加入检索词。回归要同时断言模型库和全站搜索的精确结果、错版排除，避免相近推荐掩盖漏检。

### 短信核验的默认方案与账号边界

- 演练断言同分钟重复请求返回 429 时，找回接口的防枚举延时可能使第二次请求跨过 UTC 分钟边界。发起首个请求前给两次请求留足超时预算，保留 429 和模拟发送次数断言。

- 手机号可用于重置密码后，首次绑定也必须核对当前密码。找回不能只按手机号查账号，须绑定用途、账号、加密回执和会话版本。对未匹配的申请同样限流，统一提示，事务内再次确认归属，测试覆盖改密前的会话失效。

- 注册与绑定应由 PB 根据绑定标志和登录态指定用途，Web 只允许对应的模板。提示使用成功响应中的签名，避免页面与实际发件签名不一致。

- 注册撤回同意时中止短信请求，成功与失败回调都不能改写后续表单或重置新的人机验证。已被供应商受理的发送无法撤回。

- 注入工具在无法禁用回显时必须中止。拒绝覆盖已有 AccessKey，保留独立的手机号加密密钥，测试只使用临时文件。

- 关闭功能与撤销数据库迁移的效果不同。临时库 down → up 曾丢失两条绑定。反向迁移须在删除任何结构前检查已核验账号，存在时明确拒绝。用单独的停库副本复核。

- SDK 3.0.0 对空串和未定义值的处理不同。发送和校验共享同一套参数，未设置或纯空白时均省略 SchemeName。回归在 SDK 的 callApi 边界检查序列化结果。
- 开关只影响新注册和自愿绑定。已有账号未绑定仍能使用原有功能。验证码挑战按手机号、用途及绑定账号区分，仅放行最近一次成功发送的挑战。详见 [短信核验](SMS.md)。

- 安卓悬浮动画（2026-12-18）：华为 WebView 首页静置仍持续绘制。只去掉阴影会留下呼吸和眨眼循环，需同时检查伪元素和睡眠状态。对照测试要核对实际路由，静止帧减少会改变总帧数，不能仅凭卡顿帧占比推断交互变快。

- 资料库返回筛选（2026-12-18）：连续访问详情时，路由缓存可能丢失页面内快照。把公开走势开关同步到网址，进入详情时直接记录当前筛选；不将用户搜索词放进网址。

- 探索页回访（2026-12-18）：首屏同步测量与尺寸观察回调重复读取同一组卡片。优先使用观察回调的边框盒尺寸，旧内核才回读高度。列表未撑开时按页面高度补位，用户操作或离开页面须同时取消补位和定时器。

- 采价误拒同款（2026-12-18）：先去空格会把 Freedom Gundam 和 Noir Gundam 拼出 MG、RG。等级识别保留英文边界，另测机体编号、混合等级和跨词组合。

> 目的：让每次迭代越来越快——同一个坑只踩一次。
>
> 维护规则（对人和不同智能体会话同样生效）：
> 1. **动手前读相关小节**：环境操作 / 浏览器验证 / 表单契约改动前，先扫对应章节
> 2. **踩到新坑当场追加条目**，格式 = 症状 → 根因 → 对策，每条控制在 10 行内
> 3. 高频或致命的坑，同步一条一句话摘要到根目录 `CLAUDE.md`（每次会话自动加载）
> 4. 条目过时（工具升级、约定变更）就改写或删除，不留僵尸经验

---

## 按任务查阅

| 任务 | 对应章节 |
| --- | --- |
| 环境、构建、Windows 命令 | [§一](#environment)、§五 |
| 浏览器验收 | [§二](#browser) |
| 表单、类型、字段迁移 | [§三](#data-changes)、§四 |
| 仓库约定、协作与交接 | §六、§七；跨会话现场见[交接指南](HANDOFF.md) |
| 数据权限、钩子、实时事件 | [§八](#pocketbase) |
| OSS、CDN、私有桶与云上交付 | §九 |

<a id="environment"></a>

### 新产品线不能只更新 kitLines（2026-12-17）

新增产品线后改件白名单测试失败。展柜的 productLine 与改件 fitScopes 在迁移时分别快照，前端分类更新不会同步旧库。新增选项时使用增量迁移更新两处，保留历史值，并核对迁移并集与前端选项。

## 一、开发服务器与构建（最致命的坑）

### 模型库重进与返回（2026-12-20）

- 主动进入也复用了上次推荐种子，详情返回又会因新增浏览偏好改变顺序。用历史项标记区分后退与新入口，返回按原 ID 顺序核对当前目录。回归分别检查首批交集、多页返回顺序和手动筛选跨频道保留。

### 模型库切换排序重复下载目录（2026-12-18）

- 切换日期排序也会重新下载全量候选，返回深页时又串行读取每一页。排序只影响本机顺序，复用公开目录时应排除排序字段，保留全部服务端筛选条件。失败立即淘汰，详情按页限并发，按原 ID 顺序还原。

### 资料库子路由传输成本（2026-12-18）

- 症状：资料库、单品、想买清单 HTML 均约 1.68 MB，访问单款也带五千余个首图路径。
- 根因：共享布局向客户端 Provider 注入整库，React 每次序列化。图片签名还重复合并整个清单。
- 对策：按页传输、按需批量补图，按清单引用复用索引。上线对照压缩前后字节、详情页无关图片计数、首字节和完整响应。


### 开发模式打包了生产预热依赖（2026-12-20）

- 症状：生产构建正常，开发页却报 500，instrumentation 依赖链出现 node:crypto 的 UnhandledSchemeError。
- 根因：复合条件提前返回未使开发编译剔除模型索引的动态导入。
- 对策：用 Node 运行时与 production 的正向条件直接包住导入，分别验证开发页 200、生产调试入口 404。

### Windows 工作树经目录联接时，Node 脚本可能静默退出

- 在目录联接下运行 P2G 测试时，子进程没有输出且退出码为 0。Node 将 `import.meta.url` 解析到实际路径，`process.argv[1]` 却保留联接路径，导致入口判断失败。
- 在该工作树运行 `node -p "require('fs').realpathSync.native('.')"`，切换到输出目录再执行验证。同一条 Smoke 拒绝用例应输出 `smoke_group_forbidden` 并返回 3。

### 1.1 `next dev` 运行中执行 `npm run build` → 页面"假死"
- **症状**：SSR HTML 完全正常（curl 检查全过），但页面上**一切点击无响应**、抽屉/弹窗打不开，像产品 bug
- **根因**：dev server 与生产构建共用 `.next` 目录，build 覆写后旧 dev server 引用的 chunk 全部 404 → 页面从未水合（只有 SSR 骨架，无 React）
- **诊断特征**：`window.next` 为 undefined；DOM 节点无 `__reactProps$` 键；`/_next/static/chunks/*` 返回 404；`.next/server/webpack-runtime.js` 引用不存在的 `vendor-chunks/*.js`
- **对策**：
  - 预防：构建/验证前查端口占用者身份：`netstat -ano | grep :3000` → `powershell "(Get-CimInstance Win32_Process -Filter 'ProcessId=<pid>').CommandLine"`
  - 恢复：杀进程 → `rm -rf .next` → `npm run build` → `npm run start`
  - **dev 与 build 互斥**，二选一
- **2026-11-30 复发（agent 侧）**：发版批次里在同一 worktree 连跑 `Remove-Item .next` + `npm run build` + `next start`，而用户的「LEMO一键启动」脚本正用 `next dev` 占着 :3000 —— 用户侧看到的是**整页无样式**（蓝链、默认字体、单列），比 §1.1 的"假死"更唬人。
  - 新增判据：**HTML 里连 `/_next/static/*.css` 链接都没有** + `/_next/static/chunks/polyfills.js` 404（dev 的清单指向已被 build 覆盖的产物）。
  - 恢复：`taskkill` 掉 `npm run dev → next dev` 三个 node 进程（identity 用 CommandLine 认）→ `Remove-Item .next` → 重新 `npm run dev`（保持用户启动器那种 `cmd /k npm run dev` 窗口形式）→ 等端口 + 抽一个 chunk curl 200。
  - **收尾纪律补充**：会话里只要跑过 build/`next start`，收尾必须再查一次 :3000 是不是**用户自己**的 dev server（不是自己起的就别杀，但也别让它的 .next 被污染）；分工作要用独立 worktree（`docs/PARALLEL.md`）。
- **2026-11-30 二次复发（`next start` 版）**：在同一 worktree 里先 `next start` 起了预览，再改 CSS 重跑 `npm run build` —— 旧进程继续按**启动时的 manifest** 吐 HTML，指向已不存在的 CSS hash，浏览器看到的是**改前样式**（computed style 与源码不符，极易误判成"规则写错/没进包"）。
  - 判据：`curl` 页面抽出的 `/_next/static/css/<hash>.css`，在 `.next/static/css/` 里**找不到该文件名**（或文件里 grep 不到刚写的类名）→ 就是陈旧服务，不是 CSS 问题。
  - 对策：`build` 与 `next start` 同 worktree 时**先停服务再构建、构建后重启**；验证前先确认 serving 的 CSS 里能 grep 到新类名。

### 独立工作树上跑闸门：`node_modules` 要整棵拷（含 `worker/node_modules`），`npx` 本机被签名策略拦（2026-12-01 页脚批实测）

- **症状**：新建 worktree 直接跑测试，30 个套件里 2 个（`tests/worker/sweep`、`tests/worker/pipeline-gate`）整份 FAIL，报 `Cannot find package '@gltf-transform/core' imported from worker/process.mjs`；其余 297 条全绿——看着像测试或依赖坏了。
- **根因**：`worker/` 有自己的 `package.json` 与独立 `node_modules`（`@gltf-transform/*` 只装在那里，不在根 `node_modules`），worktree 只拷根那份就缺。
- **对策**：`robocopy <主仓>\node_modules <worktree>\node_modules /MIR` **外加** `worker\node_modules` 同款拷贝（比 §2.29 的 Junction 安全：不会出现"先删 worktree 再摘链接"把主仓依赖啃掉的风险）；拷完 315 全绿。
- **本机附加**：PowerShell 执行策略拦 `npx.ps1`（"未对文件进行数字签名"），worktree 里一律直调二进制：`node node_modules/typescript/bin/tsc --noEmit`、`node node_modules/vitest/vitest.mjs run`、`node node_modules/next/dist/bin/next build`。
- **2026-12-19 补**：主工作树可能落后 `origin/main`（本次差 7 个提交、`qrcode-generator` 只在远端）→ 从主仓拷 `node_modules` 会缺包。全新 worktree 直接 `npm ci`（用 worktree 自己的锁文件），`worker/node_modules` 再单独补（只读 Junction 够用，**别对主仓 node_modules 跑 install**）。
- **改文件前读工作树那份**：主仓落后时同路径内容会不同（本次 `/me/page.tsx` 的 `prefetch={false}`），照主仓内容写 patch 必然 hunk 不匹配；`git worktree` 建立后所有 read/patch 都指向工作树。
- **2026-12-19 追加**：主工作树落后 `origin/main` 时，整棵拷来的 `node_modules` 会缺**新加的直接依赖**（本批 `qrcode-generator`），build 才报 `Can't resolve 'qrcode-generator'`（看着像代码引用错）。判据：`git diff main origin/main -- package.json` 只有依赖差异 → 在 worktree 跑 `npm ci`（`npm.ps1` 被签名策略拦，用 `E:\nodejs\npm.cmd`），别一个个 `--no-save` 补。

### `next dev` 在整站任一页 500：instrumentation 的 `node:crypto` 进不了 edge 编译（2026-12-19 搜索页批实测）

- **症状**：独立工作树（origin/main 基线 + `npm ci` 全新依赖）`next dev -p 3100` 打 `/` 或 `/search` 都是 500；日志 `Module build failed: UnhandledSchemeError: Reading from "node:crypto" is not handled by plugins`，import 链 `node:crypto ← src/lib/knowledge/public-index.ts ← src/lib/kitIndex.server.ts`。同一份代码 `next build` + `next start` 完全正常。
- **根因**：`src/instrumentation.ts` 的 `await import("./lib/kitIndex.server")` 写在 `NODE_ENV !== "production"` 早退之后；dev 构建保留了这条分支，动态 import 进 edge 的 instrumentation 图，`node:crypto` 在 edge 无 handler。生产构建把整段 DCE 掉，所以 build 永远看不到。
- **对策**：验证一律起 `next build` + `next start`（独立工作树 + 独立端口）；见到 `UnhandledSchemeError` 先确认是不是 dev-only，别怀疑自己的改动，也别为它改业务源码。


### 跨 chunk 的「模块级变量」不是单例：layout 写、page 读永远是两份（2026-12-01 展柜批实测）

- **症状**：底部导航（layout chunk）往一个小模块写状态，页面组件（page chunk）读同一模块，读到的永远是初值——同页「+ → 添加藏品」在展柜加载期点击被吞，排查时看不出任何报错。
- **根因**：Next 按 chunk 各自打包，小模块被 **layout 与 page 两个 chunk 各内联一份**；两份模块作用域互不相通（不是同一个模块实例）。
- **对策**：需要跨 chunk / 跨组件共享的「一次性状态」放 **window 单例**（如 `window.__lemoXxxAt`），或用事件 + 挂载时消费缓冲；不要依赖模块级变量。判据：怀疑时在控制台读该变量，看写入侧与读取侧是否同一个值。
### 1.2 服务启动失败但以为起来了（EADDRINUSE）- **症状**：`npm run start` 后台跑着，端口也有响应——其实是**别的旧进程**在服务
- **对策**：起服务后必做两步确认：① 日志出现 `✓ Ready`；② `curl` 页面 200 **且**从 HTML 里抽一个 chunk URL curl 也是 200
- **2026-12-19 补**：先 `netstat` + 看占用进程 CommandLine——常见是**另一个 worktree 的旧 `next start`**（本次 :3100/:3101 各有一个，服务的是旧构建，新路由 404 会被误判成"路由没编进去"）；换一个空闲端口（如 3111）比杀别人的实例安全。

### 1.3 TaskStop 杀不干净子进程
- **症状**：后台任务已停，端口仍被占用
- **根因**：TaskStop 只杀 bash 包装进程，node/msedge 子进程存活
- **对策**：`netstat -ano` 找 LISTEN 的 PID → `taskkill //PID <pid> //F //T` → 再 netstat 确认端口释放

### 1.4 会话后台任务扛不过 compact/退出 → 本地后端静默死亡（1.3 的对偶坑）
- **症状**：Claude 后台任务起的 `pb:serve` 在会话压缩/退出后被拆掉，:8090 无监听；前端回落**离线 mock 模式**（「我的」页恒演示 u1），用户侧表现为「退出登录刷新后没作用」——像登出 bug 实为后端挂了
- **对策（2026-10-21 二次实证加固）**：跨会话常驻的本地服务**不要挂 Claude 后台任务**；`Start-Process` 脱管也实测扛不过 compact（起了又死）→ 用 **CIM 挂到系统进程树**：写 .ps1 跑 `Invoke-CimMethod Win32_Process Create`（CommandLine+CurrentDirectory），新进程父=WmiPrvSE.exe，与会话进程树无关；起后 health 200 + netstat 记 PID + CommandLine/ParentProcessId 验身份（收尾清单要杀）
- **CIM 假成功坑**：端口被旧实例占用时 `Invoke-CimMethod` 照样 ReturnValue=0 并给 NewPID，但新进程绑不上端口秒退——重启前必须先 taskkill 旧实例（验身份后）并 netstat 复核端口空闲，CIM 返回后必 curl health 实证
- **排查口诀**：用户报「登录态/退出异常」先 `curl :8090/api/health`，别先怀疑前端代码

### 1.5 双会话并行 build 互污 .next（红线1 实战延伸：不止 dev×build，build×build 同炸）
- **症状**（批次13 双会话实证）：编译全绿 21/21 页后收尾炸 `ENOENT rename .next/export/500.html`；`rm -rf .next` 重跑又炸 `ENOENT routes-manifest.json`——两次失败点还不同
- **根因**：另一并行会话同时在跑 `npm run build`，两个 next build 共享同一 .next 目录互相删写（对方进程 12:59:59 启动，CIM CommandLine 实锤）
- **对策**：build 前不止查 :3000 端口——**CIM 列 node 进程 CommandLine 匹配 `next.*build|npm.*build`**，有并行 build 就轮询等它结束（进程数=0）再跑；静默窗口重跑一次即绿。并行分工纪律（PARALLEL.md）在双主对话场景同样适用：build/serve/CDP 独占资源单点收口

### 1.6 跨会话环境孤儿化：进程/临时件/数据库全不可信，恢复会话先盘点四件
- **症状**（批次13 双会话实证）：上一会话中断后 ① next start/serve 成孤儿子进程（shell 死子存活——随时可能被系统清理回收，验证中途 ECONNREFUSED/页面全灭）；② %TEMP% 上午的脚本被清理策略清掉（node 报 MODULE_NOT_FOUND）；③ **数据库已被并行会话终清**（b13 账号/帖全没了、users 只剩 3 个——初判误为「数据回滚事故」，实为对方会话的正常收尾）；④ next build 尾段 ENOENT（nft.json）→ BUILD_ID 缺失 = 陈旧 .next 崩溃残留（§1.5 互污之外的第三形态：残留污染）
- **对策**：恢复会话开工前必盘点四件——端口监听者身份（netstat+CIM CommandLine）/ 临时脚本存在性（ls %TEMP%）/ DB 数据面（关键集合 total 快查）/ git status；seed 与 cleanup 脚本一律幂等可重跑（撞 UNIQUE 复用既有行）；build 失败先 `rm -rf .next` 全量重建再定性

### 1.7 会话 token 消耗纪律（2026-10-21 发版自查实证，五条全是本轮真实浪费）
- **① 转录/任务输出文件是 JSONL**：每行=完整对话 JSON（含 thinking/工具结果全文），裸 `grep -B/-A` 命中 2 行即吐 ~15k 纯噪音——必用 `grep -o` 只取匹配段或先 `cut -c1-200` 截行宽
- **② 长输出命令必 `tee` 落盘再 tail**：探针首跑直接 `| tail -60` 截丢前段 FAIL → 71 项生产探针全量重跑+探针账号再建删一轮；`| tee file | tail` 一个词省一整轮
- **③ commit message 首行短标题（≤50字）+空行+body**：巨型单行 message 被 gitStatus/`--oneline` 每会话全文回显反复重读（已同步 CLAUDE.md）
- **④ Windows 身份杀进程/内联转义脚本直接 Write 落盘 .ps1/.mjs**：bash 双引号内联 PowerShell 吞 `$_`（§八.33⑤ 重踩）、node -e 转义炸各浪费一轮——「临时脚本一律 Write 落盘」纪律覆盖所有内联场景
- **⑤ 一批次一会话 + 计划完成即截断 plan 文件**：长会话多次 compact 每次 ~10k 摘要且上下文只增不减；已执行完的 plan 文件每轮全文注入 ~12k——完成后截断为存档指针（保留未尽事项），细节已在 CHANGELOG/commit 不会丢

### 1.8 web 镜像重建范围由 `.dockerignore` 决定，不是由"改没改 src"决定（2026-10-23）
- **症状**：发版耗时在"5 分钟"与"25 分钟"之间无规律跳变，误以为机器状态问题
- **根因**：web 镜像 `Dockerfile:34` 是 `COPY . .`——build 层缓存键 = **整个构建上下文的内容哈希**。原 `.dockerignore` 没排 `docs/`、`*.md`、`scripts/`、`backend/`，于是改一行 LESSONS、改一个 pb_hook 都让 `COPY . .` 失效 → 2C2G 上重跑 ~24 分钟 `next build`；只有"上下文一个字节都没变"的提交才吃到全 CACHED 的分钟级
- **对策**：`.dockerignore` 补 `docs/ scripts/ .qoder/ .claude/ *.md **/*.md`，并把四条 backend 细规则收成 `backend/`（pocketbase 镜像上下文是 `./backend`，不吃根 ignore，互不影响）。**注意**：改 ignore 后的第一次部署仍要付一次全量重建（层哈希变了），之后纯文档/钩子批次才回分钟级
- **判定口径**：怀疑"为什么这次构建慢"先 `git show --stat <commit>` 看动了哪些路径，再对照 `.dockerignore`；别先怀疑饥饿（§八.33 的特征是 ssh/HTTP 全 000）

### 1.9 web 镜像外运：本地构建 + save/load，服务器不再编译（2026-10-23 定稿，deploy.mjs v3）
- **动机**：编译成本花在强机器上——2C2G 上 `next build` 24.1min（本会话日志实测），本机分钟级；服务器只搬运结果 + 起容器
- **链路**：本地 `docker build`（`NEXT_PUBLIC_*` 三键从服务器 `.env` 现取——构建期内联进 bundle，值必须同源；只取这三个公开键，密钥不过脚本）→ `docker save | gzip -1 | ssh "gunzip | docker load"` → 服务器 `build pocketbase` + `up -d` + 三查；`--server-build` 一键回退旧路径
- **安全阀**：外运前置硬校验 = 工作区干净 + `HEAD == origin/main` + 本地 daemon 在跑，任一不过直接退出——否则镜像可能装进未推送代码
- **坑①**：compose 的 web 服务**没有 `image:` 键**，镜像名是隐式 `<项目名>-<服务名>`（/opt/lemo → `lemo-web`）——本地 build 必须 `-t lemo-web:latest`，名字错了服务器 `up -d` 会当镜像缺失去自建，外运白做
- **坑②**：Windows 上 Docker Desktop 进程起来 ≠ 引擎就绪（`docker version` 的 Server 段空着能持续一两分钟），脚本前置探测要报"启动 Docker Desktop 或 --server-build"而不是静默回退

### 1.10 判断一处延迟是不是"用户付的"，先看 build 输出里那路由是 ○ 还是 ƒ（2026-10-23 性能批实证）
- **踩法**：`apiConfig.mockLatencyMs = 250` 的模拟延迟被 `build.ts` 三个函数用着，我据此断言"用户每次进预拼装页都白等 250ms"——**错**。`/build` 在 `npm run build` 输出里是 **○（Static，预渲染）**，`getBuildModels()` 在**构建期**就跑完了，那 250ms 是一次性构建成本；生产实测 `/build` TTFB 58ms ≈ 纯 RTT，压根没有延迟。真正每次请求都睡的是 **`/build/[modelId]`（ƒ 动态）**，实测生产 318–330ms vs 改后 8–12ms
- **判定口径**：`npm run build` 尾部那张路由表就是权威——`○ (Static) prerendered`＝构建期跑、用户不付；`ƒ (Dynamic) server-rendered on demand`＝每次请求跑、用户付。看到"某处有人为延迟/慢查询"先查它的调用方落在哪种路由上，再决定值不值得改
- **推论**：本项目里 `no-store` 让 `/` 与 `/posts/[id]` 都是 ƒ（`pocketbase.ts` 的健康探测 `cache:"no-store"` 会把整条路由拉成动态），所以**首页与帖子详情每次都真跑 RSC**；而 `/build` `/cabinet` `/me` `/login` `/admin` 都是 ○，数据全靠客户端挂载后取——延迟归属完全不同，别一概而论
- **性能对照必须同口径**：localhost 的 177ms 和生产的 689ms **不可比**（RTT ~1ms vs ~55ms），拿它当"加速 3.9 倍"是自我欺骗。跨环境只能比**请求条数**这类结构性指标（本批：路由切换 6 条 count → 0 条）；毫秒数必须同环境新旧对照，或者拿生产旧代码当对照组打同一探针

### 1.11 Windows 脚本 spawn("bash") 会解析到 WSL 壳：传输管道显式找 Git Bash（2026-10-24 发版实证）
- **症状**：`npm run deploy` 镜像构建/导出全绿，`docker save | gzip | ssh` 传输段炸 `<3>WSL ERROR: execvpe(/bin/bash) failed: No such file or directory`
- **根因**：deploy.mjs `spawn("bash", ["-c", …])` 在 Windows 走 PATH，首位是 `C:\Windows\System32\bash.exe`（WSL 启动器）；本机 WSL 只有 docker-desktop 发行版、无真 Linux 根，bash 启动即 execvpe 失败。**Git Bash 装在 E:\Git 且不在 PATH**（`where bash` 看不见它，别信 dir 双命令连跑的输出归属）
- **对策**：deploy.mjs 内置 Git Bash 落地路径候选表（C:\Program Files\Git / E:\Git / D:\Git / scoop）`existsSync` 显式解析；失败时报错打印所用 bash 路径。**判据：凡 Windows 下 spawn("bash") 的脚本都要显式解析宿主**；连带纪律：改部署脚本本身会弄脏工作区，触发外运前置"工作区干净"硬校验——工具修复先 commit 再 deploy，别 stash 绕
- **追加（2026-12-07）**：想在本地手工跑 `tests/scripts/deploy-shell.test.ts`（正常按设计整体跳过）时，把 `E:\Git\bin` 前置到 PATH 也不够——MSYS 启动会把 `/mingw64/bin` 插到最前，假 `curl`、假 `ssh` 被真命令抢占，结果是 4 例假红：健康检查两例（真 curl 连不上 → `HTTP 000000`）、deploy 控制流两例（真 ssh → exit 2）。**判据：这 4 例本地红不是回归，POSIX shell 用例的权威验证在 CI**；真要本地复现先 `command -v curl` 确认解析到的是假命令

### 1.12 本机代理死 + GitHub 直连重置时的推送通道：借部署服务器 ssh -D 隧道（2026-10-25 发版实证）
- **症状**：push 报 `Failed to connect to github.com port 443 via 127.0.0.1`（git 代理 127.0.0.1:7897 指向的代理应用没开）；置空代理直连又 `Connection was reset`（墙内直推不稳，2026-10-22 那次能直连是运气好）
- **对策（已两次实证）**：部署服务器（阿里云）到 GitHub 通畅 → `ssh -D 11080 -N root@<服务器>` 起 SOCKS 隧道，`git -c http.proxy=socks5h://127.0.0.1:11080 push` 即通。**隧道会偶发 schannel close_notify / SOCKS channel connect 超时**（服务器→GitHub 路由间歇抽风，curl 探测 200 但首连可到 15s）——别恋战，杀隧道重起 + 重试（本会话重试环第 1 轮即过）；用完即杀
- **判读纪律**：`npm run deploy` 外面包一层 `Tee-Object` 时 **PowerShell 包装层的 exit code 不可信**（docker stderr 进度行被 PS5.1 当 error stream → 包装 exit 1，实际 DEPLOY_EXIT=0）——判成败看脚本自己的 `DEPLOY_EXIT=` 与三查行，别看包装层退出码

10. **deploy.mjs 的 remoteScript 是 JS 模板字符串，注释里出现反引号会当场截断模板**（2026-11-04 实证）：给 worker 加门控时，shell 注释里写了 `` `docker compose config --services` `` —— 反引号直接闭合模板串，`node --check` 立刻 `SyntaxError: Unexpected identifier 'docker'`，症状酷似"shell 语法错"。对策：**模板串内的 shell 注释一律不带反引号**（命令名用裸文字写）；验证顺序 = ① `node --check scripts/deploy.mjs` ② 把 remoteScript 抽出来（`${...}` 占位替换）落盘 ③ `sh -n` 验 POSIX 语法 ④ 再单独验谓词本身（`docker compose config --services | grep -qx worker`，不开 profile 时必须为假）。第 ④ 步是真正决定"这次发版会不会去碰 worker"的那一刀，别只靠读代码。

### 1.13 列表页首屏chunkdiff：重依赖被静态 import 拖进轻路由，移动端入口卡半秒（2026-11-13 王睿报障实证）

- **症状**：M2 发版后手机端点进 /build 卡约半秒；桌面无感（parse 快），**只有移动 CPU 付账**，本地复现要按移动端读chunk而不是看桌面体感。
- **根因**：`ModelList.tsx` 静态 import 了 `ModPartExperience`（浮层），three.js 全家桶三块 raw 924KB + R3F/drei 两块跟着进 /build 首屏chunk组——规范 §01.1「列表页不加载完整 3D 资源」原意指 3D 资产，**JS bundle 同理**：浮层只在点卡后挂载，首屏 parse 它纯属替用户保管行李。
- **对策**：`next/dynamic(() => import(…), { ssr: false })`——浮层由客户端状态挂载、SSR 本就不渲染它，ssr:false 零渲染差异；three 组chunk移到点「体验」时按需拉。
- **闸门手法（chunkdiff）**：`curl 路由HTML | grep -o 'src="…chunks…js"'` 取首屏chunk列表，与首页列表 `comm -13` 求差集再称字节：修前 /build 比 / 多 6 块 ~1.01MB（含 three 三块），修后只多 1 块 21KB 页面块。**任何往轻路由加重组件（3D/图表/编辑器）的改动，交前跑一次这个 diff**；修完必须回点一次重入口（本例：浮层 dialog+canvas 截图）证按需链没断。

### 1.14 一个 `cache:"no-store"` 的 fetch 会把整条路由钉成动态，ISR 静默不生效（2026-11-14  perf 批实证）

- **症状**：首页//build 加了 `export const revalidate = 60` 后构建表仍是 ƒ；生产 TTFB 0.3–0.5s/请求不变。**revalidate 是"请求级"配置，路由被任何请求级 opt-in 顶掉时它不报错、只是静默失效**。
- **根因**：路由图里任何一个 `fetch(..., { cache: "no-store" })`（本例 = pocketbase.ts 的健康探测）都会把整条路由 opt-in 成动态渲染；PocketBase SDK 的默认 fetch（不带 cache 选项）**不钉**（Next 15 默认 fetch 不 opt-in，构建表对照实证）——钉与不钉只差显式 no-store 这一种写法。
- **对策**：健康/探测类 fetch 改 `next: { revalidate: N }` 与页面窗口同寿命（客户端忽略该选项，行为不变）；**加 revalidate 后必查构建表该路由是 ○ 且带 revalidate 列**（或 prerender-manifest），ƒ = 没生效，别拿"我写了 revalidate"当验过；warm/cold 两次 TTFB 实测（warm 应毫秒级）才是最终判据。
- **连带纪律**：深链 searchParams 在服务端读也会钉动态——ISR 页的 URL 参数改由客户端组件挂载时读（本例 ModelList 两段 dispatch：pick-view 先切库、pick-category 再投档，守卫顺序不可换）。

### 1.15 本地浏览器上传失败 ≠ 上传代码坏：客户端 PB 基址是构建期内联，与服务端运行时基址不一致（2026-11-15 实证）

- **症状**：本地种子栈（PB 8091 + next 3100）浏览器上传，票据 200、OSS PUT 200，但建 mod_parts 行 POST **400**；抓包发现客户端打的是 `127.0.0.1:8090`（别会话 Docker 栈的 PB），不是种子 8091。
- **根因**：`apiConfig.pbUrl = NEXT_PUBLIC_POCKETBASE_URL ?? "http://127.0.0.1:8090"` 是**构建期**内联进客户端 bundle；服务端 RSC/route 用**运行时** `LEMO_PB_SERVER_URL`。只给运行时注入 8091、构建时没设 NEXT_PUBLIC，就造成「验 token 走 8091 过、浏览器建行打 8090 被拒」的双基址撕裂。8090 上恰好有别的 PB 在跑，故不是连接拒绝而是 400，更易误诊成 schema/权限问题。
- **对策**：本地要测浏览器写链路，**构建时**就 `NEXT_PUBLIC_POCKETBASE_URL=http://127.0.0.1:8091 npm run build`，运行时再 `LEMO_PB_SERVER_URL=…8091`，两基址对齐；只改运行时 env 重启无效（客户端基址已烤进 bundle）。生产 deploy 自带正确 NEXT_PUBLIC，不受本地这次重建影响。
- **判据**：上传失败先抓包看建行 POST 的**主机:端口**是否等于种子 PB，再怀疑代码；票据/PUT 绿而建行红 = 基址或 token 归属问题，不是表单/校验问题。

### 1.16 PowerShell 改 UTF-8 源码 = 中文读成 GBK 再写出（2026-12-02 agent 改版实证）

- **症状**：用 `(Get-Content x -Raw) -replace ... | Set-Content -Encoding utf8 x` 批量改 `mascot.css` / `MascotPet.tsx`，中文注释和字符串全变成「灏忎箰…」；Next dev 报 CSS `Unclosed string`、/agent 直接 500，看起来像样式写错。
- **根因**：Windows PowerShell 5.1 的 `Get-Content` 默认按 ANSI/GBK 读 UTF-8 无 BOM 文件，写回时再转 UTF-8，双重转码；`Set-Content -Encoding utf8` 还会补 BOM。
- **对策**：改源码一律用编辑工具（保留 UTF-8 无 BOM）；必须脚本批改时用 `[IO.File]::ReadAllText($p,[Text.Encoding]::UTF8)` + `[IO.File]::WriteAllText($p,$t,(New-Object Text.UTF8Encoding($false)))`，改完 `git diff` 看中文与首字节（EF BB BF）自检。

### 1.17 首屏先量图片：PocketBase 对 webp/gif 的 thumb 会输出更大的 PNG（2026-12-07 首屏性能批实证）

- **症状**：移动端首访（Fast 3G + 4× CPU）LCP 9.1s，图片传输 1.49MB；瀑布流 6 张卡各 232KB，而卡片在 390px 屏上只显示约 180px 宽。
- **根因**：PocketBase 0.40 给 **webp/gif** 原件生成 `?thumb=640x0` 时重新编码成 PNG——实测 780×1688 / 51KB 的 webp → 640×1385 / **232KB**（4.5×），`1080x0` 更到 487KB；同一文件不带 thumb 只有 51KB。上传链路 `compressImageFile` 统一把照片压成 webp 后，全站列表图反而被「缩略」放大。
- **对策**：`derivePhotoUrl` / `derivePhotoList` / `deriveAvatarUrl` 里 `.webp|.gif` 源文件一律回原图直链（JPEG/PNG 仍走配置档位）；`tests/lib/media-thumb.test.ts` 锁住分派。首屏图片 1.49MB → 0.36MB。
- **判据**：不要假设「缩略图档位一定更小」。给列表图加档位前先 `HEAD` 比 `原图 Content-Length` vs `thumb Content-Length`；`Content-Type` 变成 image/png 而文件名是 .webp 就是踩到了这条。

### 展柜等照片时先看请求何时发出（2026-12-18）

- 本地刷新展柜，预拼装存档查询耗时 488 毫秒，身份确认和展柜照片请求均排在其后。
- 全图切换后立即刷新偶发丢失，逐次异步开库会推迟写入。复用页面内的 IndexedDB 连接，点击时发起并提交事务，保留立即刷新验证。
- 首次迁移保留顺序。与当前页面无关的存档拉取改为后台合并，收到响应后核对账号和本地存档，避免切号或新进度被覆盖。

### 模型库预载顺序要和实际推荐一致（2026-12-18）

- 服务端按名称预载图片，客户端却按随机种子、收藏和关注排序，预载会抢占真正首屏的带宽。
- 在确定当前页型号后并行取封面和资料。批量返回的签名仅用于缩略图，长时间停留后可沿用稳定的站内地址重新签发。

### 1.18 静态 ISR 页的 Promise.all 不向首屏收费，但向「每 60s 的第一个访客」收费（2026-12-07 首屏性能批实证）

- **口径**：首页 `revalidate = 60` 是 `○ Static`（构建表 + `x-nextjs-cache: HIT` 双证）——平时 TTFB 个位数毫秒，RSC 取数只在构建期和每次过期重验证时跑。**所以「首屏慢」的主因通常不是 RSC 取数，而是 bundle/图片/水合**；把 `Promise.all` 里的非首屏数据挪走，收益在「冷缓存/刚过期」与 HTML/RSC payload 上，不在热路径 TTFB。
- **实证**：`STALE` 后的首个请求基线上要 3.5s（5 条 Promise.all：广场/论坛/广告/官方/公告，其中广告开关还是关的、查询白跑）；去掉论坛/官方/广告后只剩 3 条，`STALE` 首探百毫秒级。HTML gzip 也从 18.6KB 降到 12.3KB。
- **对策**：静态页的 Promise.all 只放**首屏可见**数据；非首屏频道改成客户端首次访问时取数（`next/dynamic` + visited 门控）。想看流式 Suspense 的话先确认路由是 ƒ 动态——静态预渲染场景 Suspense 不会把数据拆成后续流。
- **顺带**：`featureFlags` 关掉的功能不要再在 RSC 里无条件取数（本次 `plazaAds=false` 却仍 `getPlazaAds()`）。

### 1.19 新工作树引用旧依赖时，类型检查可能通过而测试无法加载（2026-12-18）

- **症状**：多个采集测试报找不到 robots-parser，类型检查正常。
- **根因**：主工作树的 node_modules 缺少新分支锁文件中的依赖，TypeScript 未覆盖相关脚本的运行时导入。
- **对策**：先核对工作树依赖目录是否为链接，解除链接后在独立工作树执行 npm ci，避免修改主工作树。

---

<a id="browser"></a>

## 二、浏览器自动化验证（CDP / headless Edge）

### 独立静态域的离线冷启动（2026-12-26）

- 症状：展柜 HTML 在 Cache Storage 里，断网后却只显示无样式页头。普通 HTTP 缓存命中时很难复现。
- 根因：页面预存与工作线程只处理同源请求，漏掉 `assetPrefix` 产出的 JS 和 CSS。
- 对策：白名单校验完整静态地址，先写带指纹的依赖，最后换匿名外壳。CDP 清普通缓存后断网关页重开，分别验同域与独立域。用 `scripts/check-pwa.mjs` 验带图入柜、重开与模拟同步。正式账号的联网保护检查单独验收。

- 刷新对话页偶发 React #418，所有脚本均正常返回。路由尚未就绪时，React 会反复尝试水合外层 main。只在 AgentChat 外加 Suspense 仍可复现。将边界放在 MainShell 中包住对话路由的 children，保留预渲染。测试时暂缓对话脚本，检查外层可独立加载，放行后确认原对话节点仍连接且输入框可用。

- 固定悬浮层避让多行输入框时，开启减少动效仍可能残留上一次位移。极短的 CSS 过渡会让清空 translate 后立即读取的矩形仍带旧偏移。以固定层 offsetTop 和 offsetHeight 计算绝对避让量，回归单行、多行、再缩回。


### 详情首屏评论草稿随身份加载消失

- 进入改件后立即评论，选表情时配字消失。浏览器记录显示输入早于 self-flags 返回，评论栏的账号键从临时访客变为本人，输入框随之重建。
- 保留按账号隔离草稿的键，先记录打开意图，等 useAuth 就绪再展开。回归主动延迟 self-flags，验证首次点击可用且配字与表情均保留。

### 藏品留言偶发加载失败

- 打开藏品详情时互动接口先出现 `ERR_ABORTED` 再返回 200，页面仍显示重试。登录态就绪触发第二次读取，前置查询的完成顺序不固定，旧视图反而可能后发请求，触发 PocketBase 自动取消当前请求。
- 互动聚合读取与分页回退统一使用 `requestKey: null`，由视图丢弃失效结果。并发读取同一藏品并验证留言表情和回复。

### 表情插入后光标偏到末尾

- 在 happy-dom 中，`setRangeText(..., "end")` 把新选区末端算成起点加替换后的全文长度。插在中间时继续输入会跑到文末。
- 插入前按选区起点和插入文本长度记录光标，替换后显式调用 `setSelectionRange`。组件测试保留后缀，浏览器再验连续插入和退格。

### 连续跑评论规格触发限流

- 两个规格单跑成功，串行跑到第 11 条评论时被拒。隔离库在同一轮浏览器测试内共享，按账号累计每分钟评论数。
- 多批写入使用不同的普通测试账号，保留服务端限流并连跑相关规格。

### 后台测试仍向日常浏览器添加安装页

- 症状为短信演练每次重启服务都新增本机标签页。PocketBase 0.40.5 在没有普通超管时调用系统浏览器，隐藏终端和使用无头 Playwright 无法阻止它。
- 在临时库初始化测试身份，启动前按实际数据路径只读核验，失败立即停止。演练检测安装提示但绝不打印安装链接。CDP 从本轮临时目录读取调试端口，禁止连接用户浏览器。

### 资料库补价后返回位置偏移（2026-12-18）

- 症状：390px 降速验证时，返回三页列表后，点击的型号偏移 709px，历史记录里的滚动值仍正确。
- 根因：按旧坐标滚动后报价才填充，前方卡片变高，浏览器按当时的可见内容校正滚动。
- 对策：按原链接和视口偏移恢复，在列表高度变化时短暂跟踪，用户输入后停止。验证比较卡片的屏幕位置。

### 资料库续页重复拉取报价（2026-12-18）

- 症状：连续翻十页只展示 300 款，报价查询却累计带上 1,650 个型号，且加载中旧价格消失。
- 根因：每次追加都清空报价并从头分批读取。只按数组长度续查又会在切换筛选、失败重试和跨日时漏价。
- 对策：校验报价时间窗口和已成功读取的列表前缀，仅在请求成功后更新进度。覆盖迟到响应和跨日清空，见 tests/perf/kit-prices.test.ts。

### 长列表的互动订阅（2026-12-18）

- 症状：百卡列表中单帖点赞会触发整列重新渲染，给卡片加 memo 仍会收到全量快照更新。
- 根因：每次广播都产生新的互动对象，外部订阅的更新独立于父组件属性比较。
- 对策：按帖子订阅布尔值与计数，单独覆盖点赞状态没变但服务端计数变化的情况。复测见 tests/perf/note-list.test.tsx。


### 表情输入和文本替换（2026-12-18）

受控输入框插入表情后，用布局效果在提交时恢复光标。延后到下一动画帧可能抢走随后建立的全选范围，导致替换变成插入。回归时在插入表情后立即替换内容并校验实际发送的整条回复。

### 评论跳转和浮层命中（2026-12-17）

模型详情保留站点底栏，帖子和改件详情则隐藏它。复用吸底输入框时，手机上能输入文字仍可能点不到发送。打开编辑器时暂隐所在页底栏，收起后恢复。用真实点击验证发送和刷新后楼层归属。

- 点评论数后排序按钮落进吸顶作者栏，右侧表情又可能被桌宠接管。仅断言可见会漏掉两处。
- 讨论区域用 scroll-margin-top 预留作者栏，进入视口时让桌宠避让。用长帖跳转后检查控件中心的 elementFromPoint，并验证短帖与窄屏。
- 草稿重新挂载后光标会落在开头。仅在打开或更换回复对象时定位到末尾，展开表情面板时保留手动选区。


### 网站与 Android 标志同步（2026-12-17）

- Android 桌面、系统启动屏、应用启动遮罩和离线页各自使用不同资源。只改网站会留下旧标志。
- 从同一 SVG 生成各端资源。自适应图标与系统启动屏需预留裁切空间，检查圆形蒙版下板件四角是否完整。

### 探索频道切换与返回
- 切换频道后列表回到首屏。频道切换会替换历史记录，单靠详情入口写入的 history.state 无法恢复列表。
- 切换前在内存记录筛选和滚动位置，分页补齐后再恢复滚动。搜索默认收起，浏览器测试先点对应频道放大镜。

### 淘宝详情页报价（2026-12-16）

- 症状：标题读成用户评价，规格与单价为空。
- 根因：评价区复用了标题类名，已选规格和单价块另有布局。
- 对策：先限定商品标题区，读取已选规格文本。备用价格块仅接受独立人民币金额，组合优惠和起售价留空，用脱敏页面结构回归。

### 模型档案行情纵轴（2026-12-16）
- 症状：桌面和手机都无横向溢出，但纵轴价格逐字换行。
- 根因：产品面板继承的 `overflow-wrap: anywhere` 让定位到绘图区左侧的绝对定位标签收缩到一字宽。
- 对策：轴标签声明 `width: max-content; white-space: nowrap`，截图外再检查标签高度。
### 2.0 `next start` 跑着的时候重建 `.next`，页面必然卡在骨架屏（2026-12-05 实证）
- 症状：`/admin` 打开后只有 4 行骨架屏、永远不出内容；HTTP 200、`Invoke-WebRequest` 也 200，看着像"取数卡住/权限探针不返回"。
- 根因：在 **`next start` 正在服务**时执行了 `npm run build`。构建会整体替换 `.next`，而老进程内存里仍是旧 chunk manifest → 浏览器请求的新 chunk 命中 404 或版本不符，React 根本没水合，于是 `useEffect` 一次都没跑，加载态自然是永久的。和 §1.1 的 `next dev` + `build` 互污是同一族问题，只是这里另一个进程是 `next start`。
- 对策：**构建与预览进程严格串行**——先 `Stop-Process` 掉占端口的 server，再 build，再 `next start`；或者反过来：只要 build 过，就必须重启 server。验收时先看 Network 有没有 404 chunk，再看业务断言（§2.1）。

### 展柜响应式布局验收（2026-12-13）
- 桌面单件海报撑满整页，横向无溢出检查仍通过。可选布尔值参与或运算得到 undefined，React 省略 data 属性，容器查询未命中。改用显式布局名，并断言桌面画布实际高度。

### 首页滑动与频道栏性能（2026-12-18）

- 频道栏开合时，长列表会随父组件更新，过渡高度又让浏览器每帧重排。将显隐和量高放在独立组件里，内容通过 children 传入，用位移做过渡，只在开合时调整留白。
- happy-dom 默认宽度 1024px，移动手势测试需设置手机宽度。对比浏览器 LayoutCount、卡片更新次数和切回位置时，保持相同视口、内容与滑动序列。

### 2.1 验证脚本第一步是"体检"，不是业务断言
- 30 秒体检省一小时误诊，顺序固定：
  1. Network 层：有没有 ≥400 的请求（尤其 `/_next/static/*`）
  2. 水合：`window.next` 存在？DOM 节点有 `__react` 前缀键？
  3. `document.elementFromPoint` 命中测试（点击目标是否被盖）
  4. 挂捕获监听记录事件（`isTrusted` / target），确认可信点击真的到达元素
  5. **以上全过，才允许怀疑产品代码**
- 采价扩展测试等待 Playwright 的 page 事件超时。Chromium 已创建报价标签页，但自动化上下文尚未收到事件。用 Target.getTargets 比对点击前后的新增标签页，核对站点、型号路径和报价参数，按 targetId 关闭本次测试页。
- 本项目已有前车之鉴：抽屉打不开 → 误诊为扩展干扰 / 非可信点击 / DismissableLayer，换了三轮方案，最后真凶是 1.1 的 chunk 404

### 通知展示时间与未读游标分开计算

通知聚合可以刷新展示时间，未读与分页仍用服务端写入时间。挂载列表不推进游标，主动标记只读到当前快照的边界；用服务端事务保证游标不会被旧标签页回拨。通知列表和徽标都读取同一私有游标，比较时保留 PocketBase 时间戳的毫秒。

### 点赞状态变化与阅读位置分离

同一个按钮在选中前后的计数槽和字重保持一致，热度排序使用最近一次显式排序的点赞快照。即时更新爱心与数字，避免更换图标节点或重排正在阅读的评论。

### 私信会话的实时游标不能替代补拉游标

重连时，实时事件可能先于补拉返回。若用最新实时事件推进补拉起点，就会跳过断线期间的消息。只用按时间和 ID 顺序读取的结果推进补拉游标，界面按 ID 去重和排序。旧消息翻页另外保存最早边界，实时到达不会移动历史翻页的位置。

### 私信列表首次实时订阅失败后要清理连接

PocketBase SDK 会在服务端确认前登记本地监听器。提交失败后，重复订阅同一话题可能只增加监听器，不再向服务端提交。私信列表和消息徽标各自管理实时连接，失败时清理该连接，成功重试、网络恢复或回到页面时再建立订阅。


### 2.2 浏览器 profile 缓存会掩盖服务端损坏
- **症状**：旧 profile 里验证通过，换干净 profile 后全挂
- **根因**：旧 profile 磁盘缓存里有好的 chunk，绕过了 404
- **对策**：验证一律用一次性干净 `--user-data-dir`（放 %TEMP%，用完删）；症状诡异先抓 Network

### 小乐站内引用打开系统浏览器

- Android WebView 会把新窗口交给系统浏览器，站内路径也可能跳出应用。引用入口复用站内路由并关闭预取，外部原文单独处理。
- 验收时检查原窗口的地址、弹窗数量，以及返回后能否继续原对话。

### 2.3 `position: fixed` 元素 `offsetParent` 恒为 null
- **症状**：可见性过滤 `offsetParent !== null` 把 `.lm-fab`（fixed 定位）误判为不可见
- **对策**：判可见用 `el.checkVisibility({ checkVisibilityCSS: true })` 或 `getBoundingClientRect()` 非零；fixed 容器**内部**的普通元素不受影响（offsetParent = 容器），仍可过滤

### 2.4 Radix Tabs forceMount：未水合时隐藏面板也可见
- **症状**：卡片数虚高（11 实体 + 2 虚拟 = 13），误以为 localStorage 有残留数据
- **根因**：常驻挂载的非激活面板，只有**水合后**才被 display:none 隐藏；SSR 骨架里全部可见
- **对策**：计数类断言前先确认 2.1 的水合体检通过

### 2.5 交互事件的正确姿势
- 点击：`Input.dispatchMouseEvent`（mouseMoved → mousePressed → mouseReleased，坐标 = 元素 rect 中心，先 `scrollIntoView({behavior:"instant"})` 再**重新取 rect**）；合成 `.click()` 对 Radix DismissableLayer 类组件可能有焦点副作用，仅作对照手段
- 输入（React 受控组件）：native setter + 冒泡 input 事件：`Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el, v)` → `el.dispatchEvent(new Event('input',{bubbles:true}))`
- 关抽屉：`Input.dispatchKeyEvent` 发 Escape（keyDown + keyUp，windowsVirtualKeyCode 27）
- 脚本末尾必带 `process.exit()`，否则 WebSocket 挂着进程不退出（会被误判为卡死）

### 2.6 临时验证脚本放 %TEMP%，用完即删；正式闸门脚本进 `scripts/`（先例：verify-3d.mjs / shot-routes.mjs）

### 2.7 Next 15 dev 模式 `nextjs-portal` 常驻，存在≠有错
- **症状**：体检断言 `document.querySelector("nextjs-portal")` 非空即判"有 error overlay" → 永远 FAIL，白白中止全流程
- **根因**：该 portal 是 dev 徽标（build indicator）容器，dev 模式下**始终**挂载；真实错误看 shadowRoot 内部
- **对策**：错误判据 = `portal.shadowRoot` 内有 `[data-nextjs-dialog]`，或徽标 `[data-next-badge]` 的 `data-error='true'`；portal 不存在或 `data-error='false'` 都是健康

### 2.8 `button[type=submit]` 不唯一——Button 组件未写 type，顶栏返回键也是 submit（批次7 登录自动化踩）
- **症状**：登录脚本 `querySelector('button[type=submit]')` 点下去 → 页面静默跳回首页，表单从未提交、零报错（一度误诊为凭据/水合问题，REST 直登 200 才排除）
- **根因**：仓内 `Button` 组件不设 `type` 属性 → 浏览器默认 `submit`；TopBar 返回按钮在文档序上**先于**登录表单的提交按钮，querySelector 命中它（点击=router.back）
- **对策**：自动化定位提交钮**按 textContent**（如「登录」）而非 type 属性；写新表单组件显式 `type="button"`/`type="submit"` 可根除此类串台
- **批次10 变体（同坑二踩）**：桌面端 TopNav 搜索框自带显式 `type="submit"` 按钮且 DOM 序在一切页面表单之前 → `querySelector('button[type=submit]')` 误点搜索跳 `/?q=`，保存 PATCH 从未发生（症状酷似"保存后莫名回首页"）；关键表单提交钮加显式 id（如 `/me/edit` 的 `#pf-save`）供自动化精确定位
- 连带教训：**响应式断点先查设计再写断言**——桌面 ≥960px 底部导航全站 `display:none` 是既有设计，"首页应可见底部导航"的对照组必须用移动宽度；`/admin`（fullscreen 前缀）在移动宽度是**整个不渲染**（exists=false），桌面宽度是渲染但隐藏

### 2.9 CDP 端口被旧 headless 实例占用：新实例静默绑到 IPv6，curl 127.0.0.1 连上的是旧实例
- **症状**：`rm -rf profile && msedge --remote-debugging-port=9222` 启动"成功"（exit 0），`curl 127.0.0.1:9222/json/list` 却返回**旧会话的页面**（陈旧 URL）；netstat 显示 127.0.0.1:9222 与 [::1]:9222 分属**两个 PID**
- **根因**：上一轮验证的 headless 实例没杀干净仍占 IPv4:9222；新实例绑定失败不报错，落到 IPv6 继续跑——curl 走 IPv4 命中的是旧实例
- **对策**：启动后必核 `/json/list` 内容身份（干净新实例 = about:blank）；发现双栈两 PID → 逐个 CommandLine 验身份（都是 temp profile 的 msedge 才杀）→ 整树杀 → netstat 复查两栈清空 → 重启单实例

### 2.10 CDP 文件注入：`DOM.setFileInputFiles` 不触发 React onChange（批次10 头像上传自动化踩）
- **症状**：setFileInputFiles 返回成功、页面零报错，但预览不出现、上传从未发生（保存链静默跳过 uploadUserAvatar）
- **根因**：对隐藏/受控 file input，CDP 直设 files 不派发 React 合成事件所需的冒泡 change
- **对策**：`DataTransfer` + `new File([bytes], name, {type})` 赋 `input.files` → `dispatchEvent(new Event('change',{bubbles:true}))`；**字节必须真实**（PB 上传按内容嗅探 mime，全零字节判 octet-stream 被 FileField 白名单拒收——脚本内联真图 base64）；前端拦截场景（svg/超限）假字节即可（到不了上传）

### 2.11 详情页 URL 参数是 legacyId 不是 PB 行 id（批次10 CDP 脚本踩）
- **症状**：`/posts/<15位行id>` 404，误判 overlay/getPostById 改坏了
- **根因**：全站路由 id 语义 = legacyId（读取教义的映射键），`rowByLegacyId` 查不到行 id
- **对策**：验证脚本开详情页一律用行内 `legacyId` 字段值；REST 造数时自定 legacyId（如 `post_b10_probe_0001`）让 URL 可预测

### 2.12 Radix Tabs Trigger 在 onMouseDown 激活——裸 `.click()` 不切面板（批次11 /admin CDP 踩）
- **症状**：点「内容巡查」trigger 后 `li.lm-card` 恒 0，误判 PB 宕机/列表加载失败（实际 active 仍停「概览」，DB/服务全绿）
- **根因**：Radix Tabs Trigger 的 onValueChange 挂在 **onMouseDown**（button===0）；合成 `.click()` 只派发 click 不产生 mousedown。首页 HomeTabs 无 panels 模式是手写 button onClick（`.click()` 有效）——同仓两套 Tabs 行为不一致，经验易混用
- **对策**：Radix 系点击走 §2.5 `Input.dispatchMouseEvent` 完整序列，或 JS 兜底 `dispatchEvent(new MouseEvent('mousedown',{bubbles:true,button:0}))` + mouseup + click；面板切换断言先验 active 态（`[data-state=active]`/`aria-selected`）再查内容，「内容 0 行」先怀疑面板根本没切

### 2.13 CDP 换身份用「会话播种」替代登录表单（批次11 真分页验证）
- **症状**：填 b11admin 凭据提交后轮询 /me 永不出现，最终停 path="/"——无错误文案、无 console error，轨迹不可解释，再赌一轮时序成本高
- **根因**：dev 按需编译页的水合/导航/RHF 提交时序链长，点击可能落在 React 未挂载窗口（§八.32② 同族）；且本地 demo 自动登录与会话持久化叠加，UI 登录路径变量太多
- **对策**：登录表单本身非验证对象时，REST `auth-with-password` 取 token → `localStorage.setItem('lemo.pb.auth', JSON.stringify({token, record}))` + `lemo.auth.choice='user'` → 重载即确定性生效（AsyncAuthStore initial 就是此格式，record.email 回读断言）；脚本开头**会话归一**（清 store + choice='demo' + 重载）保多轮幂等——上轮播种的管理员会话会毒化本轮「demo 回落路径」断言

### 2.14 CDP 异步竞态两新变体：兜底重发双份入库 + 翻 config 首次导航撞热编译（批次12 踩）
- **症状①**：T6 断言「重登后未读=2」实得 3——DB 里 T6b 消息**双份**（同文本两行同秒入库）
- **根因①**：`sendMessageUI()` 后**同步**读 `body.innerText.includes(T6b)` 判定 UI 发送成败——发送是异步链（网络 POST + realtime append 回渲染），同步读必假阴性 → REST 兜底再发一次 = 双份入库（T3.0「点击后同步读菜单」同族的第三变体：**一切「操作→断言/判定」都必须过 pollUntil**，兜底降级判定也不例外）
- **对策①**：兜底前 `pollUntil(气泡出现, 8s)`，缺席才走 REST；产品侧无恙（红点=3 恰证明基线重拉精确），坏的是脚本
- **症状②**：翻 `featureFlags` 回 true 后立即导航首页，断言徽标岛恢复 FAIL；稍后 me 页同断言 PASS
- **根因②**：next dev 改 config.ts 触发全量失效重编译，**首次导航撞编译窗口**拿到旧产物/未完成水合（首页是重路由 RSC 取数多）
- **对策②**：翻 flag 后先 curl 目标路由预热一次（或首导航 settle 加倍），FAIL 先在稳定态复核再定性；本例复核 PASS=编译时序假阴性
- **变体③（批次14 首页搜索实证）**：清空关键词后 1.3s 读到「0 卡片」是 `data===null` 的**骨架屏中间态**（防抖 300ms + 重拉第 1 页），不是"清空没生效"——同一路径改点组件内建 X 清空、等 1.6s 即恢复 9 张。判据要落在**渲染的是哪个状态块**（`.lm-skel` / ErrorBox / EmptyState）上，光数卡片条数会把中间态误定性成 bug

### 2.15 CDP 批次13 三新变体：files.length 假 0 / mask 内找不到按钮 / canvas 测试图双阈值
- **① DataTransfer 注入后读 `input.files.length`=0 假象**：组件 onChange 里 `e.target.value=""` 复位（允许重复选同一文件的正确写法）同步先执行——注入成功与否**以渲染 cell 数/DB 回读为准**，别信 files.length（批次13 C1 假 FAIL）
- **② Radix Sheet/Dialog 的 Content 与 mask 是 Portal 平铺的兄弟节点**：`.lm-sheet-mask` 内 querySelector 按钮恒空（批次13 A4 debug 两轮空 dump）——找弹层内容用 `[role=dialog]`（=Content 本体），mask 只管遮罩
- **③ canvas 造测试图有双阈值陷阱**：纯色图 <200KB 命中上传压缩直通阈值（.png 原样落库=「压缩没生效」假象）；噪声图 >5MB 被 uploadConfig 白名单前端拦截（=「上传失败」假象，产品行为其实正确）。压缩实证用中间档：噪声 900×700 PNG≈2.1MB → webp 465KB（78% 压缩率实测）
- **通用**：登录成功断言别写死 `pathname==="/"`——login 成功回调落点是 **/me**（批次13 B4 假 FAIL）

### 2.16 CDP 批次13 主对话复验两新变体：全局 submit 误点 TopNav 搜索 + poll 吞异常假阴性
- **① `button[type="submit"]` 全局第一个 = TopNav 搜索表单**（§2.8 老坑新变体）：登录表单与顶栏搜索表单的 submit 同页并存，裸 querySelector+click 提交的是空搜索 → `pushState "/?q="` 把页面带回首页，症状酷似「登录表单莫名消失」。**定位技术=导航监控**：包裹 history 的 pushState/replaceState/back/go/forward 五方法 + popstate 监听并记录调用栈，一次采样即见导航来源（url+stack 直指组件）。对策：表单提交一律 `input.closest('form').querySelector('button[type="submit"]')` 限定作用域
- **② poll 静默吞 ev 异常 → 整段假阴性**：CDP 执行上下文销毁期（整页导航/reload 中）Runtime.evaluate 持续抛错，poll 的 try/catch 全吞恒 false——T8.1 离线展柜假 FAIL（独立 dbg 脚本同场景杀 serve 后 1 秒渲染完整）。对策：poll 全 false 必须换独立脚本复核再定性（§2.14② 同款纪律）
- **③ 踢出瞬间错误白名单**：logout 清 authStore 时 in-flight 的 SDK realtime pending 订阅请求 403「The current and the previous request authorization don't match」→ unhandled rejection（SDK 内部 promise 无消费方，功能零影响，踢出本身照常）——CDP 页面错误断言需过滤该文案与 chrome-extension:// 噪音，否则假 FAIL

### 2.17 移动端「图标互相遮挡」先分清两种根因：真叠压 vs 横滚裁切（批次14 展柜 chip 行）
- **症状**：展柜筛选行「预定中」只剩一条白边，看着像被右侧「录入时间 ↓」压住（用户报「图标互相遮挡」）
- **根因**：`.lm-row--between` 不换行 + ChipRow 内联 `flex:1;min-width:0` → 380px 视口下 chip 行被压到 147px（内容 354px），后三档被 `overflow-x:auto` 裁到 2px，再叠加右缘 mask 渐隐 = 视觉重叠**假象**；真正坏的是热区——`elementFromPoint` 实测三档中心全部命中相邻排序 chip
- **判定口径**：遮挡类反馈一律三点探针（中心 / 左上+4 / 右下−4）比 `elementFromPoint` 与自身包含关系，再读 `scrollWidth vs clientWidth` 区分「裁切」与「叠压」；截图只能看出"像坏了"，定不了性
- **对策**：`.lm-chip-toolbar { flex-wrap: wrap }` + `> .lm-chip-row { flex: 1 1 auto; min-width: 0 }`——`flex-basis: auto` 让**内容宽**参与换行判定，故不需要断点（实测容器 ≥640px 自动回到同一行，桌面零变化）

### 2.18 无头截图的三条退路（in-app Browser 面不可见时）
- `take_screenshot` 报 `NATIVE_BROWSER_VIEWPORT_UNAVAILABLE`（`visibilityState=hidden`）= 面板在后台，但 **`evaluate_script` / `take_snapshot` 照常可用** → 几何断言先做，视觉另找路子
- 退路①：Edge CLI 直接出图 `--headless=new --window-size=390,844 --virtual-time-budget=20000 --screenshot=<png> <url>`（不占 9222，与常驻 CDP 实例互不干扰）；但产物 png 用 Read 工具读会被权限拦，只能靠几何数据自证
- 退路②：node-repl 沙箱**没有全局 `WebSocket`、也没有 `process`**，`import('node:ws')` 不存在 → 别指望在 REPL 里手搓 CDP，走 `scripts/shot-routes.mjs` 那类项目脚本

### 2.19 「切换后界面缩放」= 经典滚动条进出改变视口宽，不是 transform（批次14 展柜筛选）
- **症状**：`预定中`(5 卡) 切 `堆积中`(9 卡) 整页像被缩了一下；无任何动画/transform
- **根因**：内容高度跨过视口高度 → 经典滚动条出现/消失 → `documentElement.clientWidth` 365↔380（差 15px）→ `repeat(2,1fr)` 网格首卡 160.33↔168、chip 行 333↔348 全列重排
- **取证口径**：状态切换类反馈先跑一遍"逐态快照"（`clientWidth` / `scrollHeight` vs `clientHeight` / 关键元素 rect），宽度集合大小 >1 即坐实重排；移动端覆盖式滚动条不会有这问题，所以**只在桌面窄窗复现的"缩放"第一嫌疑人就是它**
- **对策**：`html { scrollbar-gutter: stable }`（globals.css）。注意修好后 `clientWidth` **仍会报 365/380**（预留槽不计进 clientWidth），断言要落在"内容元素 rect 恒定"上，别拿 clientWidth 当判据

### 2.20 布局/视图类开关必须实测"每个选项真的改变渲染"（批次14 展柜三布局去一档）
- **症状**：展柜「标准网格 / 精选画廊」在手机上**完全同形**——`--gallery` 只写了 `repeat(2,1fr)`，与基础值一字不差；列数差异要到 ≥768 才显形。等于给移动端摆了个按了没反应的开关
- **取证口径**：逐档切换取样「差异集合」——`gridTemplateColumns` / 卡 rect / 封面高 / 字号 / line-clamp / 子元素存在性，任一集合 size>1 才算真区别；只看类名字符串会变会骗人（类挂上了 ≠ 样式不同）
- **附带坑**：卡片高度随首条数据的内容（标题一行还是两行、有无进度条）浮动，跨轮次对比**同一档位**也可能得不同数——比档位差异要先固定筛选态，别把它当成回归
- **收口**：删选项时 CSS 基础值未必能一起删——`.lm-grid-cabinet` 还被骨架屏与收藏集区块直用，折叠进 `--gallery` 会连带改它们

### 2.21 「刚进入先挤一帧、一会自己好了」= 骨架与正文不同形，不是竞态（批次14 展柜进场）
- **症状**：竖屏进 /cabinet 先看到一屏密排灰横条（拥挤、像排版坏了），数据到位后突然变成头卡 + 筛选行 + 双列网格
- **排查顺序**（三条各自一票否决）：① `curl` 首帧 HTML 数 `rel="stylesheet"` 与 `lm-skel` 结构 → 判断是不是样式迟到（本例两个 link 齐全，排除）；② 看 loading 态返回的是哪个骨架组件（本例 `SkeletonRows`＝列表行骨架，用在网格页上就是整块换版）；③ 才怀疑水合/竞态
- **对策**：骨架必须**照抄正文外形**——复用正文的容器类（`.lm-card--pad` / `.lm-chip-row` / `.lm-grid-cabinet`）而不是挑一个现成的通用骨架；行高按正文盒算对齐（头卡 12+56+12+36+12=128）
- 客户端取数的页面（服务端读不到会话，批次2 既定）**必然有骨架期**，能消的是跳变不是等待；要连等待一起消得把身份送进 RSC，属另一件事

### 2.22 居中/对齐断言的参考系必须是**内容盒**，不是 `window.innerWidth`（批次：首页渠道条降字号）
- **症状**：改完渠道条测出「标签居中偏差 −8px」，看着像缩小字号把居中打歪了
- **真相**：参考系取错了。`window.innerWidth` 包含 ① `scrollbar-gutter: stable` 预留的滚动条槽（本项目 §2.19 专门加过，约 15px）② 容器自身的 `padding-inline`（渠道条行左右各让出 44px 给搜索按钮）。按「元素左缘 + padding-inline → 右缘 − padding-inline」算内容盒中心再比，偏差 = **0**，本来就没歪
- **对策**：对齐类断言一律先算 `rect.x + paddingLeft` / `rect.right − paddingRight` 当参考系；`getBoundingClientRect()` 给的是 border-box，`padding`/`margin` 要用 `getComputedStyle` 取出来减掉。判"居中坏了"之前先怀疑参考系，别先怀疑改动
- **同类自坑**：断言字段名与它实际装的值写反了（`收起后_搜索框移除: false` 里存的是 `hasSearch`）——读起来像"没移除"，其实是"已移除"。**字段名要直白到不可能读反**（写成 `收起后_搜索框仍在DOM: false`），否则自己造的假阴性比代码缺陷更难查，尤其是这种一次跑十几个键值的综合断言

### 2.23 「切换卡」的剖析顺序：先证伪带宽，再数请求条数（2026-10-23 性能批）
用户报"卡"并自带归因（"压缩一下数据流"）时，**先量再改**，量的结果经常推翻提问前提：
1. **是不是带宽**：一次切换的 `performance.getEntriesByType('resource')` 增量求 `transferSize` 总和。本批实测 **0.8 KB** → 带宽假设当场出局，压缩/`fields` 白名单不可能治它
2. **是不是主线程**：`PerformanceObserver({entryTypes:['longtask']})`。本批 **0 个长任务** → 不是渲染/脚本阻塞
3. **是不是往返次数**：把增量请求按集合名归类计数。本批抓出**每次路由切换齐发 6 条 count 查询**，各 72–104ms → 真因
4. **是不是服务端**：`curl -w '%{time_starttransfer}'` 逐路由打 3 次，与静态 chunk 的 TTFB 当基线比。**某条路由明显高于同类且方差极大**（本批 `/posts/<不存在>` 349/810/493ms vs 其他 47–78ms）＝ 那条路径上有 sleep 或串行等待，去 grep `delay(`/`mockReturn`
- **陷阱**：`PerformanceObserver` 必须在动作**之前**装好；MCP `evaluate_script` 单次调用有 **15s 上限**，一次脚本里串四个路由各等 3s 必超时 → 拆成一次一个
- **点击方式**：`a[href]` 的 `.click()` 能正常触发 Next 客户端路由（本批靠它做切换计时）；但 **Radix Tabs 的 trigger 挂 onMouseDown，`.click()` 无效**（§2.12），要用真点击工具

### 2.24 「等落定」的轮询会抢跑：旧条目还在 DOM、骨架屏还没挂上（2026-10-23 分类筛选批，同一批踩两次）
- **症状**：点 chip 切换分类后立刻读面板，读到的是**上一档的结果**（论坛面板显示机甲的 2 条，实际机娘该是 3 条）；同一脚本里点完 chip 同步读 `classList`，读到的是**未激活**的旧状态。两次都长得像"功能没生效"，差点误报两条缺陷。
- **根因**：轮询退出条件写的是"有内容 && 没骨架屏"，而 React 状态更新是异步批处理——**从派发点击到 `setData(null)` 提交之间有一帧，旧条目仍在、骨架屏尚未挂载**，首轮迭代立刻命中退出条件返回旧数据。`classList` 同理：合成事件派发后同步读，React 还没提交这次渲染。
- **对策：断言"变化"而不是"存在"**。① 点击前先记一份基线集合，退出条件写成"集合 ≠ 基线"；② 或等网络响应（`performance.getEntriesByType('resource')` 计数增量）再读；③ 或固定 sleep 后**二次读**确认稳定。只判"有内容"的轮询在**切换类**断言上必假阴性——这是 §2.14 的第四变体（前三个：兜底重发双份入库 / 翻 config 撞热编译 / 重拉中间态计数为 0）。
- **合成事件序列可替代真点击工具**（省 snapshot 往返）：`['pointerdown','mousedown','pointerup','mouseup','click'].forEach(t => el.dispatchEvent(new MouseEvent(t,{bubbles:true,cancelable:true,view:window,button:0})))` 能正常驱动 **Radix Tabs**（`aria-selected` 翻真、面板切换）与 ChipRow；`button.click()` 对普通按钮够用。§2.12 说的"裸 `.click()` 无效"指的是只发 click 不发 mousedown。
- MCP `evaluate_script` 单次 **15s 上限**（§2.23 已记）：一次脚本里"点 chip + 等 2.5s + 逐条 fetch 回读标签 + 轮询 40×300ms"必撞线（本批真撞了一次）→ 拆成两次调用。
- **切面板会让"条件渲染的开关控件"卸载再挂回，但它的开合状态留在父组件里** → 脚本以为要点开、实际点的是"收起"，随后找不到子元素就抛 `undefined.dispatchEvent`（本批真抛一次）。**切换面板后的第一次点击前先读 `aria-expanded` 决定要不要点**，别假设控件回到初始态。

### 2.25 `overflow:hidden` 的容器撑不出热区——把裁切职责交给内层（2026-10-23 头像进主页批）
- **症状**：给 32/40px 的头像按项目裁定（视觉不动 + `::before` 撑到 44）加热区，**加了没用**：`getComputedStyle(el,'::before')` 看着正常，`elementFromPoint` 在盒子外却命中的是父容器。
- **根因**：容器为了做圆形头像带 `border-radius:50% + overflow:hidden`，而 **`overflow:hidden` 会把伸出盒外的伪元素一起裁掉**（§2.17 那条"热区必须留在容器盒内"的同一机制，只是这次裁它的是自己的 `overflow`，不是滚动容器）。
- **对策：换人负责裁切**。`.lm-cover` 本来就自带 `overflow:hidden`（弱网不破图的兜底结构），给它补一条 `border-radius:50%` 就能自己成圆 → 外层容器**不再需要** `overflow:hidden`，于是 `::before` 能自由外扩。外层保留 `border-radius:50%` 只为它自己的 `background`（无头像时的空圈占位）。
- **热区尺寸别写死**：多个落点尺寸不同（32/40/56），用 `inset: min(0px, calc((var(--avatar-size) - var(--lemo-touch-min)) / 2))`——**只在不足 44 时外扩**，已达标的算出 0，否则会去抢旁边按钮的点击（56px 头像旁边就是「私信」）。尺寸走组件内联的 CSS 变量（运行时值，守则允许），静态规则留在 CSS。
- **热区只给可点的那一支**：写成 `a.lm-avatar::before` 而不是 `.lm-avatar::before`。降级占位是纯装饰（身份由旁边名字承载），让它也外扩只会白吃邻接元素边缘的指针事件。
- **验收口径**：`elementFromPoint` 三点起——① 盒子中心 ② 盒子外但在热区内（应命中链接本身）③ **邻接可点元素的中心与左缘+1px（必须仍归它自己）**。第 ③ 点是这类改动最容易闯的祸（§2.17 那次就是热区被相邻 chip 抢走），只测①②会漏。同时量 `getComputedStyle(el,'::before').inset` 与伪元素宽高，确认外扩量符合预期（32→−6px、40→−2px、56→0）。

### 2.26 本机有代理时，浏览器/Python 的耗时与状态码都不能当生产真相（2026-10-24 发版复核实锤）
- **症状**：发版后在内置浏览器里看 `performance` 的 `duration`，一条 PB 查询 **5062ms**、另一条 2571ms；换 Python urllib 直打同一接口也是 0.6–6s 且方差极大；同时 `/?_rsc=…` 冒出一次 **502**。看着像"新加的 filter 把查询拖垮了 + 服务端在抖"。
- **真相**：本机跑着代理 `127.0.0.1:7897`。**Python 的 `urllib.request.getproxies()` 会读它、Chromium 走系统代理也读它，而 Git Bash 里的 curl 故意不认大写 `HTTP_PROXY`**（curl 早年因 CGI 漏洞刻意忽略大写变量）。同一台机器上 curl 直连 `/api/health` = **37–47ms**，服务器 `uptime` load **0.04**、三容器 CPU **0%**、可用内存 654MB —— 生产一点不慢。那个 502 也极可能是**代理自己发的**（curl 直连同 URL 九次全 200）。
- **对策（三条，按顺序）**：
  1. **测延迟一律用 curl 直连**（`-w '%{time_connect} %{time_starttransfer} %{time_total}'`），并且**同工具同口径**做新旧对照；浏览器里的 `duration` 只能当"有没有异常量级"的粗筛，不能当结论。
  2. **判"服务器慢还是链路慢"先打 `/api/health`**（50 字节、零查询）：它也慢 = 链路/客户端问题，与你的代码无关。这一步 30 秒，能省掉一整轮错误归因。
  3. **看到 4xx/5xx 先确认是谁发的**：本机有代理时，浏览器 Network 里的状态码可能来自代理而非源站。复核手段 = curl 直连同 URL 多次 + 服务器侧 `docker ps`/`uptime`/`docker stats` 只读快照（load 与 CPU 都空 → 不可能是源站过载）。
- **检查有没有代理**：`env | grep -i proxy` + `python -c "import urllib.request as u; print(u.getproxies())"`（后者会把**系统级**代理一起报出来，比只看环境变量准）。
- **别把这条读成"以前的性能结论作废"**：性能第一批（`2e1ac70`）的 TTFB 新旧对照全程用 curl、同工具同口径，结论有效；浏览器只用来数**请求条数**（条数不受代理延迟影响）。受影响的是"拿浏览器 duration 判快慢"这一类做法。

### 2.27 拿不到宽视口时，用**同源 iframe 撑到 1280px** 验 ≥960 分支（2026-10-24 详情页贴吧化）
- **处境**：内置浏览器视口只有 ~390–430 且会漂，popup 被拦，`Emulation.setDeviceMetricsOverride` 那类自建 CDP 脚本又被权限层挡 → **桌面段（≥960）长期只能靠推理**，而这正是本项目最容易串台的一端。
- **可用做法**：在当前页面注入 `<iframe src="/同一URL" style="width:1280px;height:900px">`。**媒体查询按 iframe 自身视口求值**，所以桌面分支是**真激活**而不是模拟；断言全部在 `frame.contentDocument` / `contentWindow.getComputedStyle` 里读，元素矩形也是 1280 坐标系；要在其内取点/派事件就用 `frame.contentWindow` 上的构造器。
- **三个必须记住的口径差**：① iframe 里 `innerWidth=1280` 而 `documentElement.clientWidth=1265`（差一条滚动条）→ **居中判据必须用内容盒中线**（§2.22 同一条），拿 `innerWidth/2` 会假阴性；② 探针节点插完必须 `remove()`，否则污染后续断言；③ 它验的是**结构不是观感**，最终视觉仍需一次真宽屏目视——本条只替代"桌面分支有没有生效、列宽/对齐对不对"这一层。

### 2.28 `.A + .A` 选楼层分隔线会整条静默消失：中间插了工具条就不算"相邻兄弟"（2026-10-24 详情页贴吧化）
- **症状**：楼层容器改通栏 + 分隔线，写成 `.lm-thread__floor + .lm-thread__floor { border-top }`；实测**回复区第一个楼的 `borderTopWidth=0`**（那条线根本没有），它后面的楼却正常。不报错、不塌布局，只在真机上看着"工具条和 2 楼黏在一起"。
- **根因**：DOM 实际是 `[1楼, .lm-thread__bar 工具条, 2楼, 3楼…]`——主楼与回复楼之间**隔了一个非楼层节点**，相邻兄弟选择器对"前一个兄弟不是同类"直接失配。只要容器允许中间插条（工具条/广告位/分页器），这条规则就是地雷。
- **对策（默认就该这么写）**：**全给 `border-top`，再用 `:first-child` 摘掉第一条**（`.x { border-top: 1px solid var(--lemo-border) } .x:first-child { border-top: none }`）。它不依赖"前面是什么节点"，以后往中间插东西也不会破。**通用判据：列表容器允许插入非条目节点时，不要用 `+`/`~` 表达"条目之间"。**
- **取证方式**：这类"少一条线"用 computed style 逐条断言（把 `borderTopWidth` 收成数组比长度）比看截图可靠——`0.667px`（1px 在 DPR 1.5 下）与 `0px` 是硬差异，而浅灰 `#eee` 的线肉眼在缩略图里很容易看漏。

### 2.29 要 A/B 产物体积就开 HEAD 的 worktree，但 Junction 必须先摘再删（2026-10-24 图标批资源账）
- **需求**：想给"这批改动到底多重"拿真数字（First Load JS / HTML / DOM 节点），而 `git diff` 与估算都答不了 → 需要 **HEAD 版本与当前版本各构建一次**。
- **可用做法**：`git worktree add ../<name> HEAD --detach` → 用 **PowerShell `New-Item -ItemType Junction`**（不是符号链接，普通用户无需管理员/开发者模式）把主仓 `node_modules` 挂进 worktree → 各跑一次 `npx next build`（各自的 `.next`，天然不互污）→ 比 `First Load JS` 行与产物字符串。
- **两个必须守的顺序**：① **删除时先 `cmd /c rmdir <worktree>
ode_modules` 把 junction 摘掉，再 `git worktree remove --force`**——反过来的话工具可能顺着链接递归删进**主仓真实的 node_modules**（摘完立刻复查主仓条目数确认没被啃）；② 收尾把主仓 `.next` 整目录删掉再重开 dev，别留"生产构建产物 + dev 混写"的 `.next`（§1.1 那个 chunk 404 假死坑的另一个入口）。
- **权限层边界（实测）**：双实例 `next start`（各起一个端口做同条件 HTTP 对照）**会被分类器拦**，理由是偏离标准闸门且 env 易配错——**别再试**。要 HTTP 级对照就用已上线的旧版本当"改前基线"，或只比磁盘上的预渲染产物（注意无数据的静态壳量不出东西：本例 `cabinet.html` 两版都是 321 标签/0 封面，白测）。
- **口径提醒**：Next 报的 Size/First Load 是 **gzip 后**；HTML 的 raw 增长要用真实产物字符串 × 数量再单独 gzip，才能得到"传输实际多付多少"（本批首页 raw +31 kB → gzip 仅 +410 B，重复标记压缩比 ~76:1，**只看 raw 会严重高估**）。

### 2.30 省略号文本（nowrap）会把 CSS Grid 的 `1fr` 列挤歪：网格项要 `min-width: 0`（2026-10-24 卡片等宽批）
- **症状**：`.lm-grid-2col`（`repeat(2, 1fr)`）两列宽度 210/171 不等；卡内标题用 `lm-ellipsis-1`（nowrap）
- **根因**：grid 项默认 `min-width: auto` → min-content = nowrap 文本的全宽，长文本列把 `1fr` 的"均分"挤成"按最小内容分配"——与 flex 同源的老坑，grid 里更隐蔽（列宽看着"应该"均分）
- **对策**：`.[grid] > * { min-width: 0 }` 一条规则根治；判据：**grid/flex 子项内含 nowrap/省略号文本时，必须显式 min-width:0**，否则 ellipsis 与等宽列两个目标都会随机坏一个

### 2.31 给网格项外包一层定位容器后，内层卡片不再随行高拉伸（2026-10-24 收藏星标批踩）
- **症状**：为做"按钮不嵌套在 `<a>` 里"把卡片包进 `<div style="position:relative">`，同行卡片高度 400 里只有 299——网格拉伸的是**外层 div**，内层卡片仍是内容高
- **根因**：grid/flex 的 stretch 只作用于直接子项；包一层后直接子项变成无样式的 wrapper，内层失去拉伸链
- **对策**：wrapper 加 `display:flex; flex-direction:column` + 内层 `flex:1`（顺带 `min-width:0`，见 2.30）。**通用判据：凡给网格项包 wrapper（角标/浮层定位需要），必须显式恢复内外拉伸链**，否则"同行等高"静默失效

### 2.32 dev 长 HMR 链后 CSS Module 规则可能陈旧丢失：布局诡异先硬刷新再定性（2026-10-24 实证）
- **症状**：同一标签页经历 10+ 轮热更新后，`.timeline { flex:1 }` 计算值变 `flex-grow:0`、宽度 129px（= range 默认固有宽）；class 名正常挂在元素上，规则却像不存在
- **根因**：长链 HMR 的样式注入/替换竞态（陈旧样式表版本残留）；**不是代码问题**——硬刷新后 flexGrow=1、344px 立即恢复
- **对策**：布局"回退"类症状（规则明明在 CSS 里却不生效）先 `tab.reload()` 硬刷新复核，再动代码；给用户报"看着还是旧样式"时 likewise 让刷新。顺带：验证 DOM 几何时把 `getComputedStyle` 关键值（flexGrow/width）打进断言，截图看不出 129 vs 344 的语义差

### 2.33 多枚 chip 共享筛选状态 = 静默改道 + 死路视图（2026-11-03 M0-d 自查实证）
- **症状**：并列的「改件」「品牌」「我的」「我的收藏」共用 `activeLib` + `category` 两个变量；在改件库点「我的」会把库静默切到品牌 → 两库同时空，只剩一条与刚才操作无关的空态文案；用户没有丢任何东西，却找不到回到的路
- **根因**：状态机散在 JSX 里，每枚 chip 各自 set 多个变量；「哪一格决定当前看哪个库」没有唯一真相，chip 的副作用互相踩
- **对策**：① 状态机搬出组件成纯函数 reducer + `modelsVisible/partsVisible` 唯一判定（过滤、空态文案、图标、上传入口全读它），配单测上锁不变量；② 复位口只留一个（`reset`），chip 不做"再点一次回默认"的隐藏 toggle；③ 不适用于当前库的档显式让位（我的/收藏一选就退出改件库），别让用户点了才知道不适用；④ **闸门：按顺序真点一遍 chip 的两两组合**（本轮 CDP 脚本自己就踩在 A 组合上），只看单张截图不算验过

### 2.34 长 CDP 脚本转后台后"零输出 + 0% CPU"是 stdout 缓冲，不是卡死（2026-11-03 E2E 互斥矩阵误判）
- **症状**：`node xxx.mjs | tail -35` 超 2 分钟被自动转后台，输出文件 0 字节、进程 `PercentProcessorTime=0`，看起来像 WebSocket 挂死；我据此杀掉 PID，随后任务通知报 **exit code 0**，落盘输出 2.6 KB / 26 条断言全 PASS——脚本早就跑完了
- **根因**：Node 的 stdout 接管道/文件时是**全缓冲**（非 TTY），`console.log` 攒到进程退出才一次性写；0% CPU 只是 `setTimeout` 睡眠期的正常形态
- **对策**：长验证脚本**不要接 `| tail`**，直接 `> 文件 2>&1` 后台跑再 `cat` 文件；判活看"输出文件是否增长"而不是 CPU；被自动转后台时**先等任务通知**，别凭 0% CPU 就杀（会误杀已完成/即将完成的活）

### 2.35 本地栈永远走不到"未登录"支路：`isLocalBackend()=true` 会演示自动登录（2026-11-07 M1 审查实证）
- **症状**：清了 localStorage、重载，`/me/parts` 仍显示已登录态；以为新写的登录闸门失效，其实是 `ensureSession()` 在首访无身份时自动登录演示账号（pocketbase.ts:158，`isLocalBackend()` 门控）
- **根因**：`isLocalBackend()` 只按 `NEXT_PUBLIC_POCKETBASE_URL` 的**主机名字符串**判（127.0.0.1/localhost/::1），本地栈恒真 ⇒ 匿名支路在本机不可达，而它恰恰是生产上每个新访客的第一眼
- **对策**：要看匿名画面，用非本地主机名重建一次：`NEXT_PUBLIC_POCKETBASE_URL=http://<LAN IP>:8090 npm run build` + PB 改绑 `--http=0.0.0.0:8090`（直连 LAN IP 实测 200，CORS 无碍）；验完**删 .next 重建恢复**（见 2.37）。生产形态的登录/已登录支路仍用默认构建验，别拿合成构建的结论顶替

### 2.36 数"发了几次请求"必须按 method 过滤：PB 带 Authorization 会先发 CORS 预检（2026-11-07 实证）
- **症状**：修掉重复拉取后网络计数仍是 2，一度以为修复无效；实际是 `Network.requestWillBeSent` 把 **OPTIONS 预检**也算一条——带 `Authorization` 头的跨源请求一次逻辑 fetch = 两条事件
- **对策**：计数断言一律 `m.params.request.method === "GET"` 过滤；同族坑：`Object.keys(localStorage)` 在 Edge 里返回 `[]`（键不在 own 属性上），判空用 `localStorage.length`

### 2.37 换过 `NEXT_PUBLIC_*` 重建后，`.next` 里旧哈希 chunk 仍在盘上（2026-11-07 实证）
- **症状**：恢复默认构建后 `grep -rl "<旧值>" .next` 仍命中，误判"构建没恢复"；Next 只写新哈希文件、不清理旧的，webpack cache 里也留着
- **对策**：换过构建期内联值后一律 `rm -rf .next` 再 build（与 §1.5 的 dev×build 互污同族：.next 是不可信共享态）；判据用**服务出来的页面**（或 `isLocalBackend()` 行为）而不是盘上 grep

### 2.38 CDP 截图脚本两条归属判据（2026-11-10 实证）
- **ws 端点要连页面级 target**：`/json/version` 给的是**浏览器级** ws，对它发 `Page.navigate`/`captureScreenshot` 全部石沉大海（症状 = 命令响应 undefined、截图报 Cannot read 'data'，极易误诊成"页面没开"）；正确做法是 `/json/list` 里 `type==="page"` 那条的 `webSocketDebuggerUrl`
- **控制台异常先按 `exceptionDetails.url` 归属再定罪**：headless Edge 也会带扩展，`chrome-extension://…/content-all.js` 抛的 `Uncaught (in promise)` 是环境噪音不是本仓缺陷；不看 url 就会去修一个不存在的 bug（与 §2 假阴性清单同族：归因错和漏报一样坏）

### 2.39 CDP 注入本应用会话的三个键 + 合成栈表单登录 400 artifact（2026-11-11 实证）
- **会话注入要写应用自己的键**：本应用 pb() 客户端用 `AsyncAuthStore` 持久化到 **`lemo.pb.auth`**（pocketbase.ts:32），不是 SDK 默认的 `pocketbase_auth`/legacy `pb_auth`；且 **`lemo.auth.choice` 必须设 `"user"`**——本地栈 `isLocalBackend()=true` 时 ensureSession 会演示自动登录，不压住它就把注入的会话覆盖成 demo（§2.35 同族机关）。序列化形状 = SDK `AsyncAuthStore.save` 的 `{token, record}`（读 SDK dist 源码确认，别试错）。
- **合成栈（临时库+改端口重建）里表单登录可能 400 而同凭据 curl 200**：与 M1-f 的 LAN-IP 重建 artifact 同族；判别法 = 直连 API 登录对照 + 抓 400 响应体；别拿它否定生产登录（生产登录有 M1-e 真登录验通在案）。
- **CDP profile 目录跨 run 复用 = localStorage 交叉污染**：同一 user-data-dir 里前一轮注入的键会活到下一轮，把"这轮注入生效了吗"变成不可判读。一轮一 profile，用完即删；判注入是否生效直接 dump `Object.keys(localStorage)` 而不是看行为。




### 2.40 CJK「选中字发虚」= 合成粗体：PingFang SC 无 700 面（2026-11-16 首页发现 tab 实证）

- **症状**：首页渠道条选中「发现」(font-weight 700) 边缘发虚，邻 tab (500) 清晰；计算样式无 transform/filter/text-shadow，差异仅字重。
- **根因**：字体栈 `-apple-system,…,"PingFang SC","Noto Sans SC","Microsoft YaHei",…` 中 **PingFang SC 若已安装会优先命中**（本机实测安装），而 PingFang 字重只到 Semibold(600)、**没有 700 面** → 浏览器对 700 做 faux bold（合成粗体），小字号 CJK 合成边发虚；500 是真面故清晰。`document.fonts.check()` 对系统字体恒真、**不能**判面是否存在。
- **判安装/判命中用 canvas 拉丁字宽指纹**：CJK 全角宽各字体相同无法指纹，改测拉丁串（如 `RWiIl10Oo`）宽度——等于 sans-serif 宽 = 未安装回落；不同 = 真实安装。实测 PingFang 73.3 ≠ sans 72.4 = 安装且被栈命中；Noto 72.4 = sans = 未安装。
- **修法**：选中态加 `font-synthesis-weight: none`（chips-tabs.css `.lm-tab--active`）→ 700 回落最近真面（PingFang=Semibold / YaHei=Bold），边缘锐利；字重 500→600 + 颜色加深仍满足「选中态不得只靠颜色」红线。对照实验法：inline 强制单一字体 / 强制 synthesis none 各截元素图比糊度，再落 CSS。
- **连带**：凡 CJK 700 标题在装了 PingFang 的机器上都有同款合成发虚风险；本批只修 tab（用户报的面），全站是否统一禁合成另议。

### 2.41 「卡片没圆角」根因常是 Link 处于 inline：overflow:hidden+radius 对 inline 盒不裁切（2026-11-16 改件卡实证）

- **症状**：改件卡封面/卡体方角，型号卡圆角正常；两者都用 `.lm-card{border-radius:12px;overflow:hidden}`，计算样式 radius/overflow 全对，极易误判成「CSS 没生效」去加 position:relative / 改 radius（均无效，实测走过弯路）。
- **根因**：`overflow:hidden` 与 `border-radius` 裁切只对**块容器**生效。型号卡 `<Link className="lm-card">` 是 flex 容器的**直接 flex item**→被 blockify→裁切生效；改件卡在 Link 外**多包了一层 `div{position:relative}`**（为承体验按钮），Link 变成 block div 的 inline 子→`display:inline`→overflow/radius 不裁切→方角。`flex:1` 写在 inline 盒上无效，连带网格等高也失效。
- **判据**：圆角失效先 `getComputedStyle(card).display`——`inline` 即此坑；别只看 radius/overflow。放大角部 clip 截图（CDP `Page.captureScreenshot.clip.scale=3`）比整页截图更能定真方/圆。
- **修法**：让承按钮的中间层改 `display:flex;flexDirection:column;flex:1`，Link 回到 flex item 被 blockify（圆角+等高一次修好）；或给 Link 显式 `display:block`。改组件结构而非改全局 CSS（全局加 position:relative 治不了 inline）。

### 2.42 筛选切换「排版一直变化」双根因：flex 交叉轴 auto margin 取消 stretch + gutter stable 短页丢槽（2026-11-16 论坛 PC 实证）

- **症状**：PC 论坛切板块/排序/精华，居中列宽度与位置逐次跳（实测 forumX 426→430→459、forumW 572→565→508），且内容短于视口时整页像「缩放了一下」。
- **根因①**：`.lm-home-constrain{max-width:820;margin:0 auto}` 挂在 `.lm-col`（flex column）下——**交叉轴 auto margin 会取消 stretch**，宽度取 fit-content 随内容变（10 帖 572 / 3 帖 565 / 空态 508）。修法补 `width:100%`，max-width+auto margin 才恒定居中。
- **根因②**：html 的 `scrollbar-gutter:stable` 计算值生效，但 Edge 157 短页（内容≤视口）仍丢 15px 槽（html 定高 805px、非典型滚动容器）；长页 sb=15 短页 sb=0 → clientWidth 1425↔1440 跳。修法 `html{overflow-y:scroll}` 常驻经典滚动条（移动端覆盖式无副作用）。**判据**：切换前后量 `innerWidth-clientWidth` 与居中列 rect，别只看 gutter 计算值。

### 2.43 横滚 chip 行的边缘渐隐 mask 必须条件挂：不溢出也渐隐会吃掉末个选中色块（2026-11-16 热帖实证）

- **症状**：桌面论坛排序行放得下全部 chip，但选中「热帖」的黑色胶囊右缘被渐隐成灰白，「色块显示不全」；行外的精华按钮不受影响（mask 只作用于 row 盒）。
- **根因**：`.lm-chip-row` 无条件挂右缘 `mask-image` 渐隐（本意是移动端横滚「右边还有」的暗示）；mask 不区分是否真溢出，桌面末个 chip 恒被吃 14px。
- **修法**：ChipRow 量 `scrollWidth-clientWidth` 与 `scrollLeft`（scroll 监听 + ResizeObserver），真溢出才挂 `--fade-right`/`--fade-left` 修饰符（双边态组合 gradient）；不溢出 mask=none。**判据**：computed `maskImage` 与 overflow 差值联看；放大 clip 截图（scale=2）定色块完整性。

### 2.44 ISR 页面的探针断言要等过期+再 reload 一帧（2026-11-24 内容编辑批）

- **症状**：管理员保存型号展示字段后立刻断言 /build 卡面，FAIL；服务端回读与稍后现帧全对。
- **根因**：/build `revalidate=60` 是 stale-while-revalidate——过期后**首请求仍回旧帧**并后台重验，探针拿到的就是旧帧。
- **对策**：保存后等 65s → navigate → 等 4s → reload → 再断言；单条 FAIL 先回读服务端+现帧独立复断定性质（口径错 vs 真缺陷），别直接报产品缺陷。

### 2.45 跨 forceMount 常驻面板按文本点按钮必须 checkVisibility 过滤（2026-11-24 内容编辑批）

- **症状**：改件编辑器里点「保存」，落到的却是隐藏预拼装编辑器的保存（toast/落库都对不上当前面板）。
- **根因**：AdminLoader/ContentPanel 隐藏区块 display:none 但按钮仍在 DOM；textContent 首匹配命中隐藏块，且 el.click() 隐藏态照样触发 React（§2.5 同族）。
- **对策**：文本找按钮一律加 `b.checkVisibility()`；Radix Tabs 切页签另需 mousedown（§2.12 已有，写探针前先读 §2）。

### 2.46 「对基线求差」的编辑状态机提交成功后必须重置基线（2026-11-24 内容编辑批自捉）

- **症状**：改件重排设封面保存后，之后每次纯文字保存都再发一遍 kept 重传（服务端文件名逐次改名、带宽白烧）。
- **根因**：usePhotoEditState 的 originalOrder 只在 init 置位；重排落库后基线仍旧顺序 → keep≠基线 被误判纯重排。
- **对策**：图片提交成功后 `photo.init(photos)` 重置基线；通用判据——任何 diff-against-baseline 状态机，提交成功即更新基线，否则「无变更」判定失真。

### 2.47 生产闸门期望值先对当期迁移，别照文档旧口径（2026-11-25 内容编辑批发版踩）

- **症状**：闸门③「未验证登录 403」实测 200，险些报生产缺陷；同轮 bash 脚本拿 `UID` 当变量名撞 readonly 中断、删除腿没跑留探针号。
- **根因**：1795600000 推广期已摘 authRule 的 verified 子句（有意决策），DEPLOY 闸门文案过期；UID 是 bash 内建 readonly。
- **对策**：闸门断言前先 grep 当期迁移定口径（authRule/规则类尤甚）；shell 变量避开 UID/EUID/PPID 等内建名；探针中断后先查残留再重跑。

### 2.48 headless Edge `--window-size` 偶发失效（500x320 默认帧）→ Emulation 强制视口（2026-11-25 发版截图踩）

- **症状**：同一条启动命令上一轮 1440x900 生效、下一轮全部截图 500x320；Read 截图才发现视口不对。
- **对策**：截图脚本里 `Emulation.setDeviceMetricsOverride {width,height,deviceScaleFactor:1,mobile}` 强制视口（移动语言 mobile:true），拍前 `innerWidth/innerHeight` 回读自证；别信启动 flag 一次生效。

### 2.49 截图右缘粉圈/右下彩 pill = Edge 浏览器层注入的 `chatgpt-sidebar`，不是应用 DOM（2026-12-01 agent 批实证）

- **症状**：headless Edge 截图右缘常驻一枚粉色翻译浮标与 Copilot pill；疑似应用浮层缺陷。
- **判定**：全新 profile 仍注入、`document.scripts` 无外部源、自定义元素名 `chatgpt-sidebar`；inline important 样式与 MutationObserver remove 都压不住（浏览器层重注入）。**属浏览器伪影，验收报告注明即可，别改应用代码去追**。
- **伴生坑**：调试端口会被别的浏览器占（browser-use 自带浏览器曾占 9223，探针连错对象还带着它的扩展）；连接前先 `GET /json/version` 认 Browser 字段再信截图。

### 2.50 CDP 合成拖拽必须带 `buttons` 字段，否则 press/move/release 语义退化成 click（2026-12-01 agent 批实证）

- **症状**：`Input.dispatchMouseEvent` 只给 `button:"left"` 不给 `buttons`，拖拽桌宠后页面跳走（release 被当点击合成），一度误判产品点击/拖拽判别缺陷。
- **对策**：pressed/moved 带 `buttons:1`、released 带 `buttons:0`；同点 press+release 才是点击判别探针。带对字段后拖拽落点持久化、点击进 /agent 双分支均实测通过。

### 2.51 非安全上下文 `crypto.randomUUID` undefined：同步抛错=界面「完全没变化」（2026-12-01 站长局域网体验报障实证）

- **症状**：局域网 `http://<LAN-IP>:3105` 体验时点发送零反馈（无气泡无报错）；127.0.0.1 探针全绿掩盖缺陷。
- **根因**：`randomUUID` 是 SecureContext API；非安全上下文 undefined，send() 在构造消息 id 处同步 throw，早于任何 setState → 静默。探针走 127.0.0.1（安全）永远复现不了。
- **对策**：复用 `src/lib/utils.ts` 既有 `uid()`（randomUUID 不可用降级时间戳+随机）；**凡体验栈给局域网地址，验收探针必须走同一非安全 origin**；伴生硬伤同批修：客户端 fetch 加 65s 总死线防 streaming 永真静默、未登录输入栏改登录 CTA、思考占位文案写明免费档排队预期。

### 2.52 给吸顶条做「推位」时，浏览器滚动锚定会把长高补回滚动量（2026-12-02 首页渠道条批实锤）

- **症状**：推位占位 `.lm-channelbar-dock` 高度 0→61 过渡、渠道条也确实滑出来了，但内容纹丝不动，看着仍是浮层；断言里 `window.scrollY` 自己从 200 变成 261，面板顶没动。
- **根因**：Chrome/Edge 默认 `overflow-anchor:auto`。视口上方元素长高 61px 时它自动把 scrollY +61「保持视野不动」，正好抵消推位（同页「上方矮了」则反向补）。
- **对策**：推位期间在滚动容器上关掉锚定 `html:has(.lm-channelbar-dock){overflow-anchor:none}`（作用域限 <960 首页；卡片封面是固定 aspect-ratio，没有图片撑高的副作用）。**断言口径**：推位类改动不能只看 transform/height，还要看 `scrollY` 有没有被改写、以及「面板顶 = 首屏位置 − 滚动量 + 推位高度」。
- **连带**：做推位的元素和「被推的内容」必须同一条时长/缓动，否则中途错位；过渡中「条高 ≠ 占位高」，算吸顶偏移只能用**占位当前高度**（用条高实测多减 33px）。

### 2.53 `.lm-topbar` 里有两个 `aria-label="搜索"` 的按钮，选择器先命中移动端隐藏的那个（2026-12-02 首页渠道条批踩）

- **症状**：真实鼠标点顶栏搜索图标毫无反应，`querySelector('.lm-topbar button[aria-label="搜索"]')` 明明命中；合成 `.click()` 更玄——直接跳 `/?q=`，像"点了但页面没变"。
- **根因**：DOM 序在前的桌面 TopNav 搜索按钮（`.lm-topnav` 内，移动端 `display:none`）也是 `aria-label="搜索"`，且它带显式 `type=submit`：合成点击走了表单提交跳首页。
- **对策**：定位移动端入口用 `.lm-topbar__right button[aria-label="搜索"]`；点击前先 `elementFromPoint(中心)` 断言命中的是自己（体检比猜快），命中失败就是选择器选错了对象而不是组件坏了。

### 2.54 滚动方向驱动的「顶栏收放」必须给程序化滚动留抑制窗（2026-12-02 首页渠道条方向判定批）

- **症状**：改成「手指往上滑收条、往下滑出条」后，点「论坛」切面板条立刻消失——面板复位那一下往下滚了几像素，被判成用户往上滑。
- **根因**：`scrollToActivePanel` 的 `window.scrollTo` 与用户手指走同一个 `scroll` 事件，方向判定无从区分；位置阈值时代（`y>96`）这类小位移天然无害，换成方向判定就炸。
- **对策**：程序化滚动前后写一个时间戳（`suppressDirUntil = now + 500`），scroll 监听在窗口内只更新 `lastY` 不判方向。同理：到顶（`y<=0`）不判方向（橡皮筋回弹会在最后几像素反复变向），顶部「继续下拉」用 `touchmove` 兜底，否则 y=0 永远没有 scroll 事件可判。

### 2.55 局部 `display:inline-flex` 会把全局 `.lm-only-desktop` 的隐藏反杀（2026-12-03 帖子详情批）

- **症状**：移动端顶栏同时出现「分享箭头 + 链子」两个图标，DOM/JS 都只渲染了一个按钮；`.lm-only-desktop` 明明在 <960 是 `display:none`。
- **根因**：给按钮内 `<span>` 图省事写了 `.lm-posthead__sharewrap .lm-icon-btn span { display:inline-flex }`（0,3,0），压过全局 `.lm-only-desktop { display:none }`（0,1,0），桌面专用图标被强行显示。
- **对策**：断点显隐类直接挂在 SVG 组件上（`className="lm-only-mobile"`），不要再给容器写宽泛的 `span/svg` display 规则；改完移动/桌面各截一张，别只看 DOM 数量。

### 2.56 CDP 点「删除」类按钮会撞 `window.confirm` 把脚本锁死（2026-12-03 评论区长按菜单探针）

- **症状**：验证长按菜单时点第一项「删除评论」，`Runtime.evaluate` 之后全部挂起，脚本超时、任务被挪进后台。
- **根因**：页面 `window.confirm` 是原生模态对话框，阻塞渲染进程的 JS；CDP 不自动处理，后续 evaluate 永远等不到结果。
- **对策**：探针只点无副作用项（本批点「取消」）；确需验删除时先 `Page.enable` 并监听 `Page.javascriptDialogOpening`，再 `Page.handleJavaScriptDialog {accept:false}` 收尾。另一个细节：演示账号是 mock u1，自己的评论首项就是「删除评论」，别假设一定出现「举报」。

---

### 可滚动页面的按压反馈要在抬手前验证

Edge 手机模拟中，在可横滚的筛选标签上派发 touchStart 后等待 160ms，命中按钮但 `:active` 仍为空。仅测试 click 或鼠标会漏掉按住无反馈。用被动 pointer 监听标记触摸按下，在移动、取消、抬手时清除；分别断言按住时的样式，以及从卡片起滑后仍停在列表。

### 移动端返回与按压复测（2026-12-20）

- 390px 设置页开启小乐后开关已选中但小乐不可见。整行开关间仅约 60px，放不下 88px 桌宠；手机设置页改用 52px 并检查可点击且屏内宽度至少 44px。

- 搜索左上角返回偶发无响应，真机上 x=4–15px 命中顶栏留白。热区向外覆盖边距，回归同时测边缘和图标中心，不能只用定位器居中点击。
- 正式包和清单均为 43，独立调试包默认构建号为 1。排查更新提示要分包核对，调试包跳过正式版自动检测。

- 快速滑动后第一次轻点有 pointerup 却没有 click，导致单选菜单不响应。用主触点松开确认轻点，移动超过 8px 或 pointercancel 即丢弃手势。回归必须连续滑动和轻点，不加等待。

- 资料库厂商按钮滑开后仍变红且挡住想买清单。Radix 在 pointerdown 就展开，取消按压样式无法关闭已打开的菜单。共用单选菜单在触屏确认点击时才切换，鼠标与键盘沿用原交互。回归同时检查菜单展开状态与相邻入口。

- 症状：整行按压背景不变，内部图标仍从灰变粉。根因是小屏规则单独改了图标背景。验收按压选择器时同时检查后代、伪元素和站内减少动效。
- 症状：先看模型详情，再换厂商进清单，返回旧厂商。详情单独写了优先级更高的历史快照。列表离开前统一保存最新条件，只有详情链接写卡片锚点。
- 症状：核对入柜时系统返回丢勾选。系统返回消费整个抽屉，页内返回重置筛选。核对单独占一层，保留选款上下文，明确关闭和后退分开处理。

### 默认的「点按变灰」不是按压反馈：tap-highlight 全局灰 + 白名单漏链接/summary/label（2026-12-19 全站按压批）

- **症状**：按钮与卡片已有缩放反馈，但顶栏导航、消息会话、通知行、搜索历史、折叠标题按住时只有一层灰底，松手后灰块还可能残留。
- **根因**：① `body` 把 `-webkit-tap-highlight-color` 设成半透明黑，等于把浏览器默认灰罩当兜底；② 按压选择器只白名单了 6 个 `a.lm-*` 类，普通 `a[href]`、`summary`、会触发选择/上传的 `label` 都没进规则；触摸 hook 虽写了 `data-lm-pressed`，CSS 没有对应规则照样不显示。
- **对策**：按压入口收敛到 `components/buttons.css` 一处，按「原生标签 + 交互 role + summary + `label:has(...)` + `[data-lm-pressable]`」覆盖；`globals.css` 全局关闭 tap highlight；自定义可点 div 必须补 `data-lm-pressable`。
- **验收**：桌面用 CDP `CSS.forcePseudoState(:active)`（先注入 `transition:none`）逐元素读 computed scale/color/background/opacity；移动端用合成 touch `pointerdown` 走 hook 的 `data-lm-pressed`。断言"缩放或前景色变化"且背景/透明度不变。

### 截图里的"UI 伪影"可能是测试图内容：判渲染缺陷前先 hit-test（2026-11-24 取景批实证）

- **症状**：headless 截图里改件卡"封面消失"，位置被"底导伪影+赞助徽标"占据，连换 scroll/clip/双端五种拍法都一样，几乎要判 Cover 渲染缺陷。
- **根因**：测试图本身是一张含底导/赞助徽标的 feed 截图；focus [0,100] 裁的就是它的底部白条+底导行——"伪影"是封面真图内容。DOM 矩形/img naturalWidth/elementFromPoint 全正常。
- **对策**：判"没渲染/被遮"前先 `elementFromPoint(区域中心)` + computed display/visibility/opacity 三件套；选测试图用纯色/渐变资产，别用带 UI  chrome 的截图当封面源。
- **同批口径坑连记**：/build 改件卡是水合后客户端拉取（curl HTML 断言必空）；帖子详情 URL 走 legacyId（rowByLegacyId 只按 legacyId 查）；getURL 路径段是 collectionId 不是集合名。
- **续证（生产验收）**：columns 瀑布流**程序化滚动后**的 headless 截图封面空白=重绘伪影；不滚动帧与桌面 grid 帧正常、hit-test 中心=IMG。移动端视觉锚用不滚动首屏帧。

### 特异性计数别漏 :not()：叠加态规则要同特异性+源序取胜（2026-11-24 按压 tap 批探针抓出）

- **症状**：快 tap 满罩规则写了却仍走 260ms 晕开（半圆复现）；computed clip 读到中间值才暴露。
- **根因**：按下态 `:is(...):is(...):not(:disabled,[aria-disabled]):is(:active,[data-lm-pressed])` = (0,4,1)——**:not() 取其参数最高特异性计入**，心算漏了它；tap 单属性标 (0,3,1) 输。
- **对策**：叠加态（flash 与 pressed 双标齐挂）用双属性选择器凑同特异性、靠源序在后取胜；改 CSS 叠加规则后探针读 computed 中间值验证，别只看标记在不在。

### 回跳路径只做字符串前缀检查 = 假防护（2026-12-05 第二轮审查实证）

- **症状**：`safeReturnPath` 挡了 `//`、`:`、非 `/` 开头，看起来齐全；实际 `/\evil.com` 与 `/\t/evil.com` 都能过。
- **根因**：WHATWG URL 里反斜杠等价于斜杠、制表符/换行直接丢弃，`new URL("/\\evil.com", 站点)` 的 **origin 已经是 evil.com**；而 Next 15 App Router 对跨源 href 走 `handleExternalUrl` → `location.assign`，于是登录成功后硬跳外站（真开放重定向，不是理论风险）。
- **对策**：判据从"字符串长什么样"换成"解析后同源不"——`new URL(path, "http://lemo.invalid")` 后比 `url.origin`，再显式拒 `\`；用例补 `%2F%5C`、`%2F%09`、`%2F%0A` 三种编码形。凡"回跳/next/redirect 参数"一律按这条办，别用 `startsWith` 当安全边界。

### 2.57 浏览器 E2E 落地四坑：published 改件必须有图、构建期 env、Windows bash 与 npx（2026-12-07 P2 收口）

- **症状①**：E2E 夹具用超管 JSON 建 `mod_parts(status=published)` 回 400 且 `data:{}`，无字段级提示。
- **根因①**：迁移 `1797700000` 的 `lemo_mod_part_media_insert` 触发器要求已发布图文作品有 `effectPhotos` 或 `glbKey`；纯文本 JSON 没有媒体 → ABORT，PB 折成通用 400。
- **对策①**：E2E 用 `FormData` + 1x1 PNG 走真实文件字段（与 `tests/pocketbase` 同款夹具），不要用 JSON 造已发布作品。
- **症状②**：`next start` 已起、PB 也通，但页面仍走 mock/空数据。**根因②**：`NEXT_PUBLIC_*` 是构建期内联，`next start` 时再设无效；E2E 必须在**起临时 PB 之后**用它地址执行 `next build`。
- **Windows 两条**：本机 Python `python3` 指向 WindowsApps 存根（`python` 才真），Git Bash 启动还会把 `/mingw64/bin:/usr/bin` 插到 PATH 最前——`deploy-shell` 的 fake curl 会被真 curl 抢走；那套用例只能在 Linux CI 或显式 shell 下当真。ExecutionPolicy 禁 `npx.ps1` 时一律 `node node_modules/<pkg>/cli.js`。
- **E2E 反假绿**：竞态用例必须让旧响应**真的带旧数据**并由测试闸门放行（`route.fetch()` 留证），再以 MutationObserver 断言"没有闪回"；想证明用例不空转，临时拿掉组件的 seq/归属守卫应能把它打红。
- **复审补充（2026-12-07 首轮审查）**：① 自定义 `distDir`（`.e2e-next`）会让 `next build` 把 `.e2e-next/types/**/*.ts` 写进被跟踪的 `tsconfig.json`——必须**预置该 include**，否则每跑一次 E2E 工作树就脏一次；② `.lm-bottomnav` 在 ≥960 被 CSS 隐藏，站内「不用整页 goto 切号」的竞态用例要用**移动视口**；③ 搜索分页断言的总数要取"关键词命中数"（如 25），不是设计师全量（28）；④ 取消 `E2E_NO_BUILD` 类复用口比"校验 BUILD_ID"更稳，配合"构建前后普通 .next 的 BUILD_ID 不变"断言，隔离可验证。
- **合并后复审补充（2026-12-07 隔离补丁）**：⑤ Next 即使清洗了 env，`next build/start` 仍会自动读工作树里的 `.env*`——在子进程 env 里设 `__NEXT_PROCESSED_ENV=true` 可让 `@next/env` 跳过文件读取（配一个临时目录放假 `.env*` 的回归用例证明）；⑥ PB 端口固定等于给并行任务埋冲突，用 `getFreePort()` + `setPbPort()` 动态注入，注意 config 导出要改成 getter/函数，否则会拿到 import 时的旧值；⑦ 网络守卫别写在单个 spec 里——用 Playwright `test.extend` 的 auto fixture 统一安装 `context.route` + `context.routeWebSocket`，限定本轮确切 origin，teardown 自动断言；⑧ PowerShell 改多行文件别用 `Set-Content -NoNewline`（数组会被拼成一行，本轮一次真实踩坑），用 edit 工具或保留换行写。

### 2.58 拖动类交互掉帧：先数「每帧 React 提交数」和「每帧渲染 pass 数」，别先调动画时长（2026-12-07 工作台抽屉专项）

- **症状**：底部抽屉拖动明显卡顿，改缓动曲线/加防抖都无效；桌面强机上单看 FPS 还像没问题，一上 4× CPU 节流就露馅（49.8 FPS、P95 帧间隔 34.9ms）。
- **根因（两条叠加）**：① 位移存 `useState`，每次 pointermove 一次 setState → 2.6s 拖动 46–76 次 React 提交，234 行列表逐行 reconcile；② `<Canvas>` 默认 `frameloop="always"` 且 `ContactShadows frames={Infinity}` → 每帧 **6 个渲染 pass / 238 次 draw**，主线程 `FireAnimationFrame` 占 1.3s/2.6s。只停渲染能回 143 FPS，只去阴影只有 64 FPS——必须一起治。
- **对策**：位移进 ref + rAF 直写 `translate3d`，松手才提交一次状态；拖动态写 zustand 并**直接订阅**（不经 React）把 R3F `frameloop` 切 `"never"`，松手切回 `"always"` 后**必须补 `invalidate()`**（`setFrameloop` 不会自己重启 rAF 循环，漏了就永久冻画面）；列表子树 `memo` 与抽屉 UI 态隔离。
- **同一类坑的测量纪律**：① 先量「拖动期间 canvas 是否真的 resize / RO 是否在回调」（本轮实测 0，别照着猜想改）；② 先查页面有没有 `backdrop-filter`（工作台全屏路由不渲染底栏，0 处）；③ 判断 60Hz 能力看**单帧主线程占用**（P95 6.4ms）比看 FPS 更耐环境噪声；④ 验证"拖动中只有 transform"要断言 `transitionProperty === none`——把过渡写进内联样式会盖掉 `.drawerDragging` 的 `transition:none`，位移被 0.22s 过渡追着跑（本轮真踩）；⑤ 4× CPU 节流是本仓可复现的"中端设备"档位。

### 2.59 截图里出现"不属于本页的卡片"：先看是不是封面图内容，再怀疑布局（2026-12-08 改件发现 Batch 01）

- **症状**：`/mod-parts` 截图左上角出现一堆带「广告/赞助」角标的信息流卡片，网格看着像串了别的页面的 DOM，第一反应是 CSS 作用域被污染。
- **根因**：本机 `pb_data` 里只发布过 1 件改件（「取景验证件」），它的效果图正是一张**首页截图**——`Cover` 把这张图按 4:5 裁进封面，看起来就像页面里混进了别页的卡片。DOM dump 一眼即知：页面上 `a.lm-note` 只有 1 个。
- **对策**：截图异常先 dump 结构（元素数 / 类名 / 盒子）再断言样式，别拿像素当结构证据；视觉验收需要数量级足够的数据时，往**工作树拷贝出来的** `pb_data` 里种 10~20 条已发布改件（`FormData` + 真图走文件字段，教义同 §2.57①），截图里注明"封面为本地种子实拍占位图"，绝不碰用户原库。
- **本批附加**：worktree 里软链 `node_modules`（`mklink /J`）能让 `npm test` 全绿，但**删工作树前必须先 `rmdir` 掉这两个 junction**（根 + `worker/node_modules`），否则清理动作会顺着链接啃主仓依赖——这条是本批选 junction 提速时的显式收尾项（§1 那条建议拷贝正是为此）。

### 2.60 E2E 搜索基准别拿"设计师关键词"用：关键词也匹配作者名（2026-12-13 改件 Batch 02B）

- **症状**：排序/组合用例用 `state.designers.keyword`（"分页"）当基准，期望 25 件，UI 实际 38 件；PB 用 `title~"分页"` 直读只有 25 件，两边"同名不同义"。
- **根因**：发现页关键词下推五列（title/intro/fitText/titleHistory/category）**外加作者名/handle 预解析 OR**。夹具里"分页作品"的作者都叫「分页设计师」，02B 新增的多品类夹具也挂在这批作者名下——作者轴把它们全带进结果。
- **对策**：E2E 的不可变量用**只出现在标题里**的词（如"多品类"），或把 authorId 轴拼进 PB 基准 filter；改夹具后先跑旧用例，别默认"keyword 只匹配标题"。

### 2.61 抽屉底部「重置 + 确认(block)」并排别用 flex：block 按钮 width:100% 会撑出横向滚动（2026-12-13 改件 02B）

- **症状**：筛选抽屉的标题、胶囊、按钮整体**左移**，标题被裁成半个字；数字都对，像"居中错位"。
- **根因**：`.lm-btn--block { width: 100% }` 与「重置」同处一个 flex 行 → 行宽 = 重置 + gap + 100%，超出抽屉宽度；`.lm-sheet__body` 是 `overflow-y:auto`，横向溢出后浏览器在点选胶囊时把内容横向滚过去（截图只看到"整体左移"）。
- **对策**：底部操作行改 `display:grid; grid-template-columns:auto minmax(0,1fr)`（或给 block 按钮 `width:auto; flex:1`）；抽屉内的 flex 子项统一加 `min-width:0`。视觉验收要**看截图里的裁剪**，别只断言高度/数量。

### 2.62 快照"恢复首帧不重拉"会被同值 setState 的新数组引用打破（2026-12-14 改件 02C）

- **症状**：v3 快照条件恰好等于首屏默认条件（kind=all / categories=[] / keyword="" / sort=comprehensive）时，恢复后仍会多发一次列表请求；把快照排序换成 latest 的用例反而 0 请求，只有"等于默认"的用例露馅。
- **根因**：恢复时 `setCategories(snap.categories)` 传的是新数组，即使内容与 `[]` 相同也会让渲染内联的 `currentKey` 依赖数组引用变化 → 拉取 effect 再跑一轮；而"跳过首帧"的 `restoredKey` 在上一次消费时已被清空，于是第二轮真的发了请求。
- **对策**：恢复路径对"内容相同"的状态**不 setState**（比较后保留原引用，React 直接 bail out）；E2E 断言"快照恢复 0 次列表请求"要专门构造**条件等于默认值**的快照，否则测不到这条。

### 2.63 想用"清 sessionStorage 再 reload"模拟新会话是无效的：pagehide 会先把快照写回去（2026-12-14 改件 02C）

- **症状**：先 `page.evaluate(() => sessionStorage.clear())` 再 `page.reload()`，预期走"无快照 + 本地偏好"，实际仍恢复旧快照（0 请求）。
- **根因**：reload 触发的 pagehide 卸载回调会重新写入发现页快照，清空发生在写入之前。
- **对策**：把"清空/改写 sessionStorage"放进 `page.addInitScript`（新文档、应用读取之前执行），和 02B 的 v1/v2 快照注入用例同一手法；断言"依赖 pagehide 的保存"时也要记得这一顺序。

### 2.64 给列表投影加字段后，旧缓存里的"字段缺席"不能当成"明确为空"（2026-12-14 改件 02C 合并前）

- **症状**：02C 给卡片投影补 `processedKey` 后，02C 之前存下的返回快照没有该键；ticket 路径 + pieces=0 的已加工作品在恢复时被 `canPreviewModPart` 判成不可预览，「3D 体验」角标长期消失（直到下次冷加载）。
- **根因**：JSON 会丢掉 `undefined` 键，恢复出来的行看起来"processedKey 为空"，与"明确加工未完成"不可区分；旧的缓存策略默认一切可复用。
- **对策**：把"字段缺席（undefined）"与"明确空串"分开判——只在**预览态不可判读**时失效该份列表与分页缓存（条件照常恢复、重拉第 1 页），不做无条件清空；补一条"旧快照不允许复用"的 E2E 与"processedKey 已回写 → 角标恢复"的真实夹具。

<a id="data-changes"></a>

### 2.65 展柜首件入柜和无照片卡片的命中区域

- 空展柜的「拍照入柜」在示例区，限定「展柜操作」组会超时。按按钮名称兼容「拍照入柜」和「入柜」。
- 无照片卡片中央是「补充照片」，直接点击整卡中心会被拦截。验证详情可对「藏品 名称」按钮按 Enter，验证指针则点标题区或使用已上传照片的卡片。

## 三、TypeScript / zod / 表单契约

### 发布表单校验和 WebView 键盘（2026-12-26）

- 症状为未添加的话题拦住提交后输入框没有焦点，部分 Android 机型弹出键盘后桌宠仍挡住正文。
- 提交回调运行时 fieldset 已禁用，无法聚焦。adjustResize 还可能直接缩短布局视口，使键盘 inset 保持为零。
- 独立于表单模型的输入在触发提交前校验。编辑期间用焦点状态临时避让，保留用户拖动坐标。回归检查焦点、零写入和失焦后的原位置。

### 3.1 formSchemas.ts 禁用 `z.preprocess`（会炸 useForm 泛型）
- **症状**：TS2322，resolver 类型与 `useForm<FormValues>` 泛型不兼容
- **根因**：preprocess 使 resolver **输入类型**变 `unknown`
- **对策**：需要宽容输入时用 union 放宽类型，把归一化挪到 submit：
  ```ts
  price: z.union([z.number().min(0).max(9999999), z.nan()]).optional()
  // submit 侧： typeof v === "number" && !Number.isNaN(v) ? v : undefined
  ```
- **注意**：数据入口 `schemas.ts` 里 preprocess 是**允许且正确**的（如 `z.preprocess(normalizeCabinetStatus, z.enum([...]))`，用于存量行容错），两个文件职责不同
- 写新 schema 前先读文件内既有注释（collectionSetFormSchema 处早有此约定说明——本次还是踩了，说明"先读注释"要成为肌肉记忆）

### 3.2 `register(..., { valueAsNumber: true })` 的空输入是 NaN
- zod 契约与 submit 归一化两处都要处理 NaN，不能只靠 `?? undefined`（NaN 不是 nullish）
- 入柜草稿恢复后，选填价格报收到 null。空输入的 NaN 经 JSON 序列化会变成 null。新草稿在注册时把空串转成 undefined，旧草稿恢复时用 price ?? undefined，保留 0 元。

### 3.3 质量闸门顺序：`npx tsc --noEmit` → `npm run build` → 浏览器验证（先体检）

### 3.4 `z.preprocess(null→undefined)` 外面套 `.optional()` = 整行静默丢弃（zod v4 实证）
- **症状**：远程行 parseRows 全灭但不报错（坏行静默丢弃）；帖子详情 notFound、远程数据"消失"，而本地副本照常显示——被本地优先合并掩盖数月
- **根因**：外层 ZodOptional 只对**原始输入 undefined** 短路；输入 null 会先进 preprocess 变 undefined 再交给内层 schema，内层非 optional → `expected array, received undefined` → 整行 safeParse 失败
- **对策**：optional 包在 preprocess **内层**：`z.preprocess(fn, s.optional())`（本项目收口 schemas.ts 的 json() helper，单点修复全局生效）；先例字段 linkedSetIds/buildLog/skippedStepIds/stepOrder/authorAvatar（序列化器恒写 null）
- **验证教训**：数据链路必须直打"纯远程读取"路径（干净 profile 无本地副本 + 服务端渲染页），只看客户端合并结果会漏掉解析层全灭

### 3.5 人机闸门写成 `if (token) 才校验` = 闸门形同虚设（P0-2 Turnstile 复核实锤）
- **症状**：控件正常显示、真人解题正常放行，看起来"已上线"；但脚本只要不加载控件（`tsToken` 恒为 `""`），提交分支直接跳过 `/api/turnstile/verify` 走原逻辑——注册/登录/发帖三处全部如此
- **根因**：**"要不要校验"这个判定权交给了客户端**（前端根据本地 state 决定发不发校验请求），服务端只有"来了就验"的一半逻辑
- **对策**：前端**无条件**发一次 `/verify`（token 可以为空），由服务端按 `TURNSTILE_SECRET` 决定"未配置=降级放行 / 已配置=必须有有效 token"；本地开发零影响（无 secret → 200），已实测两条路径：占位态 200、启动态无 token 400、假 token 403
- **配套坑**：占位符 `<你的 …Key>` 原样构建/运行时必须当"未配置"（`startsWith("<")` 判掉）——拿假 secret 去 CF 永远失败 = 全站登录注册一起锁死；这是手工改 `.env` 流程下最高概率的自杀姿势
- **残余风险（backlog，别当成已完成）**：本闸门只挡**走我们前端页面**的流量；PocketBase 的 `/api/collections/users/auth-with-password` 与裸建号 API 公网直暴，脚本绕过 Next.js 直打 PB 不受任何影响。真正的封喉位置是 PB 钩子 `asAuthRequest`/`onRecordAuthRequest` 里校验 token——那要求前端把 token 随 SDK 请求一起送进 PB body。（2026-10-24：闸门范围已按用户要求收窄为**仅注册一处**，本条教义对"有闸门的那一处"照样成立。）

### 3.6 `loading`/`isSubmitting` 挡不住二连点：disabled 要等下一次 render 才落到 DOM（2026-10-24 并发审查，A/B 实跑）

- **症状**：注册按钮写 `<Button loading={isSubmitting}>`，肉眼"提交中会变灰"，看着已经防重入了；同一 tick 内连发两次完整事件序列，**`/api/turnstile/verify` 打到 2 次、`pbRegister` 走 2 次**（去掉 ref 守卫实测 delta=2；加回守卫 delta=1，三连点仍 1）。
- **根因**：`isSubmitting` 是 React state，`disabled` 属性要等**下一次 commit** 才写进 DOM；两次 click 落在同一个 task 里时，第二次进入处理函数时按钮还没被禁用。表单本身也不拦 submit——`<form>` 的 submit 事件在 disabled 落地前可以连发。
- **对策（仓内已有先例，别再发明一遍）**：`const busyRef = useRef(false)` + 进函数先 `if (busyRef.current) return; busyRef.current = true;` + `finally { busyRef.current = false; }`（`publish/page.tsx:116/182/245` 就是这么写的；注册表单历史上没有这层守卫）。**判据是"这个动作的副作用能不能承受被并发执行两次"，不是"界面有没有转圈"**。
- **为什么在一次性 token 的场景里特别致命**：并发两次会拿**同一个 token** 打两次 siteverify，第二次必 `already-seen-response` → 用户看到「请先完成人机验证」，可账号其实第一次就建好了 → 他再试一次收到「该邮箱已被注册」，全程像站点在骗人。**"验证类闸门 + 无防重入"是一对复合缺陷**，单看两边都不像 bug。
- **同文件的另一处未收口（低危、非本批引入）**：「邮箱未验证？重发验证邮件」是 `LinkButton`（无 `disabled` 形态），`resending` 只改文案不改可点 → 连点会发多封邮件。要收口就给 LinkButton 补 `disabled` 或套同款 ref。

### 3.7 加数据库新列必须同步加**行 schema**：zod 静默剥列，消费面拿到 undefined 且零报错（2026-11-14 实证）

- **症状**：displayBody 列（迁移 1794800000）落地后，摆位编辑器里形体正常、**体验浮层却永远无形体**——两消费面症状不一致；控制台零报错、tsc 零报错（类型是 optional，undefined 合法）。
- **根因**：目录/详情走 `modPartRowSchema`（zod object 默认 **strip 未声明键**），新列没进 schema → parse 后 displayBody 消失；编辑器直读 PB 行不过 schema，所以只有它正常。**optional 类型把"列被剥"伪装成"没填"**，比整行消失（parseRow null）还难查。
- **对策**：§四 checklist 加列那步之外，**凡有行 schema 的集合，加列同批改 schema + mapper 两处**；验收时挑"过 schema 的消费面"截图，别只验直读行那面（本批若只拍编辑器就会漏）。

### 3.8 hook 测试里现场造 `[]` 当 initial props = 点击即挂死（2026-12-07 展柜分页批实证）

- **症状**：`tests/ui/cabinet-search.test.tsx` 第一版 render 后一切正常，**一 `fireEvent.click` 进程就 100% CPU 卡死**（vitest 无输出、只能杀进程）；同文件不点击的用例全绿。
- **根因**：`useCabinetData` 有「外部数据变化时同步」的 effect（deps = `initialModels/initialVirtual/initialSets` 引用），而测试组件在 render 里现场 `initialVirtual: []` → 每次 state 更新都拿到新数组 → `setVirtual(新数组)` → 重渲染 → 再新数组，**无限 setState 循环**（首帧不触发，因为初始 state 与首参同一引用）。
- **对策**：测试夹具的初始数组/对象一律提到**模块级常量**（生产侧 RSC/Loader 传的本来就是稳定引用，不受影响）；`fireEvent.click` 挂死且 CPU 拉满时先怀疑「props 现场造引用 + 同步 effect」而不是 act/fake timers。

---

## 四、数据链路 checklist（新增/修改字段必走全程）

改一个藏品字段（先例：v0.3.0 的 `price`），以下每一站都要落（**v0.3.1 起 schema 只走迁移，原 setup.mjs 站移除，12 站→11 站**）：

1. `src/lib/types.ts` —— 类型契约（唯一真相源）
2. `src/lib/config.ts` —— meta / filters / storageKeys（存储键契约也在这）
3. `src/lib/schemas.ts` —— 远程/本地行 → 前端的 zod 入口；**兼容映射的唯一来源**（如 normalizeCabinetStatus）
4. `src/lib/formSchemas.ts` —— 表单出口 schema + DEFAULT 常量
5. `src/features/**/useXxxData.ts` —— 派生管线（筛选/搜索/排序只在 hook 一处）
6. UI 组件 —— 消费 meta，不硬编码枚举
7. `src/lib/mock/*.ts` —— mock 数据补齐（新字段给梯度值，便于演示排序/筛选）
8. `src/lib/api/core.ts` —— serialize 序列化（可选字段 PB null/"" 兜底；legacyId 约定）
9. `src/lib/api/*.ts` —— **localStorage 直读行不经 zod**，需手动过归一化函数
10. `backend/pb_migrations/<ts>_xxx.js` —— **schema 唯一真相源**（serve 启动自动执行；幂等模板见 1792315527 / 1792343518）
11. `CHANGELOG.md` —— 顶部加版本小节

> v0.3.1 起 setup.mjs 降级为引导（superuser 前置 + 演示账号 + 集合存在性校验），**不再定义集合 schema**。仅当新字段需要演示账号带种子值时，才顺带改 setup.mjs 的 demo 创建体。

配套细节坑：
- **时间格式混排**：mock 用 `+08:00`、运行时新增用 `Z` 后缀 → 排序比较必须 `new Date(x).getTime()`，字符串直比会错
- **修一条"已经应用过"的迁移 = 补一条幂等 ensure 迁移，别改旧文件**（2026-11-04 实证）：`1793686400` 当年用 `indexes.push()`（静默不生效）加 `idx_mod_parts_category`，文件后来修正了，但**已应用过它的库不会重跑**（记在 `_migrations`，0.40 无 `/api/db-queries` 可改）。结果就是三库分叉：新跑的库有索引、老库没有、生产还没跑。对策 = 追加 `1793770002_ensure_*.js`：**先读现有数组、判 marker 在不在、不在才 push 再整体赋回**，两种形态都要实测（缺的库要出现、已有的库不许重复）。判据用 `GET /api/collections/<name>` 的 `indexes` 原文，别看迁移文件写了什么。**推论**：只要某迁移曾经"应用过但效果不全"，光修正文件等于没修——本地/容器卷/生产要分别点验。
- **select 字段的 `values` 与 `indexes` 同法可改；放宽 createRule 必须同批配身份守卫钩子**（2026-11-04 M1-b 实证）：① 想给**已存在的 select 字段加枚举值**，`field.values` 也是活视图代理，但与 indexes 一样**整体赋回普通数组就生效**——`const a=[]; for(...) a.push(String(field.values[i])); a.unshift("draft"); field.values = a; app.save(collection)`，随后**必须读回 `/api/collections/<name>` 断言**（`push` 那条路静默不生效，不读回就等于没验）。别用 `removeByName`+`add` 重建字段绕过它：PB 删字段会掉列，存量数据没了。② **规则放宽 = 冒名面打开**：把 `createRule` 从 null 放到 `@request.auth.id != ''` 时，若归属字段（authorId/ownerId）是普通 text 列，客户端可自带别人的 id 建行——**规则只决定谁能写，不决定他声称自己是谁**。对策是 Request 钩子里 create 强制盖 `@request.auth.id`、update 回滚 `original()` 值，且与迁移**同批发版**（本仓先例：posts/comments 靠 core.ts 客户端盖 + 规则限本人，mod_parts 因任意登录用户可写才必须上服务端钩子，见 pb_hooks/modparts.pb.js）。
- **`collection.indexes.push(...)` 静默无效；改完迁移也无法在本地重验**（2026-11-03 同批实证，两处）：① PB 的 `collection.indexes` 是**活视图代理**，`push` 进去的语句不会被 `app.save()` 持久化——症状是"字段加上了、索引条数不变、零报错"；正确写法照 `1792343520_add_business_indexes.js`：读成普通数组 → `collection.indexes = 新数组` → `app.save()`。② 迁移一旦应用过就记在 `_migrations` 表里，**编辑同一个时间戳文件不会重跑**，而 0.40 **没有 `/api/db-queries`**（404）改不了这张表。本地要验编辑后的迁移，用**一次性空库容器**最轻：`docker run -d -p 127.0.0.1:8099:8090 -v $(pwd)/backend/pb_migrations:/pb/pb_migrations:ro -e SUPERUSER_EMAIL=… -e SUPERUSER_PASSWORD=… lemo-pocketbase serve --http=0.0.0.0:8090`，起来后打 `/api/collections/mod_parts` 看 `indexes` 数组，验完 `docker rm -f`（不碰真 `pb_data` 卷）
- **`pb_migrations/` 烤进镜像而非 bind mount：新加迁移文件后只 `restart` 容器 = 迁移永不应用、字段静默不存在**（2026-11-03 M0-d 本地实证，症状是"迁移写了、集合读回没有该字段、零报错"）：compose 里 pocketbase 只挂 `pb_data` 卷，`/pb/pb_migrations` 来自 `COPY`；正确姿势 `docker compose build pocketbase && docker compose up -d pocketbase`（serve 启动时自动应用）。判据=`docker compose exec pocketbase ls /pb/pb_migrations` 能否看到新文件名（⚠ Git Bash 会把 `/pb/...` 改写成 Windows 路径，加 `MSYS_NO_PATHCONV=1`）
- **PocketBase 文件字段回数组，zod 行 schema 用 textOpt 声明会静默丢整行**（2026-11-02 M0-c 本地实证）：空文件字段的值是 `[]` 不是 `""`——`textOpt`（string 语义）拒收 → parseRows 整行丢 → 页面数据凭空消失且零报错（当时改件卡死活不出现，PB 侧探针明明 200 有数据）。**教义：photo/effectPhotos 这类文件列不进行 schema**（postSchema 先例：URL 由读取端 derivePhotoList 从原始行派生，schema 只声明消费的可标量列）。同族提醒：list 空态与"整行被丢"症状相同，判据=直接拉原始行 JSON 对字段形态
- **显式字段映射不是 spread：新增字段漏一处 = 功能整块静默消失**（2026-12-19 单挂商品链接批实证）：`catalog.mapPartRow` 逐字段白名单输出，迁移/类型/schema/原始行都有 `buyUrl`，但映射没带上 → 详情页入口不渲染、零报错；用 API 直接 fetch 原始行还"看着一切正常"。判据=**原始行有值而前端模型没有**；对策=新增字段时 grep 该集合所有显式映射器（`mapPartRow` / `serializeXxx`），并补一条"映射后字段仍在"的单测（本批 `tests/lib/modpart-buy-link-map.test.ts`）。
- **CDN"自定义响应头"填位串了会发出名为 `1` 的畸形头**（2026-11-02 生产，见 §9.5）：验证必须看**原始头块全貌**，`grep -i access-control` 会被畸形行的子串命中造成假通过
- **枚举值迁移**：旧值映射规则只写一处（schemas.ts），所有消费点（zod 入口 / api 直读 / hook 合并回落 / 表单草稿恢复）统一调用，漏一处就是脏数据入口
- PocketBase JSVM API **以 `backend/pb_data/types.d.ts` 为准**（NumberField/SelectField 构造器、findRecordsByFilter、app.save 都在），别凭记忆写迁移；类名是 **JSONField（全大写）不是 JsonField**，凭记忆写会 ReferenceError
- **只改 setup.mjs 不改迁移（漏站 11）→ 存量库静默丢字段**：setup.mjs 集合级跳过（"已存在，跳过"），存量环境永远补不上新列；PocketBase 对不存在字段的写入**不报错、直接丢弃**，前端以为存了其实没存（先例：M5-B 的 build_sessions.layout/stepOrder）。判据=新库正常、老库该字段读回恒 null/缺省；对策=补一条幂等 update 迁移（照 `1792315527_update_owned_models.js` 模板：getByName try/catch 判存在 → fields.add → app.save），serve 启动自动应用
- **localStorage 副本合并进服务端列表 = 必须有对账，否则「服务端删除」在客户端永不生效**（2026-10-23 首页残留已删帖实证）：本机副本的存在理由是「发布后立即可见」+ 离线兜底，但它一旦被**无条件前置合并**进服务端结果并按 id 去重（本地优先），服务端那次删除就再也传不回来——副本只有「作者本人在同一浏览器自删」才会清，而管理员删帖是服务器硬删、碰不到别人浏览器里的副本。**判定口径**：用户报「服务端明明删了/改了，前端还是老样子」，先问「这条数据有没有本地副本参与合并」，别先去查服务端过滤条件（本例生产 `posts` 实测 `totalItems=0`，一行都没有，过滤条件无从谈起）。**两条安全边界**：① 对账只**隐藏**不删除——误判时内容还在存储里，删掉就是不可逆销毁；② 「查无行」有两种成因：「被删了」与「从没传上去」（离线发布回落），必须用白名单区分，否则离线暂存的内容会在用户眼前从首页消失（= 代码注释里自己写过的「假成功真丢失」同源形态）。**批量 OR 存在性查询必须单独验语法**：过滤串写错不会报错、只会返回空 → 表现为「全部判失效」的静默灾难；拿一个**有真实行**的集合打同款 filter（两真 id → 返回 2、一真一假 → 1、全假 → 0）确认后再上
- **`sessionUserId()` 在组件首次挂载时恒为 null（2026-10-23 实证）**：它读 `pocketbase.ts` 的**模块级 client**，而 client 只在 `pb()` 首次被调用后才存在。在页面挂载 effect 里拿它做「未登录就不请求」的门控 → **已登录用户也被判成游客、整段数据永远空**，且不报任何错，看着像后端没数据。对策：**别在组件里用同步会话探测做数据门控**，交给 api 层的 `remoteBoot()`（它初始化 client 并恢复会话）；游客查询本就是 200-空，门控纯属多余。**判据 = 该接口从未出现在 network 里**（而不是"返回了空"），两者根因完全不同
- **JSX 文本里写 Markdown 的 `**加粗**` 会原样显示星号**：TSX 不解析 Markdown，要强调就用 `<b>`。tsc 与 build 全绿、只有真跑浏览器才看得到——文案缺陷里最容易漏的一类；UI 批次收尾前把新文案用 `innerText` 在 DOM 里读一遍比看代码可靠
- **`mockReturn` 会睡，`result` 不会——远程路径误用前者等于给用户加 250ms 延迟**（2026-10-23 实证）：`core.mockReturn(data)` 无条件 `await delay(apiConfig.mockLatencyMs=250)` 再深拷贝，`core.result(data, remote)` 才是"远程直接返回、只有 mock 模式才延迟"。写兜底分支时最容易顺手用错（`posts.getPostById` 未命中分支、`cabinet.getCollectionSet` 本机副本分支都中过），后果是**生产上每个 404 详情页白等 250ms**（实测 TTFB 393ms → 改后 14–25ms）。判据：某路由 TTFB 明显高于同类且方差大 → `grep -rn "mockReturn(" src/lib/api/` 逐个看守卫是不是 `!remote` / `demoLocal()`。纯静态目录（数据打包在 JS 里）改用新增的 `core.mockClone`——**只深拷贝不睡**；深拷贝不能省，否则消费方一改返回值就污染全局 mock 源
- **取数挂在"每页重挂载的组件"上 = 每次路由切换都重跑一遍**（2026-10-23 实证）：本项目 `TopBar` 是**每页各自渲染**的（`root layout` 里只有 `BottomNav`），所以 `TopBar → TopNav → useAuth → getCurrentUser` 这条链每次切页都重来；而 `getCurrentUser → mapRecordToUser` 里顺手 `await getUserStats()` 会并发 **6 条 count 查询**——顶栏却只用 `user.avatar` 一个字段，六个计数一个都不显示。**判定口径**：怀疑"某请求为什么每页都发"，先看调用方组件是在 `layout.tsx` 里（常驻，只跑一次）还是在页面级组件里（每次路由重挂载）。**对策是「谁展示谁去取」**：把聚合统计从共享映射函数里摘出来，让真正显示它的页面各自取，且**只取自己要的那几个**（`/cabinet` 的 CabinetHeader 只显示关注者 → 新增 `getFollowerCount` 发 1 条而非 6 条）。别急着上缓存——缓存就得配失效时机，换来的只是把该付的查询挪个位置

---

## 五、Windows / Git Bash 细节

1. 双引号内路径**不要以反斜杠结尾**：`"...\pb_migrations\"` 中 `\"` 被转义 → bash 语法错误；统一用正斜杠 `E:/LEMO/...`
2. `taskkill //PID <pid> //F //T`（双斜杠，MSYS 会吞单斜杠参数）；其乱码中文输出无害
3. 内联 `node -e "..."` 多层转义极易翻车 → **写临时 .mjs 文件跑**（放 %TEMP%）
4. curl `-w` 输出里的 `$var` 可能被 MSYS 路径转换显示成 `E:/Git/...`——显示问题，以 HTTP 状态码为准
5. `powershell -NoProfile -Command "(Get-CimInstance Win32_Process -Filter 'ProcessId=<pid>').CommandLine"` 是确认进程身份的标准手段（杀进程前必查，防误杀用户自己的浏览器/服务）
6. **npm scripts 在 Windows 走 cmd.exe，命令位的正斜杠路径会炸**：
   - 症状：`"pb:serve": "backend/pocketbase.exe serve"` → `'backend' 不是内部或外部命令`（cmd 把 `/pocketbase.exe` 当开关，程序名只剩 `backend`）
   - 根因：npm 在 Windows 的 script-shell 默认 cmd.exe（与你的交互 shell 无关，Git Bash 里 `npm run` 也走 cmd）；cmd 命令位的 `/` = 开关前缀
   - 对策：**命令位路径用反斜杠** `backend\\pocketbase.exe`（JSON 里双写）；但**参数位**的路径正斜杠没事（如 `node backend/setup.mjs`，node 自己解析 `/`），只有"被执行的程序路径"需要反斜杠
   - 判据：脚本第一个 token 是带路径的可执行文件 → 反斜杠；是 PATH 里的裸命令（node/next/tsc）→ 无所谓
7. **`core.autocrlf=true` 会毒化入库的 shell 脚本**（批次5⑦ 部署实证）：本机 git 检出时把 LF 转 CRLF → 容器内 `#!/bin/sh\r` 直接解释器找不到/语法错。**对策**：`.gitattributes` 加 `*.sh text eol=lf`（入库强制 LF）；写完用 `od -c entrypoint.sh | head -2` 核实无 `\r`
8. **`grep -c` 零匹配 exit 1 会截断 `&&` 链**（批次6 后端重启时踩）：`(cmd; grep -icE "ERR|panic" log) && next` 模式里"零错误"这个**好消息**反而让链断掉（后续 upsert/serve 静默不执行，只留下游 ECONNREFUSED 误导排查方向）。**对策**：日志判错别放 `&&` 链尾；必须放时 `|| true` 兜底，或改 `if grep -q ...; then` 显式分支
9. **长脚本别用 bash heredoc 写**（批次6 CDP 脚本 200+ 行含中文/引号/`$` → `cat > f <<'EOF'` 报 "unexpected EOF while looking for matching `'`"，行号还指向无关处）。**对策**：临时验证脚本一律用**写文件工具**直接落 %TEMP%（§2.6 的"写临时 .mjs"连写入方式也要绕开 shell 转义层）。注：短脚本（<50 行、无嵌套引号地雷）heredoc 仍可用，批次7 两个诊断脚本实证
10. **Node on Windows：脚本尾部 `process.exit()` 偶发 libuv 断言崩溃**（批次7 清理脚本踩）：业务输出全部打完、成功标记已 stdout 后，exit 瞬间 `Assertion failed: !(handle->flags & UV_HANDLE_CLOSING) (src\win\async.c)` + exit 127——undici keep-alive socket 等句柄未关时 process.exit 的退出竞态，**数据操作已完成不受影响**。对策：一次性脚本以「stdout 的成功标记」为判据，别只看 exit code；见到该断言先核对输出完整性再决定是否重跑
11. **远程 `echo >> .env` 追加变量前必须确保前一行有换行**（P0-1 异地备份部署实证）：`echo 'NEW_VAR=val' >> .env` 如果 `.env` 末尾无 `\n`，新变量会和最后一行**挤成一行**（`SUPERUSER_EMAIL=x@x.com SUPERUSER_PASSWORD=y`），PB entrypoint 把整串当邮箱值 → `missing or invalid email address` crash-loop。**对策**：追加前先 `echo '' >> .env`（空行兜底）；或改用 `printf '\nNEW_VAR=val\n' >> .env`。排查手段：`cat -A .env | grep KEY` 看行尾是否 `$`（正常）还是被拼成一行
12. **Windows 编辑 Linux 服务器 `.env` 引入 CRLF → 容器 env 值带 `\r` → 静默逻辑错**（P0-1 同次部署）：`nano` 在 Linux 上编辑不会引入 `\r`，但如果从 Windows scp 上去或 Git autocrlf 检出则每行末尾有 `\r`。**对策**：服务器 `.env` 只用服务器端 `nano` 编辑，不从 Windows 传；万一引入，`sed -i 's/\r$//' .env` 一键清除
13. **PowerShell 里裸 `npm` 会命中未签名的 npm.ps1 被执行策略拦下**（2026-10-24 实证）：`powershell -Command "npm run x"` → `无法加载文件 E:\nodejs\npm.ps1 ... 未进行数字签名`。**对策**：PowerShell 内一律用 **`npm.cmd`**。另：ZCode 的系统 shell 是 cmd（无 `tee`/`grep`），长输出落盘用 PowerShell 的 `Tee-Object`，文本检索用 `Select-String`（注意空格分隔多 pattern 是"整个字符串匹配"不是 OR，OR 要传 `-Pattern a,b` 数组）；含中文注释的 .ps1 要 ASCII 注释或确保 UTF-8 BOM，否则 PS5.1 按 ANSI 误读可能吞掉行内容（本会话 `$env:TEMP` 插值被吃成空串即此）
14. **PowerShell 文本管道会静默毁掉 UTF-8 中文文件（2026-10-25 闸门脚本惨案，§五.13 的进阶形态）**：`Get-Content $f -Raw -replace "`r","" | Set-Content` 处理带中文注释的 .sh，PS5.1 默认按 GBK 读 → 中文多字节序列误读后**把换行吞进"注释行"**，`BASE=http://…` 赋值行并入上一行注释静默消失 → bash 里 `$BASE` 为空，curl 打到裸 `/api/...` 全部 code=000，无任何报错指向真凶。**对策**：① 需要 LF 化的脚本**一开始就写成纯 ASCII**（中文进注释=埋雷）；② 必须处理中文文件时 `Get-Content -Encoding UTF8` / `[IO.File]::ReadAllText(path, UTF8)`；③ bash 脚本排查看 `bash -x` 逐行 trace——`+ BASE=…` 一行缺失立刻现形。**同场加映**：内联 `tr -d '\r'` 经 PS 转义丢反斜杠后变成"删除所有字母 r"（curl→cul、grep→gep、root→oot），§1.7④"临时脚本一律落盘"纪律的又一次血泪实证；Git Bash 的 ssh 不带系统 OpenSSH 密钥（publickey 拒绝）——凭据先用系统 ssh 取好落盘，bash 脚本读文件
15. **Blender CLI 自动化四连坑（2026-10-25 机甲拆件实录）**：① **本会话 shell 会拆坏复杂命令行**——带 .blend 文件参数 + 含空格引号路径的 blender 命令，进程实际没按预期启动，零输出 + exit 0 的"假成功"（前台模式还有 stdout 全缓冲、超时截杀丢日志的问题）→ 对策：**复杂命令一律包 .bat 文件执行**（bat 里随便写引号），工作文件放无空格目录（如 `E:\bwork\`），长任务跑后台任务防超时；② **GUI/被杀进程的 stdout 不可信** → 脚本内第一行就 open 文件日志、逐行 flush + 完成标记文件，判断成功以标记为准；③ **用户 Blender 挂重型自启动插件**（CharMorph 加载角色库/ARP/terranode，启动 4 分钟+）→ 无关任务一律 `--factory-startup`；④ **后台 `--background` 访问打包贴图的 `.pixels` 会原生崩溃**（无 Python 异常、日志戛然而止）→ 需要贴图颜色判读时改渲染小图用眼睛/视觉模型看，别在 Python 里逐像素采样。另：`--python-exit-code 1` 让 exit code 区分脚本成败（0=成功）；`mesh.separate` 后识别新对象**按对象身份（`o is not src`）记账**，按名字记账会被 Blender 自动复用的 `.001` 名字骗到（同一对象被反复改名成"新零件"）
16. **判 CRLF 别用 `cat -A | grep '\^M'`——它给的是假阳性；同族一条：未展开的 `$var` 会生成字面量文件名**（2026-10-28 阶段2 反代批自查误报）：
    - **误报实录**：服务器 `git pull` 下来的 `proxy/Caddyfile` 用 `cat -A | grep -c '\^M'` 数出"15 处 CR"，差点当场加 `.gitattributes` 规则重规范化入库。**真相**：本地与服务器两侧 CR 字节数都是 **0**（`git ls-files --eol` 报 `i/lf w/lf`）。
    - **根因**：GNU grep 的 BRE 对 `\^` 这个转义**语义未定义**（按字面 `^` 还是按行首锚点，随版本而异），所以 `'\^M'` 匹配到的根本不是 CR 的渲染形。§五.11 教的 `cat -A .env | grep KEY` 是**给人眼看行尾那个 `$`** 的，接进 `grep -c` 就当量具用了。
    - **对策**：判 CR 只认字节计数 `tr -cd '\r' < 文件 | wc -c`（0 = 干净）；要定位行号用 `grep -n $'\r' 文件`（bash ANSI-C 引用，不是反斜杠转义）；仓库级一次看全用 `git ls-files --eol`（index 与 working 两侧形态同屏）。
    - **同族**：仓库根那个 `.shots$name.png`（10-16 的浏览器验证截图，`30a54a7` 误入库、`0aba2d3` 摘跟踪、2026-10-28 删除）证明**截图命令里的 `$name` 没展开，字面量就成了文件名落在仓库根**——与 §五.11（`.env` 两键挤成一行）、§五.14（PS 把 `tr -d '\r'` 的反斜杠吃掉，变成"删掉所有字母 r"）同族：**变量与转义穿过多层 shell 时静默失效，产出的东西看着像名字其实不是名字**。对策同 §五.9：要拼变量的落盘路径，用写文件工具直接给全名，别在命令行里拼。

17. **`next dev` 与容器 `lemo-web` 能同时"监听 3000"，而更精确的绑定赢——探针打到的是旧镜像不是你的代码**（2026-11-04 实证，症状＝新加的 `/api/**` 路由一律 404，酷似"路由没注册"）：compose 把 web 服务绑成 `"127.0.0.1:3000:3000"`（`com.docker.backend.exe`），`next dev` 默认绑 `0.0.0.0:3000`（`node.exe`）；**Windows 选绑定更精确的那个**，所以 `curl http://127.0.0.1:3000/...` 走的是容器里 22 小时前的旧镜像，`/` 返回 200 让人误以为 dev 起着。判据（别急着重启或改代码）：`netstat -ano | grep :3000` 会列出**两行两个 PID**，再 `Get-CimInstance Win32_Process -Filter 'ProcessId=<pid>'` 看 `Name`/`CommandLine` 认身份。对策：本地验证期要么 `docker compose stop web`，要么**给 dev 换端口**（`npx next dev -p 3100`，探针基址跟着改）——后者不动容器、零副作用，本轮用的就是它。同族既有纪律：杀进程前先认 CommandLine（红线7）。

---

## 六、仓库约定（别破坏）

1. `.gitignore`：`backend/*` 忽略，白名单 `!backend/setup.mjs`（引导）+ `!backend/pb_migrations/`（schema 唯一真相源，**v0.3.1 翻转**）；exe/pb_data/pb.zip 仍忽略（二进制不入库，符合红线§5 原意）→ **迁移 .js 现在会出现在 git status，应随改动一起提交**；pb_data/exe/pb.zip 不出现仍是约定
2. 版本号：`package.json` version 不动，版本记录只写 `CHANGELOG.md` 顶部小节
3. `docs/` 是归档设计文档（docx），不回改历史内容；本文档（LESSONS.md）是唯一活文档
4. 浏览器 profile / 截图等临时敏感数据严禁入库（v0.1.0 曾清理过 2,393 个文件的 edge-profile，教训在前）
5. 提交需用户明确要求才做；改动清单以 `git status --short` 为准向用户汇报
6. **视觉换皮不动数据：emoji 字符串降级成"语义键"**（2026-10-24 全站 emoji 退场批立的规）。`cover.emoji` / 成就 `icon` / 机构类型 `icon` 在 PB json 列与浏览器本机副本里都已经存了值，改字段名或改枚举要动 §四 11 站 + 迁移 + 冒副本回写盖掉老值的风险，而这次收益只是"渲染成什么"。**正解 = 数据原样 + 渲染层查表**（`components/ui/coverArt.tsx` 的 `COVER_ART`，查不到回落 `IconSpark`）。判据一句话：**"这条信息是内容还是呈现？"呈现方式的变更绝不该惊动内容契约。**
7. **把彩色 emoji 换成 `currentColor` 线描时，必须处理底色对比**：emoji 自带颜色所以任何渐变底都看得见；线描继承文字色后，**浅色渐变底上白色描边直接消失**。`coverArtInk()` 按两端色的 sRGB 加权和取均值定白/墨（阈值 150/255）。验收要**两种墨色都真出现**（本批实测首页 73 张全白、展柜 15 张里 1 张墨）——只看到一种，等于亮度分支根本没被执行过。

---

## 七、流程与协作

**合并后只执行 `git fetch` 会让本地 `main` 停在旧版本**（2026-12-16、12-26）：PR #178 合并后本机落后 61 个提交，#359 合并后又落后 45 个。默认的 `git fetch origin` 只更新远程跟踪分支。每次合并后按[送审与合并](CONTRIBUTING.md#送审与合并)在主工作树快进，核对领先、落后均为 0，并保留用户文件。

**PR 处于合并冲突态时 GitHub 抑制全部 pull_request workflow（含 synchronize/reopened/ready_for_review）**（2026-12-01 agent 批实证）：症状=push 后 `gh pr checks` 恒 "no checks reported"、按 head_sha 查 run 与 check-suite 全 0，而 opened 事件的首跑正常——极易误诊为平台事件丢失（本次连空提交、draft→ready 都试了无效）。**第一判据=`gh pr view --json mergeable`：CONFLICTING 即此因**（官方 troubleshooting 明文：有合并冲突的 PR 不跑 pull_request 活动）。对策=merge main 解冲突（共享文件两节都留）再 push，synchronize 立即复活。伴生：main 被并行会话推进后，CHANGELOG 顶部是高频冲突面。

发版脚本若出现“零步骤、退出码 0”，先查断点是否越过最后一步。断点按发布目标隔离、核对 HEAD，成功结束后删除。SSH 探测退出异常时应停止部署；只有取得明确的空闲结果才可继续（2026-11-22，见 `tests/release/`）。

1. ExitPlanMode 在本客户端弹不出权限框时 → 计划改为文本摘要请用户文字确认
2. 长验证脚本运行前，把前置依赖（服务器状态 / 浏览器实例 / 端口 / localStorage 清洁度）写成 checklist 逐项确认，任何一项存疑先体检
3. 排查心法：**先问"环境坏了还是代码坏了"**——判据：SSR 正常 + 全部交互死 = 环境层；单一交互死 + 其余正常 = 代码层
4. 误诊超过两轮就停下来换诊断层级（本次教训：产品层 → 事件层 → 网络层，早两层就是答案）
5. **REST 测试脚本报 400「缺字段」先自查请求再怀疑服务端**（批次5 实证）：helper 里 `{ headers: {...merged}, ...opt }` 的 spread 顺序让 `opt.headers`（只带 Authorization）**整体覆盖** merged headers → Content-Type 丢失 → PB 不解析 JSON body → 报"缺少 legacyId"，症状酷似钩子 bug。对策：headers 只在一处组装；诡异 400 先打印实际发出的 headers/body
6. **commit / push / 部署 = 用户明示授权制（红线，2026-10-25 用户立线）**：违规实录——用户前一天说过「部署了」，次日报 UI 小 bug，agent 据此自行推断"修复也该发版"，未问一句就 commit+push+deploy 全程跑完。用户定性：**历史指令不构成后续授权，每次都要单独确认**。对策：改动完成后停在 `git status --short` 汇报（含建议的 commit message 与是否发版），等用户明示再动；唯一例外是用户当轮消息里明确说了 commit/部署
7. **给王睿的"可整段复制"配置模板里，注释必须独占一行**（2026-11-04 M1-c 实证）：我在一条消息里给了带**行尾注释**的 `.env` 代码块，下一条消息才讲"别加行尾注释"——他照抄了第一份，结果本地 `.env` 变成 `OSS_MODS_ENDPOINT="oss-cn-beijing.aliyuncs.com          # 公网：签发浏览器用的 presigned URL\r"`：引号 + 注释 + CRLF 三样一起进值，签名必失败，且不同消费方（compose 插值 / dotenv / `docker --env-file`）对 `#` 与引号的语义还不一致，排查成本全花在分辨"是谁写的"上。对策：**模板只放键与值**；解释写进正文或独占注释行；同一轮里别先给坏形态再讲正确形态。他报"完事了"仍要复查（这次复查发现本地那份根本没建，只有服务器那份写了）。
8. **概念图 1:1 与工程分层必须在第一版同 PR 落地（2026-12-05 指南 03/07/11/12 实证）**：先做"能跑"的页面、后补 CSS/骨架/Lightbox/集成测试的两段式，同一功能连补三轮（813+507 行返工），而既有页面（MessagesLoader/FollowLists）第一版就拆好 Loader+子组件+专用 CSS+真 PB 用例。根因=把"能跑"当完成、把样式与测试当打磨项。对策：开工即按既有页面分层——页面只做壳、Loader 管登录/骨架/错误、列表拆子组件、纯函数抽出来带单测、样式进专用 CSS、真 PB 用例同 PR；版式先对照概念图再写组件，不要最后才 1:1 对齐。
9. **CDP 断言别用 `button[type=submit]` / "控件是否存在"这类粗选择器（2026-12-05 指南 31/32 实证）**：① 页面上常有多个 submit（表单主按钮 + 空按钮），`querySelector("button[type=submit]").click()` 会点到空按钮，校验看着"不生效"其实只是没提交——用 `form.requestSubmit()` 或按文案精确定位。② Turnstile 组件在**未配 sitekey 时按契约返回 null**（不渲染假控件、不放行假 token），断言"控件可见"必假失败；应断言"配了才渲染、没配时诚实降级"。③ 概念图上没有底部导航的页面（登录/验证/工作台）要在 `fullscreenExactRoutes` 注册，否则截图与概念图差一条底栏。

---

<a id="pocketbase"></a>

### 搜索词表展开过多导致 PocketBase 返回 400（2026-12-17）
- 六个外观词全部展开到多个字段，帖子、改件、模型的合法查询都可能返回 400。
- 通过 pbGroups 合并冗余子串并轮流分配别名，保留各个原词。修改预算后用真实临时库验证多词组合，不能只检查 filter 字符串。

## 八、PocketBase 后端（批次1-4 后端构建实录）

### 2026-12-17 展柜删除与预拼装展示

- 展柜删完本机消失、换设备仍可见。旧实现先写全局墓碑，用本机成功掩盖云端失败。先按账号核对并删除远端行，再清本人副本，墓碑只用于示例。模拟断网、重号和换号后重试。
- 预拼装列表显示 CMS 新名，详情却仍是旧名。`mockClone` 返回 Promise，把展示值合并到 Promise 不会更新其结果。先 await 再合并，同时测试合法改名和越过资产核验的旧声明。

**2026-11-22 改件清理与签名**：清理前用受限后台身份读取有效引用。网络、权限和解析错误都不能作为删除证据；单对象删除失败保留整条任务重试。用户可写记录中的加工文件键需要写守卫、签名前的归属校验和存量数据核对。PB 创建事件读取用户输入用 `e.requestInfo().body`；仅靠 JSVM mock 验不过真实事件形状，使用临时库验收。


1. **建集合不会自动补 `created`/`updated`**（致命·静默降级）：
   - 症状：任何 `sort=created`/`-created`/`-updated` 的 list 请求返 400「Something went wrong」；api 层 `listRows` 抛错被 `catch` 吞掉 → **静默回落 mock**（远程帖从未并入列表、migrateAndPull 拉取失效，长期被 mock 垫底掩盖）
   - 根因：`new Collection({fields:[{name,type}]})` 最小范式与 setup.mjs REST 建集合都只自动补 `id`，**不补 autodate 时间戳字段**
   - 对策：迁移里 `col.fields.add(new AutodateField({name:"created",onCreate:true,onUpdate:false}))`（updated 再 `onUpdate:true`）；用 `col.fields.fieldNames().indexOf(...)` 判断幂等。见 `1792343524_add_autodate_fields.js`
2. **规则拒绝的状态码分三类**（实证，别一律断言 403；批次7 探针矩阵补全 list 语义）：
   - `create` 规则拒绝（匿名写 auth-required 集合）→ **400**「Failed to create record.」（data 空，非字段校验错）
   - `update`/`delete`/`view` 记录级拒绝（非属主改删他人行）→ **404**（防存在性泄露/enumeration oracle）
   - **`list` 规则不满足 → 200 + items=[]（不是 403！）**——list 规则兼作行过滤器，恒假只是"一行都看不见"；403/401 仅出现在鉴权本身失败（坏 token/authRule 拦截认证）
   - 验证脚本判"被拒"要接受 400/401/403/404 四者；判"放行"才用精确 200/204；**判"管理权限"不能靠拉集合看 403**（拿到的是 200-空）→ 批次7 checkAdmin 改为自读本人 users 行的 isAdmin（viewRule="" 公开 + 该字段不受 emailVisibility 保护，服务端权威且撤权即时反映）
3. **最小 Collection 范式可用**（types.d.ts L397-416 为准）：`new Collection({type:"base",name,listRule,viewRule,createRule,updateRule,deleteRule,fields:[{name,type,required?}],indexes:["CREATE INDEX ..."]})` → `app.save(collection)`；PB 自动补 `id` 系统字段与各 field 的 id。但**时间戳要自己加**（见坑1）
4. **JSVM 数据 API**（别凭记忆，查 `pb_data/types.d.ts`）：`app.findAuthRecordByEmail("users",email)`（查无抛错）、`app.findRecordsByFilter(coll,filter,sort,limit,offset)`→`Array<Record|undefined>`、`record.set(k,v)`+`app.save(record)`、`app.findCollectionByNameOrId(name)`；迁移在规则豁免下运行（可改任意行）
5. **emailVisibility 默认 false**：users 放开 list/view 为 `""`（公开资料）后，email 仍对匿名/非本人隐藏（REST 实证：匿名查 users 响应无 email 字段）——公开主页与隐私可兼得，无需额外规则
6. **REST 集合响应的字段属性是平铺形状**（v0.40 实证）：
   - 症状：验证脚本断言 `f.options.maxSize` 取到 null，photo 字段"看起来"没建出来（但上传/直链/mime 拒绝等功能项全过）——差点误诊为迁移失败
   - 根因：`GET /api/collections/<name>` 的 `fields[]` 每项属性直接平铺（`f.maxSize`/`f.mimeTypes`/`f.maxSelect`），`options` 包装是 v0.22 旧 schema API 的形状；`new FileField({...})` 构造同样是平铺键（`Partial<core.FileField>`）
   - 对策：按平铺读；**断言形状存疑先 curl 打印真实响应再写断言**（功能过 + schema 断言挂 = 十有八九是断言读错了形状）
7. **文件上传：两步写范式 + getURL 三要点**（批次3④ 实证 19/19 全过）：
   - SDK `create/update` 的 bodyParams 接受 FormData（es.d.ts 实证），但**别全字段 multipart**：json/number/null 需手工转字符串，PB 绑定器边角行为多。两步写：数据行走 JSON（复用既有序列化器）→ photo-only FormData 单独 PATCH（只触一个 file 字段，零歧义）
   - 单文件字段（maxSelect≤1）= 替换语义：二次上传换文件名、PB 自动删旧文件（旧直链 404 实证）
   - `pb.files.getURL(record, filename)`（getUrl 已废弃）需要 `record.id + collectionId/collectionName` → 必须用 **zod 解析前的原始行**（parseRow 后这些键已被剥掉）；protected=false 时直链免 token
   - 前端视图字段 `CoverStyle.url` 不入库（serializeOwnedModel 剔除）：图片唯一真相源 = photo 字段，读取时派生回填，防服务器地址变更后 cover 列留死链
   - **清空文件字段 = `PATCH {photo: null}`**（批次5 REST 行为验证实证：上传→null→photo=""，文件同删）；`{photo: ""}` 亦可但 null 语义最明确
8. **JSVM pb_hooks 四铁律**（批次4 探针实证，全是静默失效型）：
   - **handler 隔离作用域**：同文件顶层 `function`/`globalThis` 赋值在 handler 运行期一律 `ReferenceError`（handler 被重编译进隔离上下文，探针四策略仅"handler 体内闭包"存活）；且 handler 抛错 → 源 API 请求 **400 整体回滚**（一个通知 bug 能把点赞/评论全炸成 400）。对策：handler 完全自包含内联辅助逻辑 + 整体 try/catch 吞错只 console.log（副作用失败不回滚本体）
     - **2026-10-29 补：第三种形态是顶层 `const`，而且 `npm test` 恒绿抓不到**。lifecycle 的回收站 cron 引用文件顶层 `const RETENTION_DAYS` → 生产日志连两晚 `03:41 回收站清理任务异常: ReferenceError`，一晚没清；同机 counters 的 `post_views_cleanup` 把常量声明在体内 → 每晚 03:17 正常。**同一 runtime、同一形状差 = 最硬的 A/B 证据**，不必再探针。假绿根因：`tests/hooks/_harness.ts` 用 `vm.runInContext` **整文件求值**，闭包天然拿得到顶层绑定 → 测试过了照样在生产抛错。**自查扫描**（对每个钩子文件跑一次）：`grep -oP '^(const|let|function)\s+\K[A-Za-z_$][\w$]*'` 取顶层名，再找这些名字出现在**缩进行**里的引用；2026-10-29 全量扫过 pb_hooks，仅 lifecycle 一例，已修。
   - **同 (事件, 集合tag) 全局仅第一个注册生效**：第二个静默失效、零日志（counters 与 notifier 同时注册 CreateSuccess×user_interactions → 点赞通知从未触发）。对策：pb_hooks 按"事件源"组织文件（一集合的事件只在一个文件注册），新增前先 grep 全部钩子文件查冲突
   - **改钩子必须手动重启 serve**：普通 serve 对文件变更只打日志 "please restart the app manually"（--dev 才自动重载）；serve 启动后才新建的 pb_hooks 目录整个不被加载（路由 404、钩子不触发、无任何报错）。对策：动完钩子 TaskStop→netstat 复查→重启
   - **handler 必须 `e.next()` 续链**（致命·静默，批次4 唯一 CDP 失败真凶）：`RecordEvent extends hook.Event`，`next()` 语义="调用链上下一个 handler"（types.d.ts L20311）；PocketBase 核心的 realtime 广播 handler 就挂在**同一条 `onRecord*Success` 链的后续位置**。JSVM handler 不调 `e.next()`（含任意早退 `return` 分支）→ 链在此截断 → **该集合的 CREATE/DELETE 事件永不广播**，realtime 订阅端收不到、零报错零日志。误诊陷阱：现象酷似"注册了 create 钩子就抑制本集合广播"——实测有钩子的 comments/follows/user_interactions create 全部收不到，无钩子的 posts 正常，钩子内 `app.save(别的集合)` 也正常广播（那是另一条链），一度被当成 PB 的固有行为。**对策**：每个 handler 结尾统一 `finally { e.next() }`（JS 语义保证 finally 在 return 生效前必执行，覆盖所有早退路径）；实证修复前 comments create 零广播、修复后 2/2 收到（CDP 27/27）。
   - **「建 A 行必须伴随 B 行」的副作用落 After 系钩子，不落 Request 系**（2026-11-07 M1 审查实证）：Request 系在主写入失败/被回滚时也照样跑过，会留下指向不存在父行的孤儿行；`AfterSuccess` 才保证"行真的入库了"。写受限集合（如 `upload_jobs` 的 createRule=null）用 `e.app.save(new Record(...))` 直写绕开 API 规则（lifecycle.pb.js:50 写 notifications 的先例），**不必为它开规则豁免**。副作用失败只记日志不上抛：主写入已成功，入队失败的人工补任务即可，绝不能让用户的投稿凭空消失。反例同批：删父行级联清从属链接行走 `AfterDeleteSuccess`，但**审计/指标类从属行刻意不删**（upload_jobs 是转化率分母）。
9. **JSVM Record/规则细节**（别凭记忆，types.d.ts 为准；探针脚本一次性验证最省时）：
   - `record.getNumber` **不存在**（那是 SDK 方法名）→ `getInt/getFloat`；症状 `TypeError: Object has no member`
   - `record.get("json列")` 返回**字节数组**（stringify 得 `[123,34,...]`），直接 set 给另一 json 列会存坏形状 → 用 `record.publicExport()`（返回 dict）取干净对象搬运
   - 规则 `ownerId = @request.auth.id` 对**匿名**解析成空串普通过滤（200 + 匹配 ownerId="" 的行，不是 403）→"必须登录"要显式 `@request.auth.id != '' &&` 前置
   - 注册响应**不回显 email**（emailVisibility=false）→ 后续 auth-with-password 的 identity 用本地变量；**Git Bash curl 发中文 body 编码损坏**（服务端报 `jsontext: invalid UTF-8`）→ 验证脚本一律 node fetch（curl 只发纯 ASCII）
10. **Node 独立探针脚本（realtime/SSE 类）两个环境坑**（批次4 排查 realtime 时踩）：
   - **ESM 绝对路径导入必须加 `file:///` 前缀**：`import PocketBase from "E:/LEMO/node_modules/pocketbase/dist/pocketbase.es.mjs"` 在 Windows node 报 `ERR_UNSUPPORTED_ESM_URL_SCHEME` → 写成 `import PocketBase from "file:///E:/LEMO/node_modules/pocketbase/dist/pocketbase.es.mjs"`
   - **node v24 无全局 `EventSource`**：PB SDK 的 realtime 订阅依赖它，直接跑报 `ReferenceError: EventSource is not defined` → 用 `node --experimental-eventsource probe.mjs` 启动（启动时的 `ExperimentalWarning`/`UNDICI-ES` 是噪音，grep 过滤掉）；脚本结尾必 `process.exit()` 否则 SSE 连接挂住不退出
   - 排查 realtime 广播最省时法：写独立 SDK 订阅探针（订阅→建事件→打印 action），比在浏览器里猜快得多；42KB 压缩源报错刷屏时 `tail -c 1200 <持久化输出文件>` 取真错误
11. **`new Collection({fields:[...]})` 构造器会静默丢字段类实例**（批次5 建 orgs 迁移踩）：
    - 症状：构造参数里 `fields: [new SelectField({...}), ...]` 存库后变纯对象/字段缺失，无报错
    - 根因：JSVM 构造器把 fields 数组元素按 plain object 反序列化，类实例被剥成 `{name,type,...}` 死数据
    - 对策：**构造器里 fields 全用 plain object**（`{name,type,required?,values?}`），需要类实例能力的字段（Autodate/File/Select 的 options 细节）在构造后 `col.fields.add(new AutodateField({...}))` 追加（1792441600 已示范，1792528000 沿用）；建完 `app.save(col)` 后必 curl `GET /api/collections/<name>` 核对 fields 真形状（§八.6 平铺）
12. **required text 列拒绝空串种子**（批次5 内容种子踩，16 连败）：
    - 症状：迁移灌 mock 评论 `authorId: ""` → `GoError: authorId: cannot be blank`，整批迁移回滚
    - 根因：required 校验对 text 列 = 非空串（PB 语义），mock 数据的"无作者"占位空串过不了
    - 对策：哨兵值 `authorId: "seed"`——永不匹配真实 15 位 PB id、也不匹配匿名空串 → 规则 `authorId=@request.auth.id` 天然无人能改删种子行（纵深防御），通知/守卫逻辑对 "seed" 显式跳过
13. **迁移重放模式：已应用的迁移发现有 bug**（种子半失败/数据错）：
    - **直接改原迁移文件**（它仍是 fresh 环境的唯一真相源），然后 `echo y | pocketbase migrate down N` + `migrate up` 重放（down 有交互确认必须管道喂 y；down 设计成幂等可重入）
    - 别追加"修复迁移"文件——两份种子迁移=漂移的开始；重放后核对行数分布（node:sqlite 直查 `backend/pb_data/data.db` 最快）
14. **Docker 构建两坑**（批次5⑦ 本机实证，全是"看起来能构建"型）：
    - **CLI 存在 ≠ daemon 运行**：Docker Desktop 没起时 `docker compose build` 输出 npipe 连接失败**但外层 exit 0**（compose 包装层吞码）→ 后台任务"成功"通知是假象，**必须 tail 日志找 `Built`/`ERROR` 字样**；daemon 可 `cmd //c start "" "C:\Program Files\Docker\Docker\Docker Desktop.exe"` 拉起（就绪轮询 `docker info`）
    - **`# syntax=docker/dockerfile:1` 指令绕过 registry mirror 直连 docker.io**：受限网络下必炸（failed to fetch anonymous token）→ 删掉该行（Docker 29 内置 frontend 语法全够用）；docker.io 整体不可达时基础镜像走可达 mirror 拉取重打标签：`docker pull docker.m.daocloud.io/library/node:22-alpine && docker tag … node:22-alpine`（mirror 探活：`curl https://<mirror>/v2/` 回 401 = 正常应答）
15. **REST 交叉验证的两个静默陷阱**（前后端联调实测踩，均"零报错假象"型）：
    - **auth 路径少 `collections/` 段**（`/api/users/auth-with-password` → 404）+ `node -pe` 吞错 → token 变量变字符串 `"undefined"`（len 9）污染后续查询；带坏 token 查带规则集合返回 **200 + 空 items 而非 403** → 极易误诊为"种子数据丢了"。对策：验证脚本取 token 后必须**断言长度 >100 再继续**
    - **子集合 postId 存的是前端稳定 id（legacyId），不是 PB 真实 id**（withId 回映射语义，规范 §04.2）：post_views/user_interactions 按真实 id filter 零命中；站内路由同理只认 legacyId（`/posts/<PB真实id>` 404 是**设计内行为**，getPostById 按 legacyId 查）。对策：查库、构造 URL、复原清理一律用 legacyId
16. **CDP 验证工具链的三重引号/转义陷阱 + kill 不杀进程树**（/me 占位修复验证实测踩，全是"报错离真相差一层"型）：
    - **JSON 传输层吃反斜杠**：经工具参数传入的脚本内容，`\\` 被剥成 `\`，JS 非法转义 `\P` 再吞反斜杠（`C:\Program Files` → `C:Program Files`）→ spawn ENOENT，且报错路径"干干净净"误导排查方向。对策：临时 Node 脚本里 Windows 路径**一律正斜杠** `C:/...`（spawn 认）或 String.raw
    - **bash 双引号里 `$_` 先被 bash 吃掉**：`powershell -Command "...$_..."` → `$_` 展开成 bash 上条命令参数（垃圾路径 → 每进程一条 CommandNotFoundException 刷屏）。对策：`-Command` 外层必须 bash 单引号
    - **bash 单引号内 `''` 是拼接不是转义**：`-Filter "Name=''x''"` 实际传出 `Name=x` → WQL 无效查询。对策：PS 内部全用双引号；Name 过滤走 `Where-Object { $_.Name -eq "..." }` 而非 -Filter
    - **`child.kill()` 只杀直接子进程**：headless Edge 的 renderer/utility 进程树存活并锁 profile 目录（rm 报 busy，finally 里 sleep 1s 也不够）。对策：收尾按 CommandLine 含 profile 名**整树杀**，且只杀 `msedge.exe`——按字符串过滤会自匹配（grep/rm 命令自己的命令行也含该串，bash/powershell 会出现在结果里，严禁误杀）
17. **UNIQUE 冲突的 API 响应形状——没有 "UNIQUE" 字样**（批次6 CDP T4/T6 真凶，同款判定自批次4 潜伏）：
    - 症状：`String(err).includes("UNIQUE")` 幂等分支永不命中 → 重复举报/重复关注漏英文报错 toast「Failed to create record.」，且失败路径抽屉滞留引发后续测试串台
    - 根因：PB 撞唯一索引返回 **400 + message="Failed to create record." + data.<各冲突字段>.code="validation_not_unique"**（SQLite 原文只进服务端日志）；SDK 0.28 的 `ClientResponseError.response` = **整个响应体**（`this.message = this.response.message` 可证），字段错误在 `response.data` 再下一层
    - 对策：core.ts `isUniqueConflict()` 兼容 response / response.data 两层查 code + String 兜底旧版；**幂等与错误形状判定必须先探针实测响应体再写**，别凭错误文本想象
18. **authRule 不满足的登录拒绝 = 403 可区分形状**（批次6① 实测）：未验证用户 auth-with-password → **403**「The request doesn't satisfy the collection requirements to authenticate.」，与密码错 **400**「Failed to authenticate.」不同形 → 前端可按 `e.status===403` 给精确引导（「先去点验证邮件链接」+ 重发入口），不必做形状无关的含糊兜底
19. **JSVM settings/模板写入三件套**（批次6① 探针实证）：
    - `new EmailTemplate(...)` ReferenceError（JSVM 无该构造器绑定）→ struct 属性**赋普通对象**：`users.verificationTemplate = {subject, body, link}`（持久化成功，{APP_URL}/{TOKEN} 宏正常展开）
    - `$app` 在钩子文件**顶层**不可用（nil pointer）→ 只能在 handler 运行期取
    - `PATCH /api/settings` 是 **merge 语义**（部分 body 安全，未发键保留）；`GET /api/settings` 对 smtp.password **脱敏** → **严禁把 GET 结果全量回发**（脱敏空值会覆盖真密码），永远只拼最小部分 body
20. **拒绝型 Request 钩子 = 「finally{e.next()}」铁律的唯一例外**（moderation.pb.js 定型模板）：`onRecordCreate/UpdateRequest` 拒绝分支 throw BadRequestError 且**不调 e.next()**（响应已写、记录未建、无广播义务——§八.8 铁律4 的 realtime 截断风险只存在于 Success 链，注释写明防后人"修复"）；**超管豁免判断置 try 之外**（豁免直放与 catch 吞错后放行会双 next）；词表读取自身异常 → log 放行（可用性优先，词表同库读失败=全站已瘫）
21. **引导脚本凭据必须跟随 env**（批次6① 生产化）：setup.mjs 曾硬编码 admin@lemo.local/<旧默认口令，11-17 已废改空值+缺失报错> → 生产按 `SUPERUSER_PASSWORD` 改密后（entrypoint 以新密 upsert）setup 登录必挂。对策：凭据读同名 env + 默认值；**同一秘密永远只在一处定义**
22. **镜像内下载 GitHub release 必须「镜像前缀 ARG + 重试循环」**（2026-10-19 生产首部署实证）：
    - 症状：backend 镜像 curl pocketbase zip，16.1MB 处 SSL 掐断（curl 56）；复测 25s 收 0 字节（curl 28）→ build 必炸
    - 根因：国内机房 GitHub Release 直连不稳（「慢但 200」会恶化成中途断流/全超时），单发 curl 无重试无回退
    - 对策：`ARG PB_MIRROR="https://gh-proxy.com/"` 拼在 URL 前 + `until curl…; do [ $i -ge 3 ] && exit 1; sleep 3; done` 重试；镜像先在目标机实测选型（gh-proxy 637KB/s > ghfast.top 369KB/s；ghproxy.net 43KB/s 不可用），海外机 `--build-arg PB_MIRROR=""` 回直连
23. **ssh 远程长构建必须 nohup 脱管**：`npm run deploy`（ssh 内 compose build）挂在本地会话上，会话切换/中断 → 本地 ssh 被杀 → SIGHUP 传导远程构建同死，服务器留半截状态（无镜像无容器）。对策：`ssh host '(nohup docker compose up -d --build > /root/deploy-build.log 2>&1 < /dev/null &)'` ——**子shell包裹 + stdin 重定向**缺一不可（裸 `nohup … &` 时后台链仍持有 ssh 管道 → ssh 不返回）；之后短连接 `tail` 日志轮询
24. **Windows curl 内联非 ASCII JSON = 静默 400**：`curl -d "{…\"name\":\"部署测试\"}"` → PB 回 generic 400 "Something went wrong" 且**零日志**；同构纯 ASCII body 200。根因：Git Bash → curl.exe 走 **argv 传参**被系统代码页（GBK）转码破坏 UTF-8；Go json 解码失败 PB 不落日志。对策：非 ASCII body 一律 `--data-binary @file`（Write 工具建文件 + `od -An -tx1` 核字节）；⚠️ `printf '中文'|od` 显示正确 UTF-8 也别信——**管道路径 ≠ argv 路径**
25. **上线必测「外部」超管登录；内外不一致直接文件级重置密码**：entrypoint upsert 的超管，服务器 localhost 登录 200、外部同字节（od 双端核验）400 "Failed to authenticate"；对照实验排除全部常规嫌疑（superuserIPs=[]、.env/容器 env 无 CRLF、Host 头、ID identity、qq.com 域、`!` 字符——新建第二超管内外全通）。原记录异常重置后不可复现，定性为记录级孤立异常。对策：①验收清单加「**外部** curl 超管登录 200」硬闸门（内部通≠外部通）②遇不一致别恋战传输层：文件级 PATCH 重置为**纯字母数字**强密码 → **同步改 .env 的 SUPERUSER_PASSWORD**（否则容器重启 entrypoint 按旧值 upsert 回滚）→ 删除诊断用临时超管
26. **跨字段规则 `@request.auth.<字段>` 运行时正确求值 + manageRule 管凭据类直改**（批次7 探针 P5/P8/P18 实证）：
    - `listRule="… || @request.auth.isAdmin = true"` 生效（guest 解析为假不报错，admin 全量可见）——types.d.ts L13046-13063 文档能力首次落地；**规则改动前先隔离探针**，失败回退 routerAdd 特权路由（本批实测未用上）
    - 管理员直改他人 `verified/email/password` 必须 **manageRule**（types.d.ts L8721-8728"directly updating the verified state"）；只放 updateRule 时 PATCH verified 静默不生效
    - `e.auth` = 服务端**每请求实时读 DB** 的 users 行（非 token 内快照）→ 撤 isAdmin 后旧 token 立即降级（P18），无需登出/换 token
27. **guard 型 Request 钩子 = 「改值续行」范式**（与 moderation 的「throw 拒绝」是两种模板，批次7 P10/P11/BAN-5 实证）：`onRecordCreate/UpdateRequest` 里 `e.record.set(字段, 回滚值)` 后照常 `e.next()` → 记录以**修正后的值**入库、其余字段照常生效、客户端拿到 200（静默回滚，不炸请求）；回滚基准用 **`record.original()`**（types.d.ts L13137，返回 DB 原状态浅拷贝——**不是 originalCopy**，凭记忆写会 undefined）；创建守卫压注册自带特权字段；超管豁免判断置于 try 外（同 §八.20）。**users 特权字段无字段级写权限，全靠这层钩子**——改 users 写规则或 guard 必跑提权探针五连（自提 isAdmin 回滚/注册压字段/自我解封回滚/普通 token PATCH official 回读 false/guest 拉词表 200-空）
28. **PB 无原生可用封禁 → 自建 isBanned+bannedUntil，到期靠 authRule 日期比较自动放行**（批次7 BAN-1/2/3 实证）：types.d.ts 全文无 bannedUntil/ban 字段；原生 ban 端点仅超管 token 可用（管理员非超管用不了）。方案：users 加 `isBanned`(bool)+`bannedUntil`(date)，authRule=`verified = true && (isBanned != true || bannedUntil < @now)`——未封禁走 bool 短路不碰日期（零 NULL 风险）；解封只清 bool（残留日期被短路，无害）；永久封禁=远未来哨兵 `2099-12-31 23:59:59`；到期后登录即自动放行，**无需 cron**。⚠️ authRule 写错会锁死全站登录——改动必须探针验证「已验证未封禁用户仍能登录」；日期字面量空格形与 ISO"T"形 filter 皆可解析（P15）
29. **发版迁移应用证据：`_migrations` 不可 REST 直读（v0.40 未开放）**（批次7 发版闸门实证）：`GET /api/collections/_migrations/records` 带超管 token 仍 **404**——PB 迁移日志是内部表，非 REST 集合。改走**迁移效果间接直读**三件套：①行输出见新字段（guest 读 users 行见 isAdmin/isBanned）；②超管 `GET /api/collections/<名>` 规则字面量与迁移原文逐字一致（updateRule/manageRule/authRule/announcements 五条）；③新集合 guest 可读 200（announcements）。三者齐即判已应用，别再试 _migrations
30. **删 DB 行 ≠ 删内容——代码 mock 垫底会重新露出**（批次8 生产实证）：症状：运营者经 /admin 删掉示例帖，生产首页仍显示"已删"内容，强刷无效（极易误诊为浏览器/CDN 缓存）。根因：API 层旧教义「读 = 远程行 + localStorage 副本 + mock 内容按 id 去重合并」——DB 种子行 legacyId=mock id，平时远程行压住代码副本；**删行即解封**（生产 SSR HTML no-store 实证含 mock 标题，与缓存无关）。且 remoteBoot 成功 ≠ 单查询成功：各域 catch 再回落 mock，假内容二次重现。对策：core.ts `demoLocal()` 门控把 mock 垫底/兜底收敛到「离线回落 + 本地演示」两场景，生产远程一律真实数据、查询失败给空结果（[]/undefined → 页面 notFound）；**诊断"旧内容还在"先查数据源合并层，再谈缓存**
31. **生产探针假红灯：断言词命中≠mock 泄漏**（批次8 部署复核实证）：首页探针 6 断言 5 红，按 R1（env 误配）诊断一轮后发现命中全部来自 **DB 真种子行内容**（orgs 行的 intro/announcements 字段含「星空侦察机甲」「LM-01」——与 mock/builds.ts 型号资料同词三源）。教训：①断言词先溯源——**持超管 token 盘点 DB + grep 该词在 mock/产品资料的分布**，选 mock 域唯一词（如 mock 帖标题「古代武将像」），删 DB 行后复跑才是门控实证（/official/mock-slug → 404）；②**innerText 不含属性文本**——水合断言假阴性（真帖标题渲染在 aria-label/img alt），查 `outerHTML`/`a[href]` 或 RSC HTML 全量；③匿名 list 规则隔离下探针只见己方数据，种子盘点必须超管 token；④PowerShell `-Filter "Name = 'x.exe'"` 经 bash 单引号 -Command 会碎（无效查询）→ 写临时 .ps1 `-File` 执行（§八.16 变体）

32. **CDP 验证环境四坑（批次9 双会话矩阵实证，六轮才 ALL_PASS）**：
    - ① **`button[type=submit]` 首个是 TopNav 搜索表单的**（/login 页 forms=2）：点了静默跳走、登录表单从未提交、auth 请求零发出——提交按钮必须 `closest("form")` 限定或用 id 锚定
    - ② **insertText 过早 = 值进 DOM 但 RHF state 空**：wait 到 `#login-email` 存在即键入，水合未完成 onChange 未挂 → zod 校验静默失败（无请求无跳转无错误文案，最难诊）；对策：表单出现后 sleep ≥1.2s 水合缓冲 + 键入后回读 DOM 值 + 身份不符整段重试一次
    - ③ **Edge headless 新 profile 弹 MS 账户 SSO `edge://sync-confirmation-dialog` 抢注 page target**：`list.find(t=>t.type==="page")` 选中对话框 → 一切 querySelector 恒 null（假死现场）；对策：过滤 `! /^(edge|devtools|chrome):/` + `--disable-sync`；另 **多实例互抢焦点** → insertText 前 `Page.bringToFront`
    - ④ **`next start` 与 `output: standalone` 不兼容**（启动警告即用 standalone server.js）；验证期 next dev 与已完成 build 不互斥（红线1 只禁 build×dev 同跑）
    - 通用教训：**登录断言必须验 record.email 精确匹配**——ensureSession demo 自动登录也写 lemo.pb.auth，只看 token 存在会把「探针登录失败被 demo 顶替」误判成功，下游六个断言连锁假红
33. **轻量机远程构建期全机用户态饥饿——「服务器死了」是假象，构建完自动恢复**（批次9 生产发版实证）：症状：nohup 脱管构建启动后 ~50 分钟全黑——ping 23ms 存活、SSH 先「banner exchange 超时」后彻底 connect 超时、HTTP :3000/:8090 全 000，极易误判死机去强制重启。根因：1.7GB 内存机 Docker 内 next build 吃满内存+swap，sshd/用户态整体饿死，唯内核 ICMP 仍应答。对策：①**先等别重启**——批次7/8/9 三连同机型全部成功自愈（恢复后 uptime 连续可证从未重启）；②轮询只用短连接 curl/ssh + 宽超时，不挂长连接干等；③后台轮询任务随会话终止而失联——跨会话恢复时**先手动直探一次**（curl health + 短 ssh）再决定是否重挂轮询；④真要强启只有云控制台一条路，重启后 `restart: unless-stopped` 先拉旧容器恢复服务；⑤附带小坑：PB `/api/backups` 自定义 name 只收原生 zip 格式（起名 .tar.gz → 400 validation_match_invalid），POST `{}` 走自动命名最稳；bash 双引号内联 PowerShell 会吞 `$_` → 身份杀进程脚本必写 .ps1 走 `-File`（§八.31④ 同款）

34. **生产探针造数两坑：select 非法值连锁 FAIL + CIM 首查空集**（批次10 生产发版实证）：① 探针直建 sensitive_words 行 category 传「探针」→ 400——该字段是 select，合法值 porn/abuse/ad/fraud/political/other；且是**连锁假阴性**：词没进表 → 敏感词拦截三连全 200 假 FAIL → 注册违规名意外建号残留。对策=造数前先拉 `/api/collections/<name>` 核对 select 合法值与必填字段（与本地盘点 filter 字段名猜错 user_interactions=ownerId 同族教训），失败必打印响应体 `data.<字段>.code`；② `Get-CimInstance -Filter "Name='msedge.exe'"` 按 CommandLine 过滤**首次查询返回空集**（NO_MATCH）但目标进程实际存活（:9335 仍 LISTENING、单 PID 查得到完整命令行），第二次同查询命中 9 个——CIM/WMI 查询存在瞬时空返回。红线7 身份验证纪律延伸：**「查无匹配」结论必须 netstat 端口归属 + 单 PID 复查交叉验证后才能下**，否则漏杀（本次靠 netstat :9335 LISTENING PID 复查兜住）

35. **批次11 生产闸门探针四坑**（2026-10-21 发版实证）：① 探针「按 schema 补必填默认值」把 `id` 也塞了值——users.id 是 required text 且 **min15、服务端自动生成**→ 注册全 400、下游 20 项级联假阴性；造数必跳过 primaryKey/autogeneratePattern 字段（§八.34① 同族：先侦察后造数）；② PB 对**不存在的邮箱** request-verification 也回 204（防枚举）——注册邮箱与登录邮箱两个变量拼写不一致时，204 成空证、「未验证登录 403」退化为 400 查无此人；SMTP 闭环多步断言必须用**同一邮箱变量**贯穿；③ v0.40 集合 JSON 的 select 选项**平铺在字段上（`f.values`）**而非 `f.options.values`——凭旧版形状记忆读字段即 undefined 崩脚本；④ CDP `Log.entryAdded` 的资源 404 console 错误 text 不含 URL → favicon 白名单失效误报，须连 `entry.url` 一起抓；另分页脚部「已全部加载」渲染条件=`paged && totalPages>1`，**单页无脚部是设计内**（探针预期错，§2.8 同族）

36. **PB BadRequestError message 自动补尾点 + 批次12 JSVM 形状实证三件**（2026-10-21 本地探针实证）：① 钩子 `throw new BadRequestError("对方拒收你的私信")` 客户端收到的 `ClientResponseError.message` 实为「对方拒收你的私信**.**」——PB 核心自动补尾点；**前端与探针匹配服务端文案一律 `includes` 不用 `===`/不带尾点**（probe 精确匹配假 FAIL 一次）。② `app.findRecordsByFilter(coll, filter, sort, limit, offset, params)` 签名可用（types.d.ts L6786，是 **App 方法**非 $apis——凭记忆写 `$apis.findRecordsByFilter` 即 undefined）；异常降级 findAllRecords+JS 过滤双轨保住（counters cron 实证路径）。③ `e.requestInfo().query.messageId` 直接取 GET 参数可用（L9634-9641 字典形状），无需降级 POST。另：匿名 list 被 listRule 拒绝=**200-空**非 403（§八.2 同族，规则探针断言按「200 且 items 不含他方行」写，期待 403 必假 FAIL）

37. **PB v0.40 多文件字段 PATCH 四形态语义实证**（批次13 展柜多图 P-I3 系列探针，saveOwnedModel 实现的决策根基）：
    - ① multipart **不含**文件键 = 文件集不变（安全 no-op）；
    - ② `photo=`文件 = **整体替换 REPLACE**（9 图行补传 1 张 → n=1！**不是 append**，maxSelect=1 时代「替换语义」在多文件字段照旧）→「保旧图+加新图」唯一路径 = **kept 逐张 fetch-blob 重传 + 新增合并单 PATCH**（重传会被服务端重命名，选中封面键必须按响应数组刷新）；
    - ③ `photo-` 删除标记 = **纯文本值（filename 字符串）**才生效；**文件形态（0 字节 Blob+name）被静默忽略**（200 但没删——形态错不报错，探针必须决定性验证）；
    - ④ JSON PATCH `{photo:null}` = 清空全部；超 maxSelect **静默截断**不 400（maxSelect=1 字段传 2 文件 → 200 留 1 张）。
    - thumbs 补充（P-I1）：**请求期生成**（首次 ?thumb= 请求 200 后落盘 `storage/<集合id>/<记录id>/thumbs_<文件名>/<size>_<文件名>`+.attrs），存量旧图天然覆盖**无需回填**；生成失败自动回落原图（types.d.ts L9849）；⚠️ 合成 PNG 的 thumb 重编码可能比高压缩原图大（测试图形态artifact），真实照片必然更小

38. **PATCH 改密码必须 password+passwordConfirm 配对**（批次13 本地测试重置运营管理员密码踩）：超管持 `/_/` token `PATCH /api/collections/users/records/<id>` 只传 `{"password":"X"}` → **400 `{"passwordConfirm":{"code":"validation_required"}}`**——PB v0.40 对 password 字段的写入校验与注册同款要求配对确认字段，超管身份不豁免。对策：任何 API 改密（users 行、_superusers 行、探针造数重置密码）body 一律 `{"password":"X","passwordConfirm":"X"}` 成对；`/_/` 后台 UI 表单天然双框所以人工操作感知不到，纯 REST 脚本才会踩。

39. **§八.33 饥饿升级形态：内核自重启 + 旧镜像自启 =「部署成功」假象**（2026-10-21 批次12+13 发版实证）：双镜像并行构建（pocketbase+web 同时 build）把 1.7GB 轻量机饿死 ~60 分钟，本次**未自愈而是内核自重启**（恢复后 `uptime`=2min 实证；批次9 是 50 分钟自愈不重启）。重启后 `restart: unless-stopped` 自动拉起**旧镜像**容器——git 已是新代码、pocketbase 新镜像已建成但未 recreate，双端口 200 也全是旧版本在服务。对策：①饥饿恢复后必查三件套 `docker images CreatedSince` + `docker ps` 容器所用镜像 id/创建时间 + `git log`，确认「新代码真在跑」再进闸门；②重跑构建必 **nohup 脱管**（§八.23）——本地 ssh 客户端被会话压缩杀掉也不影响远端构建；③重跑时单镜像+层缓存（pocketbase 全命中、deps CACHED、编译 74s）**4.5 分钟平滑零饥饿**——首跑饿死根因是双镜像并行吃爆内存，非 next build 本身。

40. **生产闸门探针三坑全是旧坑重踩：新脚本动笔前先重读旧文档**（2026-10-21 发版实证）：① `/api/collections/_migrations/records` 超管也 404「Missing collection context」——**§八.29 早已记录 _migrations 不开放 REST**，凭记忆又写一遍；迁移证据改用**集合 schema 元数据断言**（`/api/collections/<name>` 的 fields/indexes——迁移落库效果即 schema 本身）+ 容器日志与迁移执行顺序旁证；② PATCH 写 date 字段 `"2099-01-01 00:00:00"` 回读被 PB 归一化为 `"2099-01-01 00:00:00.000Z"`（补毫秒+Z）——**date 断言禁严格相等**，用 startsWith/解析比较（六连③自我解封假 FAIL，guard 回滚本身正确=isBanned 仍 true+后续 create 400 旁证）；③ CDP 临时脚本漏 `--disable-extensions` → `getAllPromptList` 第三方扩展 content script 噪音**复发**（scripts/README.md 2026-10-18 已白纸黑字记录该坑与对策）——写 CDP 临时脚本**默认带全封闭参数**（干净 profile+--disable-extensions）。

41. **RSC 派生的文件 URL 必须用浏览器可达基址——数据面/消费面分离**（2026-10-21 生产事故实证：论坛/详情页照片全回落红色预设渐变，本机 next dev 正常、批次13 生产闸门三绿全盲区）：症状——生产 `/posts/[id]` HTML 里 `<img src>` 是 `http://pocketbase:8090/api/files/…`，浏览器 `ENOTFOUND` → Cover onError 回落 `COVER_PRESETS[0]` 红渐变（用户主诉「预设的红色图片」）。根因——详情页/首屏是 RSC，`derivePhotoUrl/derivePhotoList/deriveAvatarUrl` 用 `pb().files.getURL()` 派生直链，而 web 容器 `pb()` 基址=`LEMO_PB_SERVER_URL`（容器内网名）——该地址**只对数据面（fetch）有效**，嵌进 HTML 交浏览器必解析失败。闸门盲区三角：本机 dev 两侧地址同为 localhost 永不复现；REST 探针直打公网 IP 不经 RSC；CDP 抽查未断言图片。对策——①pocketbase.ts 加 `pbPublic()`（恒 `apiConfig.pbUrl`=NEXT_PUBLIC_POCKETBASE_URL 构建期内联、服务端/客户端同值；getURL 纯字符串拼接无网络无鉴权，独立实例零副作用），core.ts 三派生函数统一改走——口诀：**拉取走 pb()（数据面）、直链走 pbPublic()（消费面）**；②`remoteAvailable` 探测基址顺手改 `pb().baseUrl`（与数据面同源；此前探测打消费面地址，生产 RSC 全靠容器→公网 IP hairpin 可达侥幸）；③本机复现配方=compose 移位端口（WEB_PORT=3001/PB_PORT=8091 避开 dev server）+ **build arg 必须给 LAN IP**（默认 localhost arg 容器内 RSC 健康探测不可达→恒回落 mock→详情页 404 掩盖真症状；生产 arg=公网 IP 才出真数据）。RED/GREEN 双镜像实证：旧代码 img src=pocketbase:8090 ENOTFOUND；修复后=LAN-IP thumb 640x0 HTTP 200 + CDP naturalWidth=640 + console 0 error。

42. **三查 pocketbase ✗ 的另一半：`docker compose up -d` 不 recreate 服务定义未变的容器**（2026-10-21 热修发版实证）：只改 web 代码的批次，deploy.mjs 重建了双镜像，三查 web ✓ 但 pocketbase ✗（容器仍旧镜像 id、`Up 2 hours`）；重跑 `docker compose up -d pocketbase` 输出 **"Running" 原地不动**——compose v2 的 recreate 触发条件是服务配置 hash 变化，镜像 retag 但 compose.yaml 服务定义一字未改时判「已满足」。对策：三查 ✗ 收口必须 **`docker compose up -d --force-recreate <svc>`**（PB 重启秒级、数据在 volume、迁移/setup 幂等——实证 8s healthy+setup 重放 ✓ 演示账号验证过）；即便该批镜像内容零 diff 也要 recreate 维持三查不变量（run==latest 全绿才收口）。

43. **REST 直造测试行缺「应用层快照字段」= parseRow 静默判 null → 页面 404/列表空**（批次14 CDP 造数 16 连败真凶）：posts/owned_models 的 zod schema 要求一批**只由前端序列化器写入**的快照字段——posts 要 `kind/time/lastReplyTime/authorId/authorName/authorAvatar(json)/tags("[]")/comments("[]")`、owned_models 要 `cover(json)/addedAt/status`；REST 裸建行这些列全是 ""/null → `parseRow` 返 null → `getPostById` 走 notFound（404），列表侧静默空。三个伴生坑：①详情页 URL 认 **legacyId**（§八.15 同族），直造行必须显式写 legacyId；②同 legacyId 重复造数=多行并存，`getFirstListItem` 拿**旧坏行**继续 404（重建前必按 filter 删全部旧行）；③坏行 `authorId=""` 时 demo token DELETE → **404**（deleteRule 属主判定）→ 清理要超管 token。另：FormData 传多文件**同键必须 `fd.append` 多次**——JS 对象字面量 `{photo:a, photo:b}` 键去重只剩后者（静默丢图）。对策：造数脚本按 zod schema 全字段补齐再发，404 先 curl 回读行对照 schema 逐字段排。

44. **Radix Portal 内容里「useRef + useEffect 第二帧读 .current」的条件挂载生产构建实测不落**（批次14 YARL 灯箱空壳根因）：`<div ref={boxRef}/>{open && ready && boxRef.current ? <Yarl portal={{root: boxRef.current}}/> : null}` + `useEffect(()=>setReady(open),[open])` ——理论上 effect 在 commit 后跑、ref 已落，重渲必挂；实测（next start 生产构建）Radix Dialog.Content 经 Portal 异步落 DOM 后，Dialog 开了、div 在 DOM、**YARL 永远不渲**且零异常零 console（CDP fiber 走查 + 编译产物比对双双排除 chunk/模块问题）。对策：**挂载点走 callback ref → state**（`const [box,setBox]=useState(null)` + `<div ref={setBox}/>`，commit 时 setState 必然触发重渲），删掉 ready effect——一处改动后 CDP 收口实跑 26/26 全绿。通用教训：**「渲染期读 ref.current 当条件」是反模式**（React 官方语义 ref 读取不触发重渲，时序全靠运气）；凡「等节点落地再挂 portal/图表/第三方组件」一律 callback ref 持节点进 state。

45. **批次14 收口探针三坑 + 双会话无契约并发实录**（2026-10-21 CDP 26/26 收口实证）：① **YARL 挂载断言选 `.yarl__portal`**——dist 源码核实 Portal `createPortal` 根节点类名=`yarl__portal`(+`_open`)，而 `.yarl__container` **DOM 中不存在**（只是 `--yarl__container_*` CSS 变量前缀）；选错类名时「灯箱已挂载」与「§八.44 空壳」症状完全同款（查询恒 null、零异常），鉴别法=先 dump 挂载点 `innerHTML` 再谈根因，别急着改组件。② **文档级 200 断言必须抓 Network 真实状态码**（`Network.responseReceived` 且 `type==="Document"`）——Next notFound 页文案不含字面 "404"，`body.innerText.includes("404")` 恒假=断言空过；demo 一键登录落地页是 **/me** 不是 /（登录跳转断言按真实目的地写）。③ **杀并发会话会连带其子进程链**：另一会话被终止后 PB(:8090) 一起消失（ECONNREFUSED），而 :3000 上它拉起的 next start 也成孤儿——收口/重启验证前先 netstat 双端口体检+CommandLine 验身份，缺哪个按纪律重拉哪个。④ **并发教义**：两会话未按 PARALLEL.md 契约分工 → 互写对方文件、双跑 CDP、双写 CHANGELOG/LESSONS（文档数字各写各的 19/19 vs 26/26）；对策=无契约并发一经发现立即请用户裁决单点收口，收口方对对方写入**审查采纳不盲覆盖**（本批 Lightbox callback-ref 修复即对方最后写入、审查一致后采纳），文档验证数字一律以**收口实跑**为准并如实标注。

46. **批次14 生产发版探针三坑 + deploy 三查自愈**（2026-10-22 生产闸门 REST 11+1SKIP / CDP 18/18 实跑）：① **详情路由键=legacyId**——`/posts/<id>` 的 id 是应用层 Post.id（序列化器取 row.legacyId，PostItem href 同款语义），探针拿裸 REST row.id 直访必 404 notFound（§八.43① 的生产形态变体重演；鉴别靠 §八.45② Network Document 状态码，别信页面文案）——探针换环境第一反应先确认「路由键是什么」。② **灯箱 CDP 断言两段轮询**：挂载（`.yarl__portal`+`.yarl__slide_image` 元素存在）与加载（`naturalWidth>0`）必须拆两段 pollUntil——单段轮询在原图字节未到时序假阴性 FAIL（console 0 error 可佐证非真 404）。③ **小源 thumb 重编码反超**：客户端压缩后 ≤200KB 的 webp（源宽 1837px/65KB）经 PB 1080x0 档重编码成 167KB 反超原图——「thumb≤原图」带宽断言只对大原图成立，探针对小源诚实 SKIP；backlog 候选=详情档 thumb>原图时回落原图。④ **三查 ✗ 自愈升级**：pocketbase 旧镜像假象二度重演（BuildKit provenance 附件令全 CACHED 构建每次也换镜像 id + compose up -d 判 Running 不 recreate，§八.42 同坑），deploy.mjs 三查 ✗ 分支已改为自动 `--force-recreate`+复核+新容器日志直出，复核仍败才 DEPLOY_EXIT=93——元教训：**坑入档时要把对策一并写进工具提示/逻辑，只写文档会被复读重踩**（旧提示「重跑 up -d」本身就是无效对策的实证）。

47. **JSVM 里"原子计数"有正规通道，别再手写读-改-写**（P0-3 2026-10-22 A/B 实测）：`e.app.db()`（types.d.ts **L6241** `App.db(): dbx.Builder`，注意是 App 上直接挂、**没有 `dao()`**）→ `.newQuery("UPDATE ...")`（L3377）→ `.bind({lid})`（L4798）→ `.execute()`（L4804）。多写要一起提交时用 `e.app.runInTransaction((tx) => …)`（L6480，可安全嵌套，事务内一律用 `tx.xxx()`、`tx.db()` 指向同一 tx），**混用 `e.app.save` + tx 载入的 record 会自己等自己的写锁**。
 - **A/B 数据**（本地 PB + 一次性账号 N=40 并发打同一帖，同一探针分别跑新旧钩子）：旧 `getInt()+1 → save` 三处计数分别只加成功 **8 / 6 / 23** 次（views 655→663、likes 18→24、repliesCount 2→25，**丢 32/34/17**）；新 raw UPDATE **40/40/40 全中零丢**，且删行回调 -1 与封底 0 语义不回归。旧代码的丢更新不是理论风险，是 80% 量级的实测。
 - **COALESCE 不是多余的防御**：NumberField 无 default 选项（迁移 1792700801 头注释），存量行可能是 NULL，而 SQLite 里 `NULL + 1 = NULL` —— 不加兜底一次 NULL 就让该帖计数永久失去增长能力。封底 0 用 `MAX(COALESCE(x,0)-1, 0)`（SQLite 标量 max 双参）。
 - **事务里插唯一索引冲突行是安全的**（补测实证）：`runInTransaction` 内 `tx.save()` 撞 UNIQUE 后 catch 掉再 `return`，事务照常提交、后续 `tx.db()` 语句不受影响——同账号同帖连发 3 次浏览上报得 200/200/200 且第 2、3 次 `deduped:true`。**但这条路径必须单独测**：SQLite 是语句级回滚不是事务级，靠"看起来没问题"推断不出来，而浏览上报是全站最热路径，一旦事务被打毒就是每次重复浏览 500。
 - **raw UPDATE 在 record 钩子里不会自锁**（A/B 探针 40/40 实证）：钩子本身可能跑在请求事务里，`e.app.db()` 在事务中返回的就是同一个 `*dbx.TX`（types.d.ts L6251 注释），不会另开连接去等自己持有的写锁；这也是"混用 `e.app.save` + tx record 才会自等"的反面。
 - **raw UPDATE 的副作用边界**：不触发 record 钩子、不广播 realtime。改之前先 `grep -rn 'subscribe(' src` 确认没有集合订阅者（本项目 realtime 只挂 comments/notifications/users/private_messages，posts 无订阅 → 计数不广播无影响）。
 - **为什么最终不走路 A（删计数字段用 COUNT）**：热帖排序是服务端 `sort=-pinned,-repliesCount,-likes`（批次11 真分页的地基），删列即失去服务端排序、分页语义崩；且 `post_views` 有每日清理 cron（只留 2 天窗口），COUNT 出来的不是历史浏览量。两条加起来说明"路 A 便宜"是错觉——**列留着，把写改成原子**才是这块的正确解。

48. **`users` 没有 `legacyId` 字段——别把"全站键都是 legacyId"推广到它**（2026-10-23 自查纠错。**本条第一版写成"users 是唯一没有 legacyId 的集合"，实测为假，已按下方全量清单改正**）：
 - **全量实测**（逐集合拉 `/api/collections/<name>` 看 fields，18 个业务集合）：**有 legacyId 的 8 个全是"内容/展示型"**——`posts` `comments` `notifications` `orgs` `ad_slots` `owned_models` `virtual_collectibles` `collection_sets`；**没有的 10 个全是"关系/行为/配置型"**——`users` `follows` `user_interactions` `private_messages` `user_blocks` `post_views` `build_sessions` `reports` `sensitive_words` `announcements`。
 - **该记的是分界线不是清单**：legacyId 只服务于"有前端稳定 ID 需求的内容行"（离线先落本机、写穿后 URL 立即稳定）；关系行与行为行本来没有这个语义，它们的键就是 PB 行 id 或业务字段（注意 `user_interactions.postId` 存的是**帖子的 legacyId**，不是行 id）。所以 `getPeerProfile` 用 `collection.getOne(id)` 是**正确读法**；§八.15/§八.46① 那条"路由键与外键都是 legacyId"**只对内容集合成立**，套到 users 上会白写一条 legacyId 查询——症状是**多一条 400**（字段不存在时 PB 报 400 不是 404），功能照旧因为外层 catch 吞掉了。
 - **我是怎么误诊的**：本地从他人主页点「私信」→ 跳 `/messages/u5` → `users/records/u5` 404 → 会话头只剩"私信"两个字 → 判成"legacyId 当行 id 用的既有缺陷"。**真相**：本地库里只有 1 个真实账号（demo/suzaku），`喵匠(u5)` 只活在 `src/lib/mock` 里、**DB 没有行**，404 是"查无此人"的**正确降级**（ChatPane 头注早写明 `peer=null 回落 id 前缀`）。
 - **对策（这条比结论重要）**：本地看到 404/空态，**第一步先确认这个 id 在 DB 里到底有没有行**（`GET /api/collections/<coll>/records?perPage=1` 数总数、或按 handle 查），再谈是不是缺陷——本地是 mock 与远程混跑的混合态，**任何"查不到"都先分诊为 mock 垫底嫌疑**。真要验链路就**建一个真实账号再验**（超管 POST users：`password` 与 `passwordConfirm` **必须成对**，缺一必 400 `validation_required`），本次就是这么把 私信→会话→发送→落库重载 全链路跑绿的（0 条 ≥400）。
 - **降级分支要主动造脏数据才验得到**：把 `user_blocks.blockedId` 指向一个不存在的 id（`zzzzzzzzzzzzzzz`），`/me/blocks` 正确回落成「用户 zzzzzz」+ 头像保持不可点的 `<span aria-hidden>`、零 `/u/` 链接、零 ≥400。**正常夹具永远走不进这条分支**，靠"看起来没坏"是验不到的。
 - **顺带一条 UI 事实**：`/u/[handle]` 与 `/u/[handle]/cabinet` 共用 `DMButton`，后者靠组件自身的 `isSelf` 门控在本人展柜自动隐身，**不需要在 CabinetHeader 里再判 `mode`**。


49. **ro 挂载的配置文件不触发容器 recreate = 无效配置可潜伏数天、首次重启才炸**（2026-11-11 生产事故：重启后 caddy 崩溃循环、全站 000）：`proxy/Caddyfile` 是 `:ro` 挂载，**文件变了 compose 仍判服务无变化不 recreate** → 98f6a6f（11-01）把 `flush_interval -1` 写进 encode 块（**reverse_proxy 专属子指令，encode 从来没有它，任何 caddy 2.x 解析必败**）后，生产 caddy 因自 10-28 没被重建、老进程内存持旧配置继续服务，该行**从未生效**；11-10 deploy 把新文件 pull 上盘、11-11 实例重启强制重解析 → `module not registered: http.encoders.flush_interval` 崩溃循环、边缘全死。伴生事实两条：① 11-01「压缩 -82%」**不是生产实测**（生产当时根本没压缩），与 §9.5 同族假阳性；11-11 修后首测真数字 = 65289→10695 = **-83.6%**；② 对策：**配置类改动必须伴随 recreate 并当场验解析**（`docker logs` 无新错 / `caddy validate`），文件挂载上去不等于"已生效"；**"压缩生效"判据 = 响应头 content-encoding + 两种 Accept-Encoding 的字节对比**，单一数字不信。
50. **§八.33 饥饿的"先等别重启"有时限：单次 --server-build 也能饿 21 小时不自愈**（2026-11-10→11 实证）：旧教义依据批次 7/8/9 的 50–60 分钟自愈；本次**单镜像**服务器构建点火后 ssh banner 超时持续 ~21 小时（ping 活 + HTTP 000 + 控制台报 kcompactd hung task / 云盘 IOPS 受限 / CPU 80% 三件齐 = thrashing 签名），本地轮询进程 ×29 后已退、远端 nohup 构建空转吃机器。对策：① **饥饿超 70 分钟即判构建死亡**，走控制台恢复（VNC 杀构建或重启实例；重启后 `restart: unless-stopped` 先拉旧容器恢复服务）；② 恢复后先查残留构建（`pgrep -af "next build|buildkitd"`）再谈重点火；③ **这台 2C2G 不再跑 --server-build**：发版走镜像外运（本地构建 ~1.7min），本地 Docker 起不来就先解决"谁构建"（起 Docker Desktop / 加实例内存），别把构建压给生产机；④ /tmp 日志随重启消失、本地轮询随会话死——跨会话续接必先手动直探（§八.33③ 延伸）。
51. **外运闸被别会话在途文件挡死时的正解 = 干净 worktree 外运；--server-build 回退是已废路径别再踩**（2026-11-16 五批发版实证）：症状：主工作区有并行会话 3 个在途文件 → 外运闸（镜像必须等于已推送 commit）拒绝 → 我回退 `--server-build`，**违反 §八.50③ 已立「这台 2C2G 不再跑 server-build」**→ 全机饥饿 36min（ping 活、ssh+旧站点全 000，Next build 启动行后日志停摆），用户控制台重启 → 脱管构建被杀、`restart: unless-stopped` 拉旧镜像、发版未完成。根因链：闸只认「工作区干净」不认「已推送 commit 干净」；deploy.mjs 的 `--server-build` flag 与帮助文案仍在，诱导回退废路径（§八.46④ 元教训重演：对策没进工具提示）。对策：① **worktree 外运法**：`git worktree add --detach <盘符目录> <已推送commit>` → 在 worktree 内跑 `node scripts/deploy.mjs --host …`（脚本按 cwd 相对路径解析根）→ 闸三条件（干净/HEAD==origin/Docker）全过、镜像严格等于推送 commit、主工作区在途文件一字不碰；本地构建 1.1min+gzip 过 ssh 10s、服务器只换容器秒级停机；用完 `git worktree remove`。② 本地 Docker 没起先起 Docker Desktop（基础镜像有缓存，DNS 污染不影响离线构建）。③ 待办：deploy.mjs 外运闸错误文案应加 worktree 法指引（本次未改脚本，避免发版后动工具）。④ 饥饿期用户提前重启（<70min）也成立：站点全 000 时恢复服务优先于等构建，重启后按 §八.39 三件套复查再续发版。
51. **PB 的 required number 按 IsZero 判空：首写 0 会被拒 "cannot be blank"**（2026-11-11 M1-h 真库探针实证）：mod_event_days 的 persons/total 开 required 后，钩子首写 `{persons:0,total:0}` 直接校验失败（自增靠后续 SQL COALESCE+1，建行时必然是 0）。对策：**计数列不开 required**，空值兜底放 SQL 自增侧（COALESCE）；text/select 的 required 语义正常不受影响。建表前想不清"首行长什么样"就先别开 required。
52. **REST 探针 POST 不带 Content-Type: application/json = PB 不解析 body**（2026-11-11 同批）：verify-m1 的事件三连首跑全 400「缺少 partId」，钩子与前端都无罪——PB 对无 content-type 的请求体不做 JSON 解析，`e.requestInfo().body` 恒空。对策：探针 call() 的 POST 一律显式 JSON_CT；排查"钩子读不到 body"先抓请求头再读钩子。
53. **caddy v2.4.6 主域 `encode` 会吞 SSE：>512B 起压后整条流憋到响应结束才吐**（2026-12-01 agent 批 C 前置实测，生产同版镜像一次性容器）：症状=流式回答变「空白几十秒后整段出现」；根因=encode 起压阈值 512B + 2.4.6 压缩写入器不按 SSE 事件 flush（gzip/zstd 双口径复现）；**<512B 小样走 identity 直通=假阴性陷阱**，探针必须带超阈值大流腿。对策=主域块 `@notAgentSSE not path /api/agent/*` + `encode @notAgentSSE zstd gzip`（SSE 绕压缩、普通内容保留压缩），同版容器实测逐条 ~300ms 到达；v2.11.9 已修但升级公网入口不搭功能批车。**发版闸门：生产主域 `curl -N` 端到端复查逐条到达**（本地同版实测不替代生产腿）。伴生：JSVM 全局绑定带 `$` 前缀（`$os.getenv`/`$security.randomString`，裸名 ReferenceError）；事务内查询走 `tx.db().newQuery`（tx 本身无 newQuery）；`Query.one()` 要 NullStringMap，求和改 `findRecordsByFilter`+JS 累加更省事（agent.pb.js 三处实测踩齐）。

54. **业务限流必须数「独立原子计数表」，不能数可删除的业务记录**（R-12 复审 2026-12-07 实证）：
   - 症状（缺陷本体）：评论/私信/关注/举报额度用 `findRecordsByFilter("comments","authorId=… && created>=…").length` 判定——用户删自己的评论、管理员清举报行后计数瞬间归零 →「删了再发」无限绕过；且「先查后写」在并发下没有占位语义。
   - 对策：迁移建 `rate_counters(bucket,windowStart,count)` + `UNIQUE(bucket,windowStart)`（规则全 null，仅服务端写），判定 = 单条 `INSERT … ON CONFLICT(bucket,windowStart) DO UPDATE SET count=count+1 WHERE count < {:limit}`；`rowsAffected()===0` 超额 429、SQL 异常 503（失败关闭）。SQLite 写语句串行化 ⇒ 实测 **40 并发同一账号发评论成功恰好 10**（200=10 / 429=30 / 零 5xx）。
   - 固定窗口 `windowStart=floor(now/window)*window`（服务端算、定长 UTC、不接受客户端输入）；窗口长度只允许显式 `LEMO_LIMIT_WINDOW_SCALE` 测试缩放（deploy-checks 拒绝生产设置）；行由每日 cron 清 3 天前窗口。
   - 举报目标级「同一目标 24h 第 21 条」会误伤第 21 个**新**举报人 → 目标桶改为**按举报人去重 + 只记账不拦截**（同人同目标重复仍交唯一索引 400/幂等），硬闸只留账号级 10/日；实测 21 个不同举报人 21/21 成功并放行第 21 个。
   - ⚠️ 在限流 `try` 里调 `e.next()` 会把下游「唯一索引 400」被本层 catch 误包装成 503——`e.next()` 必须留在 try 之外（本轮实测踩到）。
   - ⚠️ 离线 harness 缺 `$apis` 时 `follows.pb.js` **整文件加载即 ReferenceError**，`expect(...).toThrow()` 的旧关注限流用例因此**假绿**（三个用例实际从未走到断言）→ 补 `$apis.requireAuth` stub 后才真断言；「整文件加载型」假绿先查 harness 全局。

### 帖子生命周期状态机（2026-10-23 批次：回收站 30 天 / 退回草稿箱 / 重发待审）

 - **给已有集合加"状态列 + 收窄读规则"必须按这个顺序，反了就是全站内容瞬间不可见**：SelectField 缺省读回**空串**，若先把 `listRule/viewRule` 从 `""`（全公开）改成 `status='published' || …`，存量行 status 为空 → 一律不匹配 → **所有内容对所有人消失**。正确顺序：① 加列+索引并 `app.save`（此时规则仍公开，可见性不变）→ ② raw SQL `UPDATE … SET status='published' WHERE status IS NULL OR status=''` 回填 → ③ **自检**：`findRecordsByFilter(coll, "status = ''", "", 1, 0)` 仍有行就 `throw` 中止迁移（宁可迁移失败让容器起不来，不可静默上线一个空站）→ ④ 才重新 `findCollectionByNameOrId` 取集合改规则并 save（**别复用已 save 过的实例**）。这样任何一步中断，最坏状态都是"列已加、规则仍公开"= 良性。
 - **规则收窄了，应用层过滤一个都不能少**：`listRule` 里的 `authorId = @request.auth.id` 分支让本人能读自己的非公开行 → 已登录用户客户端查询会把**自己的**草稿/回收站帖混进公开列表。PB 规则管"能不能读"，`src/lib/api/*.ts` 的 filter 管"该不该出现在这个列表"，**两层缺一不可**（本批六个公开查询 + admin 列表 + 概览计数全部显式加 `status='published'`；`getPostTrend` 刻意不加，因为它量的是"当日新增发帖行为"，加了会让历史柱子随后续处置回缩）。
 - **新建行必须显式写状态列**：序列化白名单刻意不含 status（防作者编辑回写把 draft 改回 published 跳过复审，pinned/essence 同款"结构性免疫"教义），代价是 create 缺值 → 空串行对所有人不可见 = **发出去就石沉大海**。故拆 `serializeNewPost = serializePost + status:'published'`，**所有 create 站点都要换**（含 `core.migrateAndPull` 的一次性回写，最容易漏）。本地实测坐实：缺 status 建行 → `status=""` 且不进 published 列表。
 - **改状态机的越权面挂在既有 R6 回滚块上，别新开注册**：`moderation.pb.js` 已注册 `onRecordUpdateRequest×posts`，四铁律下同 (event, collection) 只能一个 → 只能扩既有 handler。放行"作者重发"要在回滚里挖**一个**例外（`origStatus==='draft' && newStatus==='pending' && 本人`），其余转移全还原；`removedAt`/`modNote` 无条件还原。改值续行回滚的语义是"请求 **200** 但值被改回原样"，前端不必区分错误形状——**验证时必须读回服务器实际值**，只看 HTTP 200 会误判成越权成功（本批四连测就是这么设计的）。
 - **`onRecordAfterUpdateSuccess` 此前全仓未注册** → 生命周期通知可独立成 `lifecycle.pb.js`，不违四铁律。通知发在**服务端状态转移成功后**而不是前端调用后（前端发 = 漏发得了）；`notifications.kind` 建表时就有 `"system"` 值、`schemas.ts` 枚举与 📢 图标也已就绪 → **加一类系统通知的前端成本是零**，别以为要改前端。通知行由 `e.app.save` 直写，绕开 `createRule=null`（仅超管），与 notifier 同款权限路径。
 - **cron 里的日期比较放 JS 侧，别写进 PB filter**：`Date.parse(r.getString("removedAt"))` 比在 filter 里拼日期字面量稳（格式不确定性 > 那点性能）；先用 `findRecordsByFilter` 按 status 把行数收窄再 JS 比较。解析不出时间戳的行**跳过不删**——宁可留一行等人工，不可误删无时间戳的内容；UI 侧对应显示「未记时（不会自动删除）」而不是"剩 0 天"，**界面必须与 cron 的真实行为一致**。cron 时间要与既有任务错开（备份 17 3、post_views 清理 17 3 → 回收站清理用 41 3）。
 - **本地起一个独立 PB 验迁移，别拿生产当试验场**：`PB_PORT=8091 docker compose up -d --build pocketbase` 即可（compose 本机默认值齐全：超管 `admin@lemo.local`、SMTP 空即跳过），迁移与钩子在容器启动时自动跑，日志里直接看 `[migrate …] 就绪`。之后用超管 token 建管理员号 + 用演示账号当普通作者，两个身份就能把状态机与越权回滚全跑一遍（本批 34 项断言）。**顺带发现**：compose 的 `BACKUP_CRON: ${BACKUP_CRON:-"17 3 * * *"}` 默认值**带字面双引号** → 本地无 `.env` 时 setup.mjs 收到含引号的串 → PB 报 `validation_invalid_cron`、设置注入整段失败；生产 `.env` 显式赋值不带引号故一直正常，**只影响本地/新环境首启**。

### json 数组列（posts.tags）的过滤语义三连（2026-10-23 分类筛选批，探针实证）

背景：要做「按分类筛选帖子」，分类落在 json 数组列 `tags` 上。仓里旧注释明写「PB json 列 `~` 语义未探针实证，不猜，明示降级」（`getPostsPaged` 头注，批次11 把 tags 维度从服务端关键词搜索里摘掉就是这个原因）。**本批把探针补上了，结论与当时的猜测不同**：

- **`tags="机甲"` → 0 命中。** json 列上的 `=` 比的是**整列 json 值**，不是数组元素 → **`=` 不能用来做元素匹配**（这条最反直觉，看着最像"精确匹配"的写法其实什么都匹配不到，且不报错、只返回空集 = 静默假阴性）。
- **`tags~"机甲"` → 把「机甲娘」一起吃掉**（LIKE 子串）。前缀吞并是真风险，不是理论担忧：本批的两个分类名「机娘/机甲」与常见标签「机甲娘」正好构成前缀对。
- **`tags~'"机甲"'`（LIKE 模式里带上 JSON 序列化出来的那对双引号）→ 元素级精确匹配**。原理：json 存的是 `["机甲","涂装"]`，模式 `"机甲"` 要求值的两侧都是引号，`"机甲娘"` 里 甲 后面是 娘 不是引号 → 天然不命中。
- **仓内 `q()` 生成的转义形与单引号形实测完全等价**：`q('"机甲"')` → `tags~"\"机甲\""`，与 `tags~'"机甲"'` 同 total、同命中集 → **实现走 `q()`**（既有转义/注入防护路径），不要手写引号拼接。
- **通配符不泄漏**：把 `%`、`_` 当值传进去都是 **0 命中**（不是全集）→ PB 对 json 列的 `~` 不吃裸通配符。仍**不要**把用户输入拼进 filter：分类值一律从 `config.postCategories` 白名单按 key 查表取，未知 key = 不筛。
- **空串安全**：`tags~'""'` → 0 命中，不会退化成"匹配所有行"。
- 与 `status='published' && isAd!=true`、`featured=true`、`board=`、`sort`、`page/perPage` 组合全部正常，`totalItems` 与分页页码正确（2 条命中 perPage=1 → page1/page2 各 1 条）。

**工程化对策（可复用范式）**：
- 分类 = config 白名单：`{ key, label, tags: string[] }`，**tags 是别名数组不是单值**。api 层 `categoryFilter(key)` 查表拼 `(tags~q('"a"') || tags~q('"b"'))`；客户端等价 `matchCategory(post,key)` 用 `includes` 精确比对。**两条路径必须同语义**——离线回落与联网真分页看到的集合不一致，是最难自查的一类缺陷。
- **别名机制不是过度设计**：作者最可能打的写法是「机甲娘」，只做单值精确匹配时最常见的写法两个分类都不命中，筛选看着像坏了。**写入端只落规范值（别名表第一项），读取端宽容全部别名** → 将来改别名表不用回改历史数据。
- 系统加的分类标签**不该占作者的话题预算**：`extractTags` 的 5 个上限是给作者的，合并时把上限放宽一格（5 → 6），否则正文打满 5 个 `#话题` 时第 5 个被静默挤掉（本批实测 `["机娘","话题一"…"话题五"]` 6 个全留）。

---

*创建于 2026-10-19（v0.3.0 展柜增强迭代的完整踩坑复盘）。首版条目来源：状态四值化 + 搜索 + 排序 + 入手价格全链路开发实录。§八为后端构建（批次1-3）追加。*
### 中国大陆服务器调 Cloudflare siteverify 全灭：Node happy-eyeballs 的 250ms 判死线（2026-10-24 生产实锤）

症状：注册页人机验证控件显示「✓ 已通过」，点「注册」却弹「请先完成人机验证」，注册进不去。真根因**不在前端也不在 CF 密钥**——

- 生产容器日志：`TypeError: fetch failed … [cause]: [AggregateError: ] { code: 'ETIMEDOUT' }`，栈指向 `/api/turnstile/verify`。路由里那句 `await fetch(CF_VERIFY_URL)` 没包 try/catch，**抛错 = Next 500 = 前端 `!v.ok` = 那句骗人的文案**（服务端故障被说成用户没解题）。
- 容器内实测：`challenges.cloudflare.com` 解析出 A（104.18.94.41 / 104.18.95.41）与 AAAA 各两条；**裸 TCP 到 IPv4:443 通，耗时 261–307ms**；到 IPv6 恒 `ENETUNREACH`（容器无 v6 出口）。而 Node 的 `net.getDefaultAutoSelectFamilyAttemptTimeout()` 默认 **250ms** —— 北京→CF 的握手刚好压线，于是每个地址都在 250ms 被判死、换下一个、四个全灭。
- **A/B 定量**（同一容器、同一 dummy secret，各跑 12 次）：默认 250ms → **12/12 `ETIMEDOUT`（每次 ~510ms）**；`setDefaultAutoSelectFamilyAttemptTimeout(2000)` → **0/12 失败（HTTP 400 invalid-input-secret 之外的正常响应，~330ms）**。修法就一行模块级调用，写在 route.ts 顶部并注上这组数字。
- **误判成本极高的形态区分**（这次靠它一次到位）：密钥配错 → CF 回 `invalid-input-secret`；token 过期/复用 → `already-seen-response`；链路不通 → fetch 直接抛。三者在前端若是同一条文案，就只能靠猜。→ **路由现在把 `error-codes` 只 `console.warn` 进服务端日志、不进响应体**，探针时一眼定位。
- **验证纪律**：`curl` 在宿主机通 ≠ 容器内通（宿主机 curl 拿 405 只证明"宿主可达"，容器内 Node 全灭）。宿主机 → 容器要**分别验**，且 Node 侧必须用**真 runtime**（`docker exec -i <c> node` 喂脚本，不是宿主 node）。
- **改全局网络默认值之后用「数地址条数」划影响面**（别凭感觉说"应该不影响别的路径"）：容器内 `dns.resolve(host,'A')` 与 `dns.resolve(host,'AAAA')` 各解析一遍——**只有 A 与 AAAA 同时非空的域名才会走到 happy-eyeballs 的换地址窗口**，单地址（本项目 `pocketbase` 实测 A=1 / AAAA=ENODATA）根本不经过这条线。本项目全部双地址出站只有 CF siteverify 一处 → 放宽判死线对 RSC 拉数据的热路径零影响，这条实测才是"会不会变卡"的答案，不是推理。

### Turnstile 的 token 是**一次性**的：注册失败后原样重交必然卡在「请先完成人机验证」（2026-10-24）

siteverify 校验过一次（无论 success 与否）之后，同一个 token 再打第二次 → CF 回 `already-seen-response` → 403。落到注册表单上的用户可见症状与上一个坑**一字不差**：控件上还挂着「✓ 已通过」，点注册却弹「请先完成人机验证」，而且**怎么点都出不去**——因为控件自己不会重新出题。

典型触发链：句柄撞车（「该句柄已被占用」）→ 用户改句柄再点 → 死。

- **对策（结构性，不是补丁）**：把"发一次 /verify"等同于"这只 token 已废"，**发完立刻重挂控件**（`Turnstile` 加 `resetKey` prop，父组件自增；React `key` 变化 → 卸载重挂 → CF 重新出题 → `onSuccess` 带回新 token）。同时把 token state 清成 `""`，防止"新题还没出、用户已二连点"时把死 token 再发一次（宁可回 400 让人等一下，也别让 CF 记一次复用）。
- **本地测不出来**：CF 的**公开测试 sitekey** `1x00000000000000000000AA` + 测试 secret `1x0000000000000000000000000000000AA` 是"永远通过"，怎么复用都 200 → 本地只能验"重挂发生没有"（比对两次 `input[name=cf-turnstile-response]` 的 **widget id**），验不了"复用被 CF 拒"。测试密钥不含任何凭据，可以进对话、进脚本、进 commit message；**生产真密钥一律不进对话**（本次核对配的是真 sitekey/secret，判"secret 配错还是链路不通"的那发探针是在服务器上 `awk` 出来直接喂 curl、只回显 error-codes，值不过网络也不过对话）。

### pb_hooks 职责总表（CLAUDE.md 红线5 瘦身的详情落点，2026-10-24）

红线5 曾把批次4→13 的钩子扩职史内联成几千字单条目，违背它自己"红线=短摘要、细节进 LESSONS"的设计——本条是那段的**唯一详情落点**（红线5 只留不变量+指针）。**动任何钩子前按此表定位职责归属与事件占用**：

**八脚本 × 注册面（铁律②：同 (事件,集合tag) 全仓仅一个注册生效）**

| 脚本 | 注册面 | 职责（按批次累积） |
|---|---|---|
| interactions.pb.js | Create/Delete AfterSuccess × user_interactions | 批次4：点赞/收藏 posts.likes ±1（P0-3 起原子 SQL，MAX 封底 0）+ 通知聚合去重 + 取消互动撤回通知 |
| notifier.pb.js | Create/Delete AfterSuccess × comments、Create/Delete AfterSuccess × follows | 批次4 评论/关注通知；批次9 楼层化——顶帖计数先行独立于通知成败（app.save 只走 After 系不触发 Request 系，与 moderation 零互踩）、删楼层级联=遍历子行 app.delete 重入各自撤回减数、lastReplyTime 不回退、通知前缀 `srv_<行id>` 供精确撤回、@提及 `_m<handle>` 后缀行（≤5、邮箱局部串排除） |
| counters.pb.js | routerAdd POST /api/lemo/posts/view + cron post_views_cleanup(17 3) | 批次4 浏览计数（批次5⑥ 放开匿名）；批次5 post_views 每日清理（只留 2 天窗口）；P0-3 去重行+计数同事务（runInTransaction + raw UPDATE） |
| moderation.pb.js | Create Request × posts/comments/private_messages、Update Request × posts/comments | 批次6 敏感词硬拦截（title+excerpt+tags / text，toLowerCase 子串）；批次11 敏感词之外 +posts 特权/计数五字段守卫（pinned/essence/likes/views/repliesCount：create 压默认值、update `record.original()` 改值续行静默回滚，admin 判定 e.auth.getBool 实时读 DB=updateRule 放宽 ADMIN 分支的对偶兜底）+生命周期三列守卫（removedAt/modNote 无条件还原；status 只放行作者 draft→pending 一个转移）；批次12 +private_messages 私信拦截（**拉黑双向校验先于敏感词**，文案区分「对方拒收」/「你已将对方加入黑名单」，仅 CreateRequest——私信不可编辑；**PB 给 BadRequestError message 自动补尾点，匹配一律 includes**，§八.36）；批次13 +封禁写拦截（isBanned 未到期 create 一律 400「账号已被封禁」——PB JWT 无状态、authRule 只拦登录/refresh，旧 token API 直写洞的数据面兜底，与前端 BanKickListener realtime 踢出成对偶；判定在分支链**最前**，bannedUntil UTC 字符串字典序到期自动放行，isAdmin/超管豁免，update 不加=backlog） |
| guard.pb.js | Create/Update Request × users | 批次7 特权字段守卫（改值续行静默回滚）；批次10 三职责——特权守卫之外 +handle 纳入 update 回滚集（D4 不可改，除超管外**含管理员**一律回滚）+name/bio 敏感词**改值才查**（超管/isAdmin 豁免，存量违规词不阻塞无关编辑；头注释「无拒绝分支」已改写为有一个拒绝分支） |
| agent-citations.pb.js | Create/Update Request × agent_messages + RecordEnrich × agent_messages | P2-E / R1–R2（2026-12-10）：citations 是服务端可信来源元数据。create/update handler **各自内联**凭证核验（禁止引用顶层 helper），无内部凭证时清空；清除失败抛 ApiError 拒绝写入；可信写入用 `bindBody + DynamicModel(nullArray)` 取 hidden 字段。schema 层 `hidden: true`，只有超管或"本人 + 内部凭证"在 Enrich 时 `unhide("citations")`；浏览器直读拿不到原始引用。本地 `LEMO_INTERNAL_ALLOW_OPEN=1` 只是开发便利，**不具防伪造能力**，生产必须禁用 |
| messages.pb.js | routerAdd ×3：POST /api/lemo/messages/read、POST /api/lemo/messages/hide、GET /api/lemo/admin/message-context | 批次12 私信三数据路由（updateRule=null 的受限写全走服务端按 e.auth 角色结构性保证）：read 结构性只动"我是接收方"的行；hide 单侧软删、isAdmin/超管双端软删留审计痕；admin 读私信**必须存在关联举报行**=审计闸门 404，操作员不能凭权窥私 |
| lifecycle.pb.js | Update AfterSuccess × posts + cron removed_posts_purge(41 3) | 帖子生命周期（迁移 1793132800 配套，2026-10-23）：状态转移通知作者（kind="system"，legacyId=`srv_<行id>_<时间戳>`）；回收站 30 天到期硬删（removedAt 不可解析跳过不删） |
| modparts.pb.js | Create/Update Request × mod_parts；Create/Update/Delete Request × mod_part_kits；**Create/Delete AfterSuccess × mod_parts** | M1-b（迁移 1793770001 配套，2026-11-04）**authorId 的服务端真相**：createRule 放宽成「任意登录用户」后，authorId 只是客户端可自带的 text 字段——**规则只决定谁能写，不决定他声称自己是谁**，缺这层等于开放冒名投稿。create 非超管一律盖成 `@request.auth.id`；update 非超管一律回滚成 `original()` 值（改值续行不报错，与 guard handle 同款：连 isAdmin 也回滚，超管是唯一身份重建逃生口）。M1-c **glbKey 前缀守卫**：非超管的键必须落在 `mod-parts/<本人uid>/` 下，越界 400 拒绝（拒绝分支 throw 不 next=§八.20 例外；前缀字面量与 config.ts `modGlbConfig.keyPrefix` 两处同步）。M1-e **mod_part_kits 父行归属**：该表无 authorId，create/update/delete 一律查 partId 指向的 mod_parts 是否归本人（update 新旧两个 partId 都查）。**M1 审查（2026-11-07）+两条 After 系**：① **建行即入队**——`upload_jobs.createRule=null` 意味着浏览器建不了任务行、worker 只 PATCH 不 CREATE，没人入队整条加工链就是死的；落点 `onRecordAfterCreateSuccess` 用 `e.app.save` 直写绕规则（lifecycle.pb.js:50 先例），只给「mod-parts/ 前缀 + 有主」的键入队；② **删行级联清 mod_part_kits 但保留 upload_jobs**（后者是 PLAN §6 转化率分母，删父行抹掉"传了又撤稿"这段供给数据）。Request 系无拒绝分支恒 finally next；After 系失败只记日志不上抛（主写入已成功，副作用失败不能让用户的内容凭空消失） |

（Request 系钩子的拒绝分支 throw 不 next=铁律④唯一例外，§八.20；终端路由 handler return e.json 无需 next。）

**集合账本**：**23 个业务 base 集合 + users 认证集合**（2026-11-04 实测 `/api/collections` 全量点数，别再凭记忆写这个数：批次5 +orgs/ad_slots/post_views、批次6 +reports/sensitive_words、批次7 +announcements、批次12 +private_messages/user_blocks、批次13 +user_prefs、M0-a +kits/mod_parts/mod_part_kits/shops、M1-a +upload_jobs；表内另有 PB 内建 `_mfas/_otps/_externalAuths/_authOrigins` 四个 base 集合**不计入业务数**，auth 侧 `_superusers` 也不算）。setup.mjs 的 REQUIRED_COLLECTIONS 校验清单保持 **14** = 发版日志闸门文案「✓ 14 个业务集合齐备」**不动**（新增集合时不改此数，除非同步改 deploy.mjs 文案）。

**setup.mjs 职责边界**：演示账号 + 种子归属收敛（CMS 内容种子本体在迁移 1792528003；fresh 环境迁移先于账号执行 → u1 归属暂存、setup 第 4 步 PATCH 收敛到 demo 真实 id）+ 运营管理员标记。**禁止再建集合**（红线5）。

**通知聚合语义**：like/fav 按 (ownerId,kind,actorId,postId) 四元组、follow 按 (ownerId,kind,actorId) 三元组聚合去重（命中刷新既有行不新建）；**评论不聚合**（每条文本独立，legacyId=`srv_<评论id>` 前缀匹配精确撤回，提及行再拼 `_m<handle>`）。

**提权探针六连**（改 users 写规则或 guard.pb.js 必跑；前五连=§八.26–28）：
1. 普通用户自提 isAdmin → 静默回滚（读回 false）
2. 注册请求自带特权字段 → 压制默认值（false/空）
3. 自我解封（PATCH isBanned）→ 回滚
4. 普通 token PATCH official → 回读 false
5. guest 拉敏感词表 → 200-空（词表不泄露）
6. 批次10 三步：敏感词改值才查（改 bio 命中 400 / 不改 bio 不拦）+ handle 回滚普通与 admin 双探针 + 注册违规名 400

**机器闸门（本批新增，2026-10-24）**：上述可离线断言的契约——拒绝分支 throw 不 next、特权/生命周期字段回滚集、封禁/拉黑判定与文案、计数原子 SQL 形状（COALESCE/MAX、无 JS 读改写）、finally 续链、私信路由鉴权与审计闸门——已固化为 `npm test`（`tests/hooks/` JSVM mock harness + `tests/forms/` 表单契约；harness 读真实 .pb.js 源文件在 vm 里注入 mock 运行，**不是复制品**）。跑不动的真 DB 行为、realtime 广播、探针六连仍走 CDP/REST 探针——**测试过了 ≠ 探针免跑**，两层覆盖不同的失败面。

### 测试基建两坑（2026-10-24 薄测试层落地时踩，症状都是"整文件 0 测试挂载失败"）

- **块注释里写 `onRecord*/routerAdd` 这种 API 罗列，`*/` 会当场闭合注释**：`_harness.ts` 头注第 6 行的 `onRecord*/routerAdd/cronAdd` 把 `/** … */` 提前终止，余下注释文本变成代码 → oxc `[PARSE_ERROR] Unexpected token` 指向**下一行**的中文注释，报错位置与真凶隔一行、且错误行本身看不出问题（7 个引用 harness 的测试文件整批 0 test）。对策：注释里列举 API 一律用空格分隔（`onRecord 系 / routerAdd`），出现 `xxx*/` 排版先怀疑注释闭合。
- **vitest 配置在无 `"type": "module"` 的 CJS 项目里用 `.ts` 会告警**（`ESM syntax in a file loaded as CommonJS`，未来 vitest 原生 configLoader 会不兼容）：配置文件命名 `vitest.config.mts` 即强制 ESM 加载，警告消失且行为不变。
- 顺带一条测试设计经验：**同文件注册同名事件（notifier 的 Create×comments 与 ×follows）时，测试的 handler 查找必须带 tag 消歧**——只按事件名取会拿到第一个注册，follows 测试全程在调 comments handler，失败症状是"断言对不上"而不是"调错了人"，极易误诊为 fixture 问题。

### 探针口径：auth-with-password 的字段是 identity，不是 email（2026-10-25 生产闸门踩，假阴性经典）

- **症状**：SMTP 闭环闸门的「未验证登录应 403」实测 **400**，body 是 `identity: validation_required Cannot be blank`——探针图省事复用了注册 JSON（字段 `email/password/...`）当登录体，而 auth-with-password 要的是 **`identity`** 键
- **根因**：注册与登录走不同字段名；PB 对缺 identity 直接 400 校验错，根本没走到 authRule——**测了个寂寞，还差点误判生产回归**
- **对策**：登录探针体固定 `{"identity":"<email>","password":"…"}`；判据：**403 才证明 authRule（verified=true）真的拦了**，400 只是请求没成形——看到 400 先查字段名再怀疑服务端。同族提醒：探针脚本把注册体当登录体复用前，过一遍字段交集

### 上域名反代三坑：`/api/*` 前缀被 Next 自己占了、trustedProxy 形状已变、新目录会踢掉层缓存（2026-10-28 阶段2 落地时静态核查发现，前两条尚未上线实证）

- **① 同域路径分流与自家 `/api/` 撞车（改代码前先 grep 路由树，别照旧文档抄）**：DEPLOY.md §9 的旧预告写的是 `handle /api/* → pocketbase:8090`，而仓里 [src/app/api/turnstile/verify/route.ts](../src/app/api/turnstile/verify/route.ts) 是 Next 的 App Router 路由——按那条写法，**注册时的人机验证请求会被转给 PocketBase**，注册当场死。最阴的是症状：前端按状态码分叉，打到 PB 拿 404/401 会显示成「请先完成人机验证」，把人的排查方向带去查 Turnstile 而不是查反代。定稿改成**子域名分流**（主域 → web、`api.` → pocketbase），主域下不再有路径规则；`NEXT_PUBLIC_POCKETBASE_URL` 指 `https://api.<域名>`，浏览器跨源 fetch 不受影响（PB 默认放开 CORS、鉴权走 localStorage 里的 Bearer token 不用 cookie）。**通用教义：反代分流规则是「代码里的路由树」的下游，改分流前先列一遍 `src/app/api/**`。**
- **② PB 0.40 的 `settings.trustedProxy` 不是 CIDR 字符串了**：文档旧表述「开启 trustedProxy」沿用早期版本形态。`backend/pb_data/types.d.ts` L13817 + L14046 实测形状是 `{ headers: string[], useLeftmostIP: boolean }`。已改成 setup.mjs 步骤5 按 `TRUSTED_PROXY_HEADERS`（逗号分隔，空=跳过注入）注入，**`useLeftmostIP` 写死 `false`**——Caddy 在 `X-Forwarded-For` 末尾追加它看到的对端，取最右端才是真实访客，取最左端等于信任客户端自填的头。伴生安全账：**开了头信任就必须收掉 8090 公网直连**，否则访客绕过反代直接自填 XFF，匿名浏览去重键（帖+日+IP）想怎么伪造都行。
- **③ 新建顶层目录 = 一次性踢掉 web 镜像层缓存，除非同步进 `.dockerignore`**：web 镜像 Dockerfile 是 `COPY . .`，根 `.dockerignore` 里 `docs/` `scripts/` 被特意排除就是为了让纯文档批次回到层缓存分钟级（§1.8）。新建的 `proxy/`（Caddyfile 由 compose 以宿主目录 bind mount 进容器，本来就不该进镜像）**必须同样列一行**，漏写的症状不是报错而是「改一行反代配置 → 下次发版多花二十来分钟」，静默且容易归因错。
- **配套的两条非坑事实**：caddy 服务用 compose **`profiles: ["proxy"]`** 门控，生产启用 = 服务器 `.env` 里 `COMPOSE_PROFILES=proxy`（compose 自动读同目录 .env，deploy.mjs 零改动；不带该值时 `docker compose config` 里 caddy 出现 0 次，本机开发形态不变，已实测）；域名值走 `{$LEMO_DOMAIN}` 文本占位注入 Caddyfile，**两个域名变量缺一即展开成空站点地址，caddy 容器启动即退出**——`up -d` 之后要单独看一眼 `compose ps caddy`，它不在 deploy.mjs 的三查循环里（那个循环只 `for svc in pocketbase web`）。
- **④ 上线实跑补一条：LE 签发会卡在"出境"这一步，配置没错**（2026-10-28 切换当晚实测）：`http-01` challenge 应答全部成功（日志 `validations succeeded; finalizing order`，反证 80 端口对外可达 + Caddyfile 分流正确），但服务器**出站**访问 `acme-v02.api.letsencrypt.org` 反复 `TLS handshake timeout` / `http2: timeout awaiting response headers`，finalize 与下载证书链就是拿不到 → 症状"解析对、80 通、https 无证书"，与配置错长得一模一样。`docker compose restart caddy` 催一轮立刻签成（Caddy 本会每 60s 自动重试、最长 30 天，所以多数时候等得起；催只是省时间）。**别去修 ZeroSSL 那条备援**——日志里 `HTTP 422: caddy_legacy_user_removed (code 2977)` 是 ZeroSSL 停掉了给 Caddy 的 legacy EAB，属外部事实不是本地错，实际只有 LE 一条路。同场教训：**切换类批次要留"证书还没下来时旧入口仍可用"的退路**——本批 `NEXT_PUBLIC_POCKETBASE_URL` 已内联成 `https://api.lemo67.com`，证书没下来的那两分钟里浏览器侧接口与图片直链全 TLS 失败，SSR 页面照常渲染掩盖了故障（与 §八.41「兜底把故障盖住」同型）。


### compose 的 `${VAR:-"带引号的默认值"}` 会把引号原样传进应用层（2026-11-04 容器日志抓到，既有缺陷未修）

`docker-compose.yml` 里 `BACKUP_CRON: ${BACKUP_CRON:-"17 3 * * *"}` —— 回落值里那对双引号**不是 YAML 语法、是值的一部分**，容器收到的就是 `"17 3 * * *"`（含引号），setup.mjs 原样塞进 PB 的 `backups.cron` → `Strconv.Atoi: parsing "\"17\": invalid syntax"` → **PB 原生自动备份设置注入 400**，日志里是一行 `✗ 设置注入失败`。生产 .env 显式给了无引号值所以线上没事，**本地这条一直在静默失败**（PB 原生备份没配上，rclone sidecar 那条不受影响，所以从没被发现）。

- **判据**：compose 插值的回落值**不要写引号**（`:-17 3 * * *` 直接裸写；YAML 里以字母/数字开头的标量含空格与 `*` 是安全的，只有以 `*`、`&`、`[`、`{`、`#` 等开头才需要引号）。
- **推论**：任何"本地没配、靠回落值"的 env，都要看一眼**应用层实际收到的字符串**，别假设它和 YAML 里写的一样。

### 本机有两个 PocketBase 库：`npm run pb:serve` 用 `backend/pb_data`，compose 用**命名卷**（2026-11-04 M1 验证实证）

`docker-compose.yml` 尾部 `volumes: pb_data:` 是**命名卷**，不是 `./backend/pb_data` bind mount。后果：`npm run pb:migrate` / `pocketbase.exe serve` 读写的是仓库里那个 `backend/pb_data`，**容器栈的库一根手指都没碰**——我在本地跑完迁移、看到索引和字段全建出来，就差点说出"本地已验过"，而容器库要到下次 `docker compose build pocketbase && up` 才应用。两条纪律：

1. **报"本地验过"必须点名是哪一库**（`pb:serve` 库 / compose 卷库 / 生产库），三者 schema 可以不同步；迁移类断言的最低口径 = 「在**顺序应用了这批迁移文件**的一个库上验过」，与它是哪个库无关，但不能冒充"容器栈已生效"。
2. 不依赖 Docker 时，`backend/pocketbase.exe`（`npm run pb:serve` / `pb:migrate`）是**最快的真 PB**：同版本、同迁移文件、同钩子，schema 与规则探针全能跑，只有 UI 端到端需要容器栈 + Next。

同批一条探针口径：**PB 对"按规则不可见"的行做 PATCH/DELETE 返回 404，不是 403**（`Record not found`）。这是红线10「400/404 一并当拒绝处理」的另一半——写越权探针时把 403 当唯一合格答案会造出假 FAIL（本轮 17 连里就这么假失败过一条，代码本身是对的）。

### select 值表落后于写入代码 = 首跑必 400 的潜雷：swept 写了四天没在值表里（2026-11-15 STL 批顺带实锤）

- **症状**：加 "skipped" 值时顺手核对，发现 worker sweep 自 11-11 上线起就 `setStage(id,"swept")`，而建表迁移 1793770000 的 stage 值表只有 download/optimize/upload/verify——**PATCH 会被 PB 判 400，sweep 首跑即炸**；生产没炸只因还没跑到有 stale 行的那一天（潜雷未爆 ≠ 雷不存在）。
- **根因族**：select 值表是 schema 真相（迁移里），写入方是应用代码（worker/钩子），**两侧没有编译期耦合**——加写入点不改值表，tsc/测试全绿（测试桩不校验 select），只有真库第一次走到才爆。与 §3.7 的 zod 剥列是同一族：「契约在 A 处、写入在 B 处、无编译期连线」。
- **对策**：① 任何往 select 列写新值的代码改动，**同批带幂等 ensure 迁移补值**（1794900000 同款 append 守卫）；② 审查存量 worker/钩子时把「PATCH 的每个字面值 ⊆ 迁移值表」列成检查项（本次靠加新值时顺带核对才抓到 swept）；③ 测试桩要能挡这类缺陷得做 schema 感知桩，成本另议，先靠 ①+② 纪律。

### 帖内外点赞数不一致两根源：乐观 +1 双重计数 + 本机快照覆盖服务端计数（2026-11-20 王睿报障实证）

- **症状**：详情页 ❤2 / 首页同帖 ❤1，而互动表真值 1。服务端计数（钩子原子 ±1）始终是对的，错全在前端展示层。
- **根因①**：服务端 `posts.likes` **已含本机赞**，前端却按 localStorage liked 状态无条件再 +1（NoteCard/PostActions 同款公式）——刷新后数据已含赞，恒多 1。乐观 +1 只在「刚切换、服务端数据未含」窗口内正确。
- **根因②**：本机发布副本是发布时刻快照（likes=0），首页合并去重保留靠前者 → 服务端真值被丢弃；对账只取 legacyId,status 不回刷计数。卡片「碰巧对」= 快照 0 + 乐观 1，别人再赞就永久落后。
- **对策**：展示 = 权威基线 + 未确认乐观增量（写穿成功后回拉该帖 likes 落地、清零增量、广播）；连点用序号 + 按帖串行链防 create/delete 乱序；对账顺带取 likes/views/repliesCount 回写副本（**写回时重读当前存储按 id 合并**——对账有网络窗口，整表覆写会吞掉期间的新发帖/编辑）。
- **残留口径**：首页 ISR 60s 是已拍板的 TTFB 取舍（新帖/计数最多迟 60s），SPA 导航内权威基线 map 已桥接；整页刷新撞缓存窗仍会短暂旧值，属设计内不是缺陷。

### 评论互动刷新乱序与空结果（2026-11-30 PR 复审）

- 症状与根因：点赞、表情分别写入后都用整条评论的快照更新界面，较早发出的读取最后返回会抹掉已成功的表情。读取失败和成功无记录共用空值，也会使页面误启用写入或保留旧计数。
- 对策：等同一评论的写入全部结束再统一刷新，有新写入时丢弃之前的刷新。读取结果显式区分成功和失败，成功为空时清零，失败时保留当前状态并允许重试。

### JSVM 里跑 SQL 聚合只能用 `arrayOf(new DynamicModel({...}))` 接收结果（2026-11-30 评论互动批实锤）

- **症状**：想在钩子里 `GROUP BY` 一次算完评论计数，`dbx.Row` / `NullStringMap` 全是 `ReferenceError`；`all([])` 报 `must be a pointer`，`all([{}])` 报 `must be a slice of struct or NullStringMap`，`column([])` 报 `must be a pointer to a slice`；`rows()` 能拿到句柄、`scanMap({})` 却只回空对象（Go 侧无键可写）。
- **根因**：JSVM 的 SQL 执行器要求 **Go 结构体（或其指针）** 作落点，JS 原生对象/数组不会被扫描填充；`dbx` 命名空间与 `NullStringMap` 也未暴露给脚本。
- **对策**：`const models = arrayOf(new DynamicModel({ commentId: "", emoji: "", n: 0 }));` 再 `q.all(models)`；字段名按 shape 的 lowerCamelCase 读（`models[i].commentId`）。聚合查询优先用它，**不要**退回「逐页 findRecordsByFilter 再在 JS 里累加」——后者在互动量大时既慢又有静默截断风险（本批曾用 500/页×N 遍历，复审要求改 SQL）。
- **量具**：先拿一条 `SELECT 1 AS a` 打最小探针确认绑定方式，再写正式查询；别凭 types.d.ts 里的 TS 签名想当然（`Query.all(slice: {})` 在 JS 里并不能传数组）。

### 评论互动聚合口的回退纪律：只有 404 才回落分页（2026-11-30 PR 复审）

- **症状**：聚合口返回 503（服务端主动拒绝高成本读取）后，客户端仍按「失败就分页」逻辑发出上千次 `getList`，把负载又加回去。
- **对策**：分支按语义区分——**404 = 后端没有这条路由**（旧版本）才允许回落客户端分页；503 / 5xx / 网络错误一律保留现有状态并可重试。前端判定写成 `isRouteMissing(err) && status===404`，别用 `catch { fallback }` 一把抓。

### PB fields 投影丢系统列 = 文件直链派生全灭（2026-11-24 改件封面报障实锤）

- **症状**：改件列表封面全落渐变占位、详情正常；作者行/文件列都在 payload 里，极易误诊成 URL 基址问题。
- **根因**：PB `fields` 投影**只回请求列 + id**，不回 collectionId/collectionName；`files.getURL(row,…)` 硬依赖二者之一 → 派生 throw/undefined → Cover 回落渐变。详情 getOne 全行所以正常。
- **对策**：凡投影列表 + 读取端派生直链，CARD_FIELDS 必带 `id,collectionId,collectionName` 和文件列/取焦点等派生输入列（coverFocus 同批二次踩：补了系统列漏了 coverFocus，取景消费静默失效）。
- **加毒（同日副本回刷批实测）**：PB fields **不自动带 id**；SDK getURL 缺 id 或缺 collection **静默回空串不 throw** → derivePhotoList 产出 url="" 的"成功"数组，catch 兜不住、JSON 对照判"相等"跳过回刷、甚至把副本好 url 覆空。护栏：回刷前断言派生 url 非空；量具用 node 直调 SDK 三组对照（full/noId/noColl）。
- **量具**：guest curl 同 fields 串看 keys 一眼判；别信"详情正常=派生函数没问题"。

54. **Caddyfile 是 bind mount，`docker compose up -d` 不会重载它——改反代配置必须显式 restart/reload**（2026-12-02 agent 发版实证）：症状=部署日志全绿、`/opt/lemo/proxy/Caddyfile` 已含新规则，但 `lemo-caddy` 的 `StartedAt` 还是两周前，SSE 仍走旧压缩配置。根因=Caddy 只在启动或显式 reload 时读配置，bind mount 热改不生效；deploy.mjs 只重建镜像变化的 web/pocketbase。对策=改动 Caddyfile 的批次发版后**必须** `docker compose exec -T caddy caddy validate --config /etc/caddy/Caddyfile && docker compose restart caddy`，再比对 `docker inspect -f '{{.State.StartedAt}}' lemo-caddy` 晚于 Caddyfile mtime；`release.mjs` 的「Caddyfile 与运行中 Caddy 时间比对」闸门正是为此，deploy.mjs 没有这一条。

55. **`requestInfo().headers` 的键是「小写下划线」不是 HTTP 原头名——mock 写对不代表真 PB 读得到**（2026-12-05 内部凭证批实锤）：症状=`X-Lemo-Internal-Key` 明明带上，PB 侧 `hs["x-lemo-internal-key"]` 恒空 → 合法请求全 401；mock harness 按连字符造头，CI 全绿掩盖。真 PB（0.40.5 实测）`e.requestInfo().headers` 返回 `{x_lemo_internal_key: "…", user_agent: "…"}`，而 `e.request.header.get("X-Lemo-Internal-Key")` 能读原头。对策=**优先 `e.request.header.get(原头名)`**，再兜 `x_xxx` / `x-xxx` 两种拼写；harness 必须模拟两种面（get + 规范化 map），关键信任边界补一条真 PB 集成用例，别拿 mock 绿当证据。

56. **权限守卫的异常分支必须失败即拒——"出错就放行"等于把守卫本身变成绕过入口**（2026-12-06 第二轮审查 P1）：症状=`guard.pb.js` 把「回滚特权字段」和「敏感词检查」包在同一个 try 里，`record.original()` 读不到或 `set()` 抛错就 `e.next()` —— 请求照常落库，越权的 `isAdmin/verified` 原样写进去，日志只有一行"保护异常（放行）"。根因=把"可用性优先"教义错用在了权限边界上；内容审核（词表）放行可接受，权限回滚放行绝对不行。对策=权限相关操作单独 try，异常一律 `throw ApiError(503, "暂时无法校验账号权限…")` 且不续链；内容审核单独 try 保持放行。判据一句话：**这个分支失败后继续写库，会不会让攻击者拿到他没资格拿的东西？会，就必须拒。**

57. **JSVM 里原始 SQL 取多行必须给 all()/one() 传"模型指针"，传空会抛 Invalid variable type**（2026-12-06 设计师聚合实测）：症状=聚合路由稳定 500，detail 只有 `GoError: Invalid variable type: must be a pointer`，日志无 SQL 错误。根因=PocketBase JSVM 的 `db().newQuery(sql).all()` 不带参不是"返回数组"，而是把 undefined 塞进 Scan 目标；类型声明里写的就是 `all(slice)` / `one(a)`。对策=**先 `new DynamicModel({字段: 默认值})` 描述列，再 `arrayOf(model)` 交给 `all(rows)`、单个聚合值交给 `one(model)`**；列名用 SQL 别名（`COUNT(*) AS worksCount` → `row.worksCount`）。另：`bind()` 传空对象也会踩同一处，无占位符时直接不 bind。**探针**=先在临时 hooks 目录写一个只跑 `SELECT 1` 的 GET 路由验证写法，再落业务钩子，别在集成套件里反复烧 15 分钟。

58. **JSVM 文件字段在「放行前 / 落库后」是两种形态，`getString` 恒空；Content-Length 不在 `e.request`**（2026-12-07 R-11 复审实测）：症状=配额结算按 0 字节记、按请求体扫描为空、`e.request.contentLength` 抛 `Cannot read property 'contentLength' of undefined`。根因=① `record.get(文件列)` 放行前是 **`filesystem.File` 对象数组**（`{reader,name,size}`），`e.next()` 落库后才是**文件名字符串数组**；`record.getString("photo")` 两种形态都返回空串；② `RecordRequestEvent` 上没有 `e.request`（只有 `e.requestInfo()`），Content-Length 读 `requestInfo().headers["content_length"]`（PB 0.40.5 键为小写下划线，见 §八.55）；③ multipart 的 `requestInfo().body[文件列]` 也是 File 对象数组且 **chunked（无 Content-Length）同样带 size**。对策=请求阶段用 body 的 File.size 做预留、落库后按记录里的**真实文件名逐个 stat** 结算；任何"拿不到大小却确实带了新文件"的形态一律 503 fail closed。

59. **媒体配额的三个「恒静默失效」形状：自比较、相对路径 readDir、先读后写并发**（2026-12-07 R-11 复审实证）：① 对账把「引用文件名」和「同一份引用列表」比较 → `missingFiles` 恒 0，删盘永远报不出来；② `$os.readDir(record.baseFilesPath())` 用**相对路径** → 恒抛错被 catch 成空数组 → `orphanFiles` 恒 0（真实绝对路径 = `$app.dataDir()+"/storage/"+baseFilesPath`，且 `.attrs` 与 `thumbs_*` 目录是派生文件要排除，否则全是假孤儿）；③ 每次上传全量扫盘统计再放行 → 并发双放行，**8 并发上限 2 实测放行 6 个**。对策="文件是否存在"改用**父目录列举**判定（不依赖 Windows/Go 本地化的错误文本，也不碰 `$os.stat` 的错误串）；配额判定收敛成**一条 `INSERT … SELECT … ON CONFLICT DO UPDATE … WHERE` 原子语句 + rowsAffected**（`reservedBytes/reservedFiles` 账本列），禁止 JS 层先读后写；`$os.stat` 只在文件确实存在却读失败时上抛 → 503。
58. **JSVM 没有 WHATWG `URL` 全局：`new URL()` 在真 PB 抛 ReferenceError，而 Node 单测沙箱有——这层差异会让"单测绿"变成"线上 500"的假置信**（2026-12-07 R-14 店铺外链批实测）：症状=钩子里 `new URL(url)` 在临时实例直接 `ReferenceError: URL is not defined`（探针返回 `typeUrl:"undefined"`），而同文件的 `tests/hooks/` 用例因跑在 Node vm 里一切正常。根因=PocketBase JSVM（goja）只实现 ECMAScript，`URL/URLSearchParams` 这类 WHATWG/浏览器全局**没有注入**。对策=服务端校验手工解析 authority（https 前缀 + 非空 host + 无 userinfo + 端口纯数字 + 排除空白/反斜杠），别照浏览器口径写；**判据：Node 有而 PB 没有的全局 = 假阳性温床，凡用它写的钩子必须补一条真 PB 集成用例**（本项目 `npm run test:pb` 会真起 0.40.5）。同族：`$security`/`$os` 之外的 JS 内置（`crypto`、`atob`、`TextEncoder`）先探针再写。

59. **迁移里回读字段断言：`field.type` 是方法不是属性**（2026-12-07 R-14 迁移实测）：症状=迁移在真 PB 报「shops.needsReview 未落库: type=function reflect.methodValueCall()」，而字段其实已落库。根因=JSVM 把 Go 的 `Field.Type()` 暴露成方法，`String(field.type)` 拿到函数源码；`JSON.stringify(field)` 也不含 `type` 键（只有 name/id/…/required）。对策=回读断言写 `String(field.type())`，并用临时实例探针先确认形状（本次探针返 `{"typeOf":"function","typeCall":"bool"}`）。别因为断言写法把好迁移判成失败，更别因此把断言删掉——**失败关闭的断言本身要用对形状**。

### 加工 worker 的"硬超时"只能救事件循环还能转的挂起，同步死循环要靠解码前闸门（2026-12-07 R-16）
- **症状**：任务卡在 OSS GET 半开/draco wasm 死等时，runOnce 永不返回；心跳每 20s 续租 → 这条 running 永远回收不到，队列被一件卡死。
- **根因**：`Promise.race` 的 timer 是宏任务，**纯同步死循环期间事件循环不转、timer 不触发**；容器 OOM 杀进程是最后护栏，不是闸门。
- **对策**：① 单件 `withTimeout` 覆盖 head→get→加工→put→settle，到点停心跳 + `pb.fail` + 超时标记复查（原链晚到不得再写产物/结算）；② 超时救不了的同步型风险靠**解码前只读 GLB 头**的三角面/网格数/字节数上限拦住（draco 5MB 可装几千万面）——**2026-12-07 晚跟进已升级为独立子进程 + SIGKILL，见下一条**；③ `withTimeout` 必须给输掉的 Promise 挂空 catch，否则它稍后 reject = unhandledRejection 带走整个 worker。

### 子进程隔离硬超时：SIGKILL 之后必须等 exit 才能领下一件；大 Buffer 走临时文件不走 IPC（2026-12-07 R-16 跟进实测）
- **症状**：`Promise.race` / `worker_threads` 都救不了 `while(true){}` 件——前者 timer 是宏任务（事件循环不转），后者同进程内存与句柄不隔离；父进程若在 kill 后立刻 settle/claim，会出现「上一件 CPU 还在烧、下一件已开跑」。
- **根因**：只有独立进程能被 OS 强制终止；「杀了」与「确认已退出」是两件事，`child.kill()` 返回 true 只代表信号已送达。
- **对策**：① `fork` 独立入口（`worker/task-child.mjs`），输入字节写临时目录、产物写临时文件，大 Buffer 不走 IPC；② 父进程 `setTimeout` 到点 `kill("SIGKILL")`（Windows 等价 TerminateProcess），**只在 `exit`/`close` 后 settle**（close 兼等 IPC 排空，再加 2s 兜底）；③ 临时目录在 finally 整目录 `rmSync(maxRetries)`，Windows 句柄随进程退出释放，超时被杀同样删；④ 子进程 `process.on("disconnect")` 自退防孤儿，但纯同步死循环收不到，仍以父进程 SIGKILL 为准；⑤ 单测用**真实 fork 替身**（不是假 EventEmitter）把 `child-exit` / `pb.fail` / 下一次 `claim` 写进同一个有序数组，断言 `exit < fail < claim`。

### 分页扫描的 `known` 不能当「不存在」证据；快照式重算必须版本 CAS（2026-12-07 P12 复审实证）

- **症状①**：`reconcile(limit)` 只把扫到的记录放进 `known`，再用「storage 目录名不在 known」判孤儿——集合记录数超过 scan limit（默认 1000，路由可传）时，**未被扫到的正常记录目录被整目录误报为孤儿**（实测 3 条记录传 limit=2 → `orphanFiles=1`）。
- **症状②**：`recalc()` 先全量扫盘再无条件 `UPDATE media_usage SET bytes/files=快照`；扫描期间 settle 的新增被覆盖回旧值（实测并发第 2 个文件后账本从 `files=2` 倒退成 `1`）。
- **根因**：①「没看到」≠「不存在」——分页截断与记录删除在磁盘上同形；② 扫描是长窗口，期间账本被并发写，无条件写回 = 丢更新。
- **对策①**：`known` 只做快速跳过，判决孤儿前逐目录 `findRecordById`；真 PB 0.40.5 查无 = `GoError: sql: no rows in result set`（无 status，`String(err)` 匹配），ApiError 404 同样算不存在；**其它异常无法区分「不存在/DB 故障」→ fail-safe 不报，计 `unconfirmedDirs`**（`UNCONFIRMED coll/id` 样例）。
- **对策②**：账本加 `version` 列；`reserve/release/settle` 每次写都在同一 SQL 内 `version=COALESCE(version,0)+1`；`recalc` 扫描前拍 `owner→version` 快照，写回带 `AND COALESCE(version,0)={:v}`，`rowsAffected=0` 即跳过（`skippedOwners`，下一轮 cron 再算）；无行 owner 用 `INSERT OR IGNORE`，有行未扫到同样 CAS 写 0、用户确不存在才删行。
- **诊断量具**：JSVM 有内置全局 `sleep(ms)`（types.d.ts `declare function sleep`），实测只挂当前 handler goroutine、**不阻塞其它请求**（sleep 600ms 期间 `/api/health` 140ms 返回）→ 可用 env 延迟注入把竞态窗口放大到 100% 可复现；迁移回读断言里 `field.type` 是方法（§八.59），`field.onlyInt` 是属性。

### 跨端时间校验别用 `Date.parse`，跨平台冻结哈希别直接哈希文件字节（2026-12-10 P2-G S3）

- **症状**：同一份 `knowledgeMetrics` 在 Node 侧通过、在 PocketBase JSVM 侧被丢弃（或反之）；CRLF/LF 检出不同导致"题目集未改动"也报哈希不一致。
- **根因**：① `Date.parse` 对 `2026-12-10T01:00:00`（缺时区）等宽松输入在 Goja 与 Node 上结论不同；② 直接对文件字节做 SHA-256 会被行尾与键序影响（D06 同源）。
- **对策**：手写 ISO 8601 完整校验（必须带秒与时区、闰年/月份天数自检、年份 1970–2100，不调用 `Date.parse`），TS 与 PB 钩子用同一套规则；冻结哈希改为「逐行解析 → 键排序规范化 JSON → \n 连接 → 末尾补 \n → SHA-256」，换行符与键序都不影响。
- **派生约束**：指标语义也要自洽（`skipped`/`not_started`/`started` 与 `retrieved`、`skipReason`、`health.outcome`、证据计数、子耗时不超父耗时），否则"合法字段名 + 矛盾值"能混进账本；非法整条丢弃但不能影响额度结算。

### 展柜与改件适配 · 历史编号

- 症状：按展柜中的藏品编号直接查询 PocketBase 记录 id，可能漏掉已关联的旧藏品。
- 根因：展柜读取时 withId 优先取 legacyId，旧藏品的业务编号未必是 15 位记录 id。
- 对策：核对有效藏品只拉当前柜主的 id、legacyId，沿用 withId，合并本账号的本机副本。适配以主动选择的标准机体 id 为准。

### 机体选择器 · 原生按钮外观

- 症状：点击和视口尺寸检查通过，但入口、标签和结果行带有系统灰底与凸起边框。
- 根因：全站没有替业务按钮清除默认外观，只有局部布局样式时仍会保留系统外观。
- 对策：优先复用搜索框、标签和按钮；自定义行显式处理背景和边框。两端检查真实截图，回归断言覆盖普通未选中行的背景及边框。

### 资料页末尾操作 · 桌宠覆盖

- 症状：390 宽从档案点分享作品时，滚动后的目标被小乐挡住。
- 根因：末尾靠右操作落在桌宠固定热区，底导又限制滚动余量。
- 对策：分享入口放到主操作区，资料库加入桌宠隐藏路由。浏览器使用实际指针点击验证，不使用强制点击。

## 九、云上运维（OSS / RAM / rclone，2026-10-31 直链并发试验实证）
PostObject 报 403、EC 0006-00000227 时先核对 XML 中失败的策略条件。生产对照实测：GLB 文件分段 MIME 为空时 Content-Type 条件失败，同字节指定 model/gltf-binary 后返回 204。表单最后追加文件时要按票据构造带类型的 Blob，并显式传回原文件名。

### Android 安装包 CDN 分发

- 老客户端只信任主站更新地址。保留版本清单的官网链接，按版本核对 CDN 完整文件并写标记后才临时跳转，避免旧客户端丢失更新入口。
- 编辑 .gitattributes 时原注释含裸回车，写回后 Git 把多条规则当作一行。注释使用纯文本，检查 git check-attr eol。

### 9.1 rclone copyto 报 403 "The bucket you access does not belong to you" = 预检查被拒，不是 PutObject 权限问题

- **症状**：`rclone copyto` 写小文件到桶内任意前缀（含 Condition 已放行的前缀）一律 403 AccessDenied「The bucket you access does not belong to you」；同一凭据的 `rclone copy` 目录形同步同桶写正常（当晚 Copied 22.9 MB 新备份）、GetObject/ListObjects 全正常。极易误诊成「RAM 策略坏了 / 跨账号 / 桶不存在」。
- **根因**：该 403 文案是 OSS 对**权限拒绝**的伪装（与桶归属无关）；copyto 在某个预检查请求（ListObjects/GetBucketInfo 族，策略未单独授权）被隐式拒后中止，**PutObject 根本没发出**；目录形 copy 的预检查路径不同故能通过。
- **对策**：**管线上传一律用 copy/sync 目录形**；copyto 403 先换目录形对照，别先查 RAM 策略；定案用 `--log-level DEBUG --dump headers` 抓真实 403 的请求序列（dump 只在 DEBUG 级输出，配 ERROR 级会静默）。

### 9.2 RAM 策略编辑三坑：非法 JSON 吞整段 / 多版本默认要亲眼确认 / 传播分钟级

- **症状**：给策略追加桶权限时贴了同一 statement 两个 `Resource` 键的 JSON，控制台容错保存；生效后两桶对象读写全拒、两段列举活着。重贴正确文本后第一发探针仍失败。
- **根因**：① 控制台容错解析把**语法坏的 statement 整段丢弃**；② 自定义策略多版本，生效看「默认版本」，编辑页看到的是草稿（实测贴回过草稿与 v1 两次）；③ 策略传播有分钟级延迟。
- **对策**：走**脚本编辑**标签、清空再贴；保存后去版本管理**亲眼确认新版本标默认**；刚保存探针失败隔几分钟复打再下结论；核对生效内容的权威路 = 版本详情「源代码」视图（或 CloudShell `GetPolicyVersion`）。判别探针三件套：带前缀 list / 单对象 Get / 即写即删 Put。

### 9.3 采样远端目录先看排序：`@` 排在字母前，head/tail 会说谎

- **症状**：`rclone lsl bucket/db/ | tail -3` 只见 pre_* 旧文件 → 误判「备份自 10-21 没推」；实际每日 @auto_ zip 全在远端（排序在头部）。
- **根因**：ASCII 序 `@`(0x40) < 字母；head/tail 采样等于只看排序序列的一端。
- **对策**：采样远端目录**先 grep 前缀过滤再看头尾**；「nothing to transfer / 0 ERROR」既不能证写链路健康也不能证坏——用真实写探针对照。

### 9.4 OSS 计费与 ACL 边界

- 内网 endpoint 免流量只覆盖**服务器↔OSS 段**（上传 0 元）；玩家浏览器下载必走外网计费（直链约 0.5 元/GB、CDN 约 0.2 元/GB）⇒ 业务桶必须与 VPS 同区域（华北2）。
- 桶 ACL「公共读写」**只救匿名请求**：改后匿名 curl PUT 立刻 200、RAM 签名 PUT 仍 403；公共读写 = 全网可覆盖/删除/塞违规文件，当试验脚手架用完即撤（生产形态 = 私有桶 + 签名 URL，授权在 URL 层）。

### 9.5 CDN 换源后 GLB 加载死于 CORS：响应头配错形态 + 三层假阳性连环（2026-11-02 生产事故，用户报"拼装打不开"）

- **症状**：阶段 0 把 GLB 指针切到 `assets.lemo67.com` 后，生产 /build/lm01 报"页面加载出现问题"；`<img>` 照片全正常，**只有 JS fetch 的资源死**——跨源 fetch 需 `Access-Control-Allow-Origin`，`<img>` 不需要，所以照片与 GLB 同域名不同命运。
- **根因链（三坑连爆）**：① CDN"自定义响应头"填法串位，实际发出的是**名为 `1` 的头、值为整串 `Access-Control-Allow-Origin: *`**——真头不存在；② 我用 `grep -i access-control` 验证，**子串命中了那行畸形头**判成"已生效"（假阳性一）；③ 更早的"生产验证通过"吃的是 resource timing `66ms/transferSize=0`——**0 字节是 CORS 掐死不是缓存命中**（假阳性二）；④ 本地栈"验过 CDN 路径"其实跑的是 compose 用本地 .env 另构的同源镜像（假阳性三）。
- **对策/判据（换域名批必做）**：跨源 fetch 类资源验证 = **原始头块全貌**（`curl -sI | sed -n '1,25p'`，禁子串 grep）+ **全新 profile 浏览器截图看到内容** + console 零 CORS 报错，三样齐才算；`transferSize=0` 一律按失败读；本地栈验生产配置时必须确认镜像的构建期 env 真带上了生产值。
- **配套修**：shot-routes 健康检查连接被拒时静默跑完整批（曾产出 60 张拒绝页当结果）→ 已加 `SHOT_BASE` 生产基址参数 + 探测失败硬退出。旧 profile 在修复窗口访问过的人会缓存无头副本（无 Cache-Control 走启发式，小时级自愈），报障先让其 Ctrl+F5。

### 9.6 桶 CORS 只回显配过的 origin：presigned 直连腿的 Origin 是**页面 origin**，换本地验端口必须同步加行（2026-11-13 实证）

- **症状**：M2 体验浮层在 3100 端口验时模型 fetch 失败，而 3000 端口同代码同桶全好；控制台看不出问题（规则"在"）。
- **根因**：presigned 直连腿是**浏览器↔OSS** 一段，请求的 Origin = 页面 origin（3100），不是 API/PB 的 origin；桶 CORS 只回显**配过的** origin（探针：Origin 3000 → ACAO 3000，Origin 3100 → ACAO null），没配就是掐死，与签名对错无关。CDN 腿（mods 域）ACAO * 是另一套配置，别拿它推断桶腿。
- **对策/判据**：① 换本地验端口 = 桶 CORS 加行的**前置动作**，写进验证清单；② 加行优先**独立新建规则**（origin 与旧规则不重叠就会命中，旧规则零回归，别动别人在用的行）；③ 自证三连：GET 带 Origin 看 ACAO 回显 / OPTIONS 预检看 ACAM+ACAH / 旧 origin 复测不变；④ 匿名 HEAD 私有桶不存在对象回 **403 不是 404**（防枚举），删对象后验活要用 403 读。

### 9.7 阿里云 CDN 回源 SNI 默认跟加速域名：回源 HOST 只改 Host 头，单证书源站 502（2026-11-17 B 案 static 新域实测）

- **症状**：static.lemo67.com 回源 VPS（Caddy 单证书 lemo67.com），回源协议 HTTPS + 端口 443 + 默认回源 HOST=lemo67.com 全对仍 502（`X-Swift-Error: orig response 5xx`）；且 502 错误页会被 CDN 缓存 1 秒，**HIT ≠ 成功**。
- **根因**：回源 SNI 默认跟加速域名（static），Caddy 对未知 SNI 直接断握手；回源 HOST 只影响 Host 头（实测 Caddy 任意 Host 都 200，只认 SNI）。
- **对策/判据**：① 单证书源站必须设**回源 SNI = 源站域名**；② 诊断用 SNI/Host 解耦探针（`--resolve` 定 SNI + `-H Host` 定头，两组合对照）定位死在哪腿；③ 配置改后复测换**新路径**避错误缓存；④ 成功判据 = 200 + 二次 HIT + CDN↔源站 sha256 一致 + 非 JS 类（CSS）覆盖。
- **连带**：源站已发 `Cache-Control: immutable, max-age=31536000` 时 CDN 默认跟随（实测 HIT），控制台缓存过期规则可省；DNS 通配 `*` CNAME 能覆盖新子域但会把所有未定义子域扫进 CDN，用完收显式记录。

### 本地互动归属与任务摘要权限（2026-11-30）

- 点赞/收藏写队列和持久化键需使用同一次捕获的账号身份，查询后再核对当前账号。旧无归属记录不能作为新账号的迁移来源。取消操作也要保留待同步意图。
- 任务摘要过滤必须位于 PocketBase 数据边界。Next.js 可继续转发摘要和映射文案。验收同时覆盖作者/管理员的摘要权限、作者不能直接读取原始任务、worker 仍可读取加工字段。

## 十、移动端全屏任务布局（100dvh）

### 10.1 全屏页 100dvh 在桌面被 `.lm-main` 的 24px 底 padding 顶出视口
- **症状**：/agent 在 390 视口无整页滚动，≥960 却可滚 24px、输入栏不贴底；滚动区高度差正好 24
- **根因**：`.lm-main--fullscreen{padding-bottom:0}` 与 `.lm-main{padding-bottom:24px}` 同为单类；后者写在文件末尾的 `@media (min-width:960px)` 内，同优先级后写覆盖
- **对策**：媒体查询内补同选择器 `.lm-main--fullscreen{padding-bottom:0}`；全屏页验收同时断言 390 与 1280 的 `documentElement.scrollHeight === innerHeight`

### 10.2 键盘 inset 与 home indicator 安全区不能相加
- **症状**：iOS 键盘弹起后输入框比键盘上沿高 34px，留一条空白
- **根因**：`--lemo-keyboard-inset` 由 `visualViewport` 高度差算出，已覆盖键盘顶到视口底的距离；再叠加 `env(safe-area-inset-bottom)` 就是重复占位
- **对策**：`padding-bottom: calc(space + max(var(--lemo-bottom-safe), var(--lemo-keyboard-inset)))`；headless 验算直接注入同一变量，别等真键盘

### 10.3 "内容区可滚动"断言别依赖欢迎页高度
- **症状**：424 视口空态 welcome 恰好 `scrollHeight == clientHeight`，固定溢出阈值断言 FAIL，误判布局坏了
- **根因**：空态内容高度随宽度/字体变化，不是稳定测试素材
- **对策**：先断页面 0 滚动与固定区位置，再向滚动容器注入 2000px 长内容，验证 `scrollTop` 可动且头部/输入栏 rect 不变

### 多类型评论用单值关系继承目标可见性（2026-12-03）

- 症状：两个文本目标用 @collection 拼同一条规则时，独立 PocketBase 0.40.5 实测改件作者读取自己未发布作品的评论也返回 404。
- 对策：迁移回填两个隐藏单值关系，创建钩子从已校验的目标写入关系，列表和详情用关系上的状态与所有者判定。旧帖目标类型空串继续按 post 解析。
- 点赞与收藏使用 SQLite 触发器保证行与计数同事务。变更互动表结构时要在真库核对触发器仍存在，并检查并发增删和计数对账。

### 互动关系表只做 `targetType` 过滤不够：身份、目标、计数、归属四件都要在服务端锁（2026-12-03 改件评论实证）

- **症状**：新上线的「改件作品评论」当天被加固——客户端可自填 `authorId/authorName/authorHandle` **冒充他人**；可给不存在的作品、或 `hidden/draft` 作品写评论；`comments.listRule` 公开，未上架作品的评论能被匿名读；点赞/收藏计数放在 `After*Success` 钩子里，与关系行**不在同一事务**（崩溃窗口漂移），`MAX(...,0)` 又把漂移掩盖了。
- **根因**：把「前端先行、后端随到」的关系表当成纯 UI 数据——只加了 `targetType` 分流，没在服务端锁 **身份**（覆盖客户端字段）、**目标**（存在 + 可见 + 唯一）、**事务**（计数与行同写）、**归属**（`ownerId/partId` 不可改）。
- **对策**：四件套缺一不可：① 创建 Request 钩子用 `e.auth` 覆盖身份、服务端生成缺省 `legacyId`；② 解析目标并要求**唯一命中 + `published`**（作者/管理员例外），父楼层必须同目标且为顶层；③ 计数改 **SQLite 触发器**与关系行同事务，另加 `referents` / `immutable` / `legacyId` 唯一触发器；④ 列表与详情规则改挂**单值关系**（`postRecord/partRecord`）继承目标可见性。
- **补充**：mock harness 测不出权限（客户端字段被过滤掉照样绿）——这类改动必须有真库集成测试（`npm run test:pb`，CI 的 `PocketBase integration` job）。
- **补充**：绕 API 导入时，按目标类型写入 `postRecord` 或 `partRecord`，并为评论生成非空且不重复的 `legacyId`。`BEFORE INSERT` 会拒绝无效的目标关系、父评论或重复的评论标识，导入端仍要检查标识非空。历史帖子共用一个 `legacyId` 时，回填会保留歧义评论的空关系，需先核实归属再修复。

### 在线对账快照不能直接写回（2026-12-03）

- 分页读取基于多个请求，扫描中的新互动可能污染快照口径。对账 CLI 只读报告，发现异常返回非零退出码。
- 重写评论标识前必须查清回复与互动归属，纠正计数时在服务端事务中读取现值并重算。

### 发布图片重试须区分正文、文件和封面（2026-12-03）

- 症状：正文已创建后图片失败，跳离表单会丢待上传文件，直接重发又会多一篇笔记。
- 对策：保留表单，锁定已写入的帖子行，重试剩余的图片阶段。文件已写而封面键回写失败时只 PATCH 封面。
- 发布前先停自动草稿计时器并等在途草稿写完，再清理影子草稿，避免成功后被异步写回复活。

### 补传模型按原作品占用容量（2026-12-03）

- 补传不新建作品。签发前确认目标归本人且没有模型，字节照常计入容量，绑定时在同一事务校验目标与票据并入队。
- 涉及作品、票据集合的迁移用真实库验证存图后上架、店铺归属、并发互动和目标绑定；回滚时先移走引用新列的触发器。

### 资料部分保存的回执与重试（2026-12-03）

- 文字保存后触发会话更新时，按用户 ID 保留编辑实例和尚未保存的文件选择。各部分以写入回执更新基线，重试只提交失败部分。
- 只改头像或封面时跳过未改文字的校验，兼容存量超长字段。登录用户更新自己的记录时使用 SDK 的身份匹配同步，避免额外认证刷新在切换账号后覆盖新会话。

### 创作看板的事件覆盖与统计权限（2026-12-03）

- 趋势与总览由同一批日表记录派生。多取一行判断是否超限；未返回的作品在部分汇总中不补成零。首条事件日期不是全站采集启用日期。
- 公开事件写入只返回确认与去重结果，精确汇总通过作者接口查看。作品转让后的历史统计保留原计数，不再反查现归属作品的标题。
- 日表旧唯一键不含作者，同一 UTC 日内转让后，继续采集同种事件仍落到原作者的当日记录。事件上报回读需同时核对作品与日表记录归属。按作者分账需单独迁移并保留旧去重口径。

### 公开实体藏品字段须在 PocketBase 隐藏（2026-12-03）

- 公开行的前端不展示私密字段，接口仍会输出。把私密字段标为隐藏可同时收窄序列化和筛选，服务端丰富响应时按本人身份恢复读权限。
- PocketBase 默认写入会丢弃隐藏字段。本人写入需从原请求重新绑定这几列，局部更新以库中旧值为默认值，避免单独换图清空私密内容。

## 十、App 壳（Capacitor）

### Capacitor 7 要 JDK 21，不是 17（2026-12-07）

- **症状**：`compileDebugJavaWithJavac` 报 `invalid source release: 21` 或 AGP 不识别 JDK 17。
- **根因**：Capacitor 7 的 `capacitor-android/build.gradle` 写死 `sourceCompatibility JavaVersion.VERSION_21`。
- **对策**：CI/本地统一 JDK 21（Temurin），Android SDK 35；不要把 Java 21 工程降级到 17。

### Gradle wrapper 10s 超时 + Maven Central 403（2026-12-07）

- **症状**：wrapper 下载 `gradle-8.11.1-all.zip` 超时；依赖解析报 `repo.maven.apache.org ... 403`。
- **根因**：`networkTimeout=10000` 对国内网络太短；Capacitor 子工程自带 `mavenCentral()`，只改根 `build.gradle` 不够。
- **对策**：wrapper 改 `-bin.zip` + `networkTimeout=60000`；`settings.gradle` 用 `gradle.beforeProject` 给所有工程 buildscript 前置阿里云镜像；CI 保留官方源兜底。

### 远程页面的文件下载必须由壳层接管（2026-12-07）

- **症状**：点模型下载后 WebView 空白/离开 App，文件不落盘。
- **根因**：站点用 `window.location.href = 限时 URL`，Android WebView 没有浏览器下载管理器。
- **对策**：`shouldOverrideUrlLoading` 拦截 LEMO 域名/OSS 桶的 `.glb/.stl`，统一走 `LemoDownloader.start`；`DownloadListener` 也走同一入口，不按 attachment/octet-stream 放行。不要改站点取链逻辑。

### 文件选择器必须保留用户手势（2026-12-07）

- **症状**：`input.click()` 能弹出选择器但选完文件数为 0；控制台报 `File chooser dialog can only be shown with a user activation`。
- **根因**：CDP 程序化点击不算用户激活；且 `BridgeWebChromeClient` 的 ActivityResult 回调需要真实点击链。
- **对策**：真机/模拟器用 `adb shell input tap` 点 label；Photo Picker 还要再点 `Add (n)`。自动化验收不要只信 `input.click()`。

### 模拟器 IPv6 坏了会伪装成 App 白屏（2026-12-07）

- **症状**：首页无 CSS/JS，`static.lemo67.com` 全部 `ERR_CONNECTION_CLOSED`，但 API 正常；Chrome 同样。
- **根因**：Android 15/16 模拟器 IPv6 路由不可用，WebView/Chrome 对 CDN AAAA 未正确回退 IPv4。
- **对策**：`adb root; sysctl -w net.ipv6.conf.all.disable_ipv6=1` 后复测；真机不要据此判定 App 兼容性，也不要把该 workaround 写进发布代码。

### reduced-motion 不能把“应显示”的 3D 零件归零（2026-12-07）

- **症状**：预拼装 `/build/lm01` 整场空白；改件 3D 舞台正常；WebGL2 上下文、GLB、draw call 都正常。
- **根因**：`PartMesh` 的 `reducedMotion` 分支把 `appear.current` 无条件设为 0，Android 开“移除动画”后 `prefers-reduced-motion=reduce`，所有 `group.visible=false`。
- **对策**：reduced motion 只跳过过渡：`appear/fly = appearTarget`（可见 1、隐藏 0）。验收必须同时跑 `reducedMotion: reduce`。

### WebView 的 getSettings 不能在后台线程调用（2026-12-07）

- **症状**：下载预检线程抛 `WebViewMethodCalledOnWrongThreadViolation`，文件不落盘。
- **根因**：`LemoDownloader.probe` 在 Executor 线程调用 `webView.getSettings().getUserAgentString()`。
- **对策**：在 UI 线程先取 UA 字符串，预检线程只做 `HttpURLConnection`；下载完成回 UI 线程 enqueue。

### 预拼装工作台与 WebView 安全策略的联合验收（2026-12-07）

- **症状**：只验“WebGL2 创建成功”会把 reduced-motion 空白、离线页覆盖 404、下载线程异常都放过去。
- **对策**：断言至少包含可见像素/截图、403/404 保留站点错误页、下载落盘、重复点击只产生一个文件、自动弹窗不打开外部浏览器。

### OSS 预签名 URL 的 HEAD 会 403，预检必须回退 Range GET（2026-12-07）

- **症状**：浏览器/GET 能下的 OSS 私有桶模型，壳层 HEAD 预检却失败；响应 403，错误码 `SignatureDoesNotMatch`。
- **根因**：OSS V1 预签名把 HTTP 方法算进签名，URL 按 GET 签发，HEAD 用同一签名必然不匹配；私有桶的 403 又常被误读成权限/桶归属问题。
- **对策**：预检 HEAD 遇 403/405/501 时退化为 `Range: bytes=0-0` GET，只读 `Content-Range`/`Content-Type`；单测用 JDK `com.sun.net.httpserver.HttpServer` 复刻 403→206，不依赖模拟器。

### 旧版 Android 授权回调不能直接 enqueue（2026-12-07）

- **症状**：Android 9 及以下首次下载弹存储权限，用户授权后直接开始下载，域名/重定向/签名预检被整体绕过。
- **根因**：`onRequestPermissionsResult` 里调用的是 `enqueue(pendingUri)`，而不是重新走 `start()`。
- **对策**：授权后只回到 `start()`（`decideStart(..., granted)` 必须返回 `PREFLIGHT`）；用纯函数单测锁住「已授权 ≠ 免预检」，禁止在授权回调直接入队。

### minSdk 23 与 Java 9+ API：lint 才是把关人（2026-12-08）

- **症状**：JVM 单测全绿，`Set.of(...)` 在 Android 6/7 真机启动即 `NoSuchMethodError`。
- **根因**：`Set.of/List.of/Map.putIfAbsent/RenderProcessGoneDetail.didCrash` 等是 Java 9+/API 24+/26+
  API；minSdk 23 不会在编译期报错。
- **对策**：壳层集合常量用 `Collections.unmodifiableSet(new HashSet<>(Arrays.asList(...)))`；
  必须用新 API 时加 `Build.VERSION.SDK_INT` 守卫；把 `./gradlew lintDebug` 接进 CI，
  并用 `tests/scripts/android-api-compat.test.ts` 静态扫描 `Set.of/List.of/java.time`。
- **注意**：`lint { checkDependencies = true }` 会把 Capacitor 第三方源码的 `DefaultLocale`
  算成 error 直接卡构建；本仓只门禁 `app`，用 `checkDependencies = false`。

### pb_hooks 共享模块在测试里要读 `e.app`，不要只读全局 `$app`（2026-12-08）

- **症状**：新增行数配额后，`tests/hooks/modparts.test.ts` 6 例全部 503“无法校验业务行数配额”。
- **根因**：`_mediaquota.js` 的 `countRows()` 用了全局 `$app`；离线 harness 只有 `setApp()`
  挂在 `$app`，而各测试用 `makeRecordEvent({ app })` 传事件级 app，两者不是同一实例。
- **对策**：共享模块里优先 `e.app || $app`（生产两者等价），统计/查询一律走事件 app。

### 展柜照片拖动的浏览器验收

- 症状为切到第二张照片后立即上拉，偶尔等待全屏高度超时。
- 风险点在于可见性断言不保证抽屉入场结束，直接读取坐标可能与拖动开始时的位置不同。
- 先断言照片选中，等待抽屉动画完成并通过 hover 检查稳定性，再按真实坐标拖动，保留原有高度和选中状态断言。

### 单选菜单 · 同时验收收起和展开状态

- 症状为收起的输入框符合站内样式，展开后却出现系统蓝色高亮和直角选项框。
- 原因是只为原生 select 设置了外观，弹出的选项由浏览器或系统接管。
- 全站统一复用 ChoiceMenu。手机和桌面都要展开查看，验证选中、清空筛选、键盘返回和抽屉内操作。tests/choiceMenu.test.ts 防止新增原生下拉框。

### 模型资料库 · PocketBase 未选等级

- 症状为未分级成品在详情和后台列表里消失，多图用例找不到署名。
- 临时库实测未填单选字段 grade 时返回空字符串，枚举仅设 optional 会导致整行解析失败。
- kitSchema 将空串转换为 undefined，仍拒绝非法等级。保留未填等级的真实多图记录覆盖读链路。

### 商品页遮价和登录跳转（2026-12-16）

- 商品页返回 200 且商品名称匹配，仍可能只显示“¥2??”，或跳转到登录页。搜索页也可能只有导航栏。
- 拼多多登录直接打开 login.html，搜索页可能显示“系统繁忙”。先去掉占位零宽字符，再判断是否应中止本轮。
- 检查最终地址和可见的完整价格。拒绝问号、起步价和冲突报价，记录跳过原因，不写零价或猜测值。

### 改件市场外链不要指向商品图页（2026-12-19）

- 症状：改件市场点淘宝卡只落到虎窝淘的整页商品图，用户以为外链坏了；换淘宝直链又因未登录统一跳登录。
- 根因：虎窝淘只给中转编号，拿不到淘宝单品 ID；淘宝、闲鱼对未登录 Web 外链一律拦登录或风控。
- 对策：用商品页标题 → 虎窝淘搜索 → `publish_info.click_url` 的 302 `Location` 解析数字商品 ID（`tar` 里的 `id=`），卡片直达 `item.taobao.com`；手机端按平台拼 scheme（`taobao://` / `fleamarket://` / `openapp.jdmobile://`），2.5 秒内页面仍可见就回落 m 站。解析失败宁可不展示。
- 风控：批量请求 `s.click` 会触发 `x5secdata/punish`，之后返回 200 无 Location；慢速（≥1.5s/条）并在命中 captcha 时整轮停止冷却，别把 200 当成成功。

### 模型导购报价核对（2026-12-16）

- 京东标价可能含千位逗号。先核对三位分组再去除逗号，不能直接剥掉非数字字符，避免把异常金额识别成高价。
- 商品详情的价格节点可能只有新人价、门店提示、遮挡数字或推荐品。只从商品标价区读完整金额，排除推荐位与划线价。提交前重新读取已选规格，变化后重新核对。定金不能按普通现货入库。

- 同店同款预订可能出现多个推广链接，页面标价也可能仅为定金。按店铺、型号、款项和批次去重，出货时间仅认明确标注的出货或发货信息，禁止从优惠截止时间推算。
- 价格升序列表的优惠价仍会乱序，同一链接还可能混售不同机型。按标题筛掉混售和异版，详情核对在售价、优惠价及店铺，导购数据单独保存，只有平台核实的整盒价可写入走势。

### 模型自动采集的版本识别（2026-12-15）

- 直接排除包含“试模”的名称，会把“测试模型”当成未量产样品。过滤试模件时排除紧跟“型”的情况，保留正常产品名回归测试。
- 站内管理员登录响应隐藏 isAdmin，采集脚本也要走 self-flags 校验，禁止以缺字段为由改用超管。

### 型号目录分页核对（2026-12-15）

寿屋美国官网首页能解析但历史页空白。分页标题含 Page N，商品卡文字也可能截断。校验带页码的完整分类标题，从卡片 aria-label 读取全名，首末页和中间页分别验收，解析失败不前移游标。

万代旧目录有以说明书页面编号命名的图片。仅按品番比较会漏收，须同时核对详情名称、图片地址与品番字段，缩略图编号只与本条品番或本条页面编号比对。

### 说明书图与商品首图需分别验证（2026-12-15）

万代说明书目录能读取图片地址，但在资料库内嵌时浏览器拒绝加载。改用独立的官方商品目录，验证标题唯一和图床，版本冲突留待核。验收用真实页面请求和 naturalWidth，不能按链接数计算已加载图片数。

### 小乐跨断点位置偏移（2026-12-15）

- 浏览器从 390 切到 1280 时，右贴边位置偶发偏移 24px。窗口 resize 可能早于媒体查询将 88px 切到 112px。贴边使用 CSS 左右锚点，ResizeObserver 监听实际尺寸后再校准坐标，保留跨端测试。

### Android 模拟器启动与版本验证（2026-12-16）

- 调试包启动报 Activity 不存在。调试安装 ID 有 .debug 后缀，Java 类名没有。启动用 `adb shell am start -n com.lemo67.app.debug/com.lemo67.app.ConsentActivity`。
- Android SDK 有多份时，先核实 ANDROID_HOME 下有 platforms/android-35。Capacitor 同步后验证 APK 内含 public/policies.json，再用全新模拟器检查拒绝、确认、冷启动。

### 数据迁移新增后演练实例未就绪（2026-12-16）

- 18115 启动超时，前面的全量升级成功。回滚演练写死了后续迁移数量和排除名单，导致重启重跑依赖已回退字段的迁移。按目标时间戳倒序回退，再仅复制目标之前的脚本。

### 2026-12-16 线上模型资料与小乐
- 页面和检索若使用不同档案，即使离线索引验收通过，线上也答不出真实总数。按请求校验公开记录的 ID 和更新时间，撤下的记录不可继续注入。
- 发版应验证运行容器的生成供应商、检索模式、真实回答及引用落地页。小乐本身不负责读取后台开关。

### 2026-12-16 对话选型
- 品牌或等级匹配只能缩小范围。明确要一款时，保留入门、预算、比例和细节偏好，给出一款及其理由。
- 未登记价格不得参与差额计算，作者未提供难度时不声称某款最简单。追问换款时排除近期推荐。
### 2026-12-16 小乐多轮自主检索
- 实测模型会在新一轮复用旧候选号，调用额度用尽时还可能把模拟调用标签写进回答。候选表按请求隔离，拿到本轮搜索结果才开放比较，最后一次优先留给核对。
- 只发送最终轮正文，跨片检查内部标签。对比后可能没有合适款，推荐卡还要核对最终首选声明与实际有效引用。真实验收要检查连续追问、换条件和无匹配。
- 商品名可能没有作品名。厂商目录按编号和名称核对后只辅助召回，引用时独立读取商品详情；不要把搜索未命中解释为没有这种模型。

### 2026-12-16 指定型号对比与购买预算
- 先按上限过滤会丢失超支或缺价的对比项。按目标独立检索，保留每组候选进入详情核对，预算只约束购买建议。
- 模型可能把名称里的子系列当成档案等级，导致可查型号被排除。先核对完整名称和品番，再应用推断的标签。回归覆盖同句预算、连续改价、价格相等、全部超支和切换型号。

### 2026-12-16 快捷提问与外观检索
- 点拼装技巧偶发资料核对失败。空帮助结果让规划器继续调用已关闭的工具。帮助和改件查询结束即转入回答，覆盖空结果路径。
- 厂商长文只取开头会丢失后面的造型描述。多语言同义词分组召回，用重新核实的商品详情提取上下文。短发与身高、比例与成品尺寸要分开判断。

### 2026-12-18 改件排序夹具与日结对账
- CI 中热门、综合和最新顺序突然一致，最高点赞为零。临时库只写入排序计数，每日 UTC 04:11 的对账会按真实互动行将其归零。
- 先核对失败附件 pocketbase.log 的「对账修正」时间与测试时间。本次修正点赞 41 条、收藏 26 条，错开时段原提交重跑通过。长期应隔离测试定时任务或补齐互动行。

### 2026-12-18 展柜切页测量与移动端预取

- 布局切换的清理函数在页面卸载时也会运行，逐个读取卡片边界会让切页等待同步布局。改在用户点列数按钮时读取旧位置，等高网格按行定位后只保留可见卡片，先读完再播放动画。
- 个人中心大量次级链接进入视口会触发后台预取。对照点击前的路由请求数、离开页面时的卡片测量数，另在设备上看绘制回调间隔。修改浏览器标识只验证样式分支，不能证明真机帧率。

### 2026-12-18 搜索返回与模型首图
- 搜索自动聚焦会触发通用手势的输入保护。只放行从搜索页边缘、输入控件外发起的返回，仍保留输入框内选字和弹层保护。验证普通返回、无历史和回退无动作三种路径。
- 搜索摘要要显式请求文件与集合标识，在服务端从首个文件生成缩略图。公开封面仍按名称、厂商和品番核对，避免串版。

### 2026-12-18 全屏看图逐级返回
- Android 外壳直接调用 WebView.goBack，只有组件状态的全屏大图会被系统返回跳过。打开时保留路由状态并增加同地址历史，切图不重复写入，主动关闭与系统返回共用一次历史回退。
- 验收连续两次返回，分别检查详情阅读位置、当前图片和上一级列表筛选。另测关闭按钮和 Escape 后返回，防止留下空记录。

### 2026-12-18 模型目录偶发截断
- 模型索引返回 200 但 Chromium 报 ERR_CONTENT_DECODING_FAILED，回退读取模型分页也可能中断，只剩 1000 或 3000 款。对同一公开目录分别指定 gzip 和 zstd，在生产 Caddy 2.4.6 上复现 zstd 分块错误。
- 模型两条路径仅用 gzip 并从通用压缩规则排除。验收要解析完整正文、比对总数并从搜索返回，不能只检查状态码和首屏张数。

### 2026-12-18 旧 WebView 打不开模型库
- 正式站脚本返回 200，去掉 AbortSignal.any 后走势请求在 fetch 前同步抛错，触发全页错误边界。更早的内核也缺少 AbortSignal.timeout，影响健康检查和资料加载。
- 在页面脚本加载前移除这两个方法并模拟走势 503，验证模型卡片、价格排序、组合词搜索与返回。只改 Android UA 无法覆盖内核能力差异。

### 2026-12-18 模型图鉴日期可见性
- 按发售日排序后能断言卡片包含日期，用户却看不到。图鉴会隐藏最后一个以外的 small，图源署名挤掉了日期。
- 日期排序单独显示发售行，用浏览器实际可见的 innerText 检查升降序，不能只断言 DOM 文本。

### 2026-12-20 模型检索的核验记录
- 症状：接入人工核验后，旧搜索和小乐用例同时返回资料不可用。
- 根因：旧夹具把所有匿名请求都当成商品分页，新集合拿到了错误结构。
- 对策：按集合分流测试请求，独立模拟空核验记录。真实读取失败不能解释成没有否定结论。

### 2026-12-18 空词搜索入口与组合标签
- 只带 tab 的入口会回到综合。服务端首屏和客户端恢复都要独立校验 tab，避免用 q 是否为空决定分区。浏览器覆盖空词进入、输入和返回。
- 连写词必须整串可拆，「鸡娘」未登记时会让前面的「御姐」也失效。将品类别名放到分词前，测试同一型号跨档案与图库命中，同时排除仅命中一组的型号。

### 2026-12-16 中文视觉检索
- 短提示里举例会让小视觉模型重复“重装甲”等示例，单字颜色也会被长度检查丢弃。分字段提取并归一颜色，首图标签与商品实测分开。对比同名不同版本必须绑定品番和首图摘要。
- 外文商品名替换过早会让官网校验与缩略图匹配失败。用原名核实后才生成中文展示副本，实时消息和历史读取走同一处理。机译别名不参与精确身份核验。
- 展示用标题会去掉外文限定版方括号。图库按清洗前身份摘要匹配，避免漏掉限定版；实测同时检查清单总数和连接公开档案后的有效标签数。

### 注销与封禁令牌（2026-12-16）

- 对刚被封禁的测试账号请求注销，实际收到 401。封禁已轮换 tokenKey，认证中间件先于业务处理拒绝请求。验证时同时确认用户记录仍在，管理员则用有效令牌检查 403。
- 菜单行使用 button，统一排除按钮会使侧滑只在空白区域生效。边缘起手仅给列表按钮例外，短划和长划分别用浏览器触屏验证。
- 全站搜索与改件发现的历史在本机分开存放，返回快照也可能含关键词。暂停记录时同步停写、清理两套历史与对应快照，保留草稿和会话。

### 移动端连续浏览（2026-12-16）

- 固定悬浮入口会压住靠右的开关。仅查页面宽度无法发现，需在底栏与悬浮入口均挂载后核对触点。设置、隐私和关于页通过 hideRoutes 避让。
- 本机投稿混入、过滤推广与去重都会改变可见条数。以服务端页码判定末页，自动续页限制同一位置的连续请求，保留手动入口。

### 社区审核与筛选（2026-12-16）

- 举报队列调用 listRows 只能取前 200 条，积压时老记录不可达。队列按创建时间和 ID 稳定分页，处置后重新读取总页数。
- 帖子 modNote 会进入作者通知，不能拼接举报人补充说明。审核记录、举报人结论和作者可见原因分开验证。
- 恢复搜索快照只匹配关键词仍可能回填失效分类。核对标签页并按当前品类白名单校验，异常值放弃恢复。

### 社区运行与提醒（2026-12-16）

- 移动端趋势图首屏全零可能只是横向列表停在最早的一周。挂载时定位到最新一天，切换指标保留用户滚动位置。
- 只测网页返回成功会漏掉后端中断。用隔离代理断开再恢复健康接口，跨过探测缓存窗口核对 200、503、200。
- 私信限频拒绝后还会记一次匿名汇总，原测试只数 SQL 次数会误报。断言拦截记录类型并用真实数据库复核计数。

### 2026-12-16 社区并发与封面
- 隔离压测中，384 MiB 容器仅设置 Go 软内存目标仍会被系统终止。测试要覆盖浏览器到 API 和详情页二次查询两条路径，按轮比对内核 oom_kill 增量与订阅断开数。
- 限制代理上游连接时要单列实时流，否则长连接会长期占用名额。集合压缩只匹配记录 GET，验证时同时检查压缩头和 SSE 实际收发。
- WebP 列表预览要用 PB 真实记录 ID，不能用 withId 替换后的 legacyId。命中缓存仍须匿名核验文件可读，避免删除后持续提供旧图。
- 千人复测要核对账号去重数、订阅过滤与请求节奏。重复运行即使 oom_kill 为零，内存接近上限也可能出现查询超时。检查审核日志和待完成请求，不把超时中止的轮次算成功。
- 分页新增索引会影响同时间记录的隐式顺序。显式用真实记录 ID 决胜，并在真实库核对相邻两页无重复、无遗漏。

### 帖子图片带宽（2026-12-16）

- 区分图片字节数和请求耗时。用同一张图比较已有缩略档、压缩封面和带 ETag 的请求，在本地回环中压缩可减少带宽，增加的代理与校验也会影响耗时。
- 首张图片如果同时加载详情档和缩略档，即使浏览器有缓存也会发出两个不同 URL 的请求。多图测试要核对首次展示和切换后的图片 URL，并检查授权失效后不返回缓存体。

### 2026-12-16 成品采集脚本与多图核对

- Node 直接执行采集脚本时报 mock/users 无法解析。原型号数组依赖带有无扩展名导入的界面样例文件。型号常量独立到 mock/kits.ts，旧入口保留重导出，直接跑一次导入并重复验证新增为零。
- INART 目录首图是小图，详情的大图在独立区块。只选单品区块，不收价格、导航及推荐商品图片。Good Smile 商店同时销售多家产品，供应商与详情制造商均须核验。

### 2026-12-16 多品牌商品目录

- 商店在说明里提到半英寸，解析成了 1/2 比例。正文只接受带 scale、比例或スケール的分数，标题和参数冲突时人工核对。
- 同一商店既销售自有品牌又有代理商品。按供应商别名分组，保留实际发布站署名。目录图片尺寸只作初筛，选图时检查实物、海报和配件，按原图摘要复核上传结果。

### 2026-12-16 增量清单与旧快照

- 新厂家已打包但前台筛选找不到。候选注册表和已发布厂商列表覆盖范围不同。打包时对清单内每个厂商检查 modelBrands，避免只核新增商品数量。
- 寿屋公开商品页既有旧版官网图片记录，又有私有多图清单记录。补充来源仅接收无外链图的快照，原官网图片沿用原校验。万代等级从清单保留，店铺 SKU 不写入厂商品番。

### 原生提醒和容量验证（2026-12-16）

- Android 模拟器、Gradle 与生产构建并行时，物理内存仍多也可能耗尽系统提交额度，JVM 报 Native memory allocation。检查剩余虚拟内存，单工作线程构建测试包，再在只读模拟器上安装验收。
- 订阅换令牌会与每账号五台设备上限冲突。仅在同一事务删除本人旧的原生端点并写入新端点，失败一起回滚。
- 封面即使有内容摘要也必须先匿名确认原文件可读，再决定是否返回 304，避免撤回后继续复用。
- JVM 与设备测试的旧域名预期不一致。设备端也要先拒绝 www 直接进入桥，再核对主域规范化后的路径和权限。

### 模型资料库复核后仍有暂缓项进入本地清单（2026-12-16）

- 先填入中文名、再跳过暂缓项时，已填名的条目仍留在字典里。打包前按最终复核结果排除全部暂缓编号，不能用名称存在与否代替通过状态。
- 发版前比对最终图库增量和暂缓编号。两者交集必须为空，并集必须等于固定候选清单，任一不符就停止发布并重新生成。

### 2026-12-16 · 全站桌宠与页面操作区

- 症状：全局挂载后，模型库和对话页仍无法操作桌宠。
- 根因：组件按路由提前返回，另有偏好写入失败会中断收起操作。
- 对策：由用户开关决定显示，软键盘弹起时临时避让，底部操作区通过默认定位留空。先更新会话状态，再尝试保存偏好，回归覆盖跨页和禁写场景。

### 2026-12-17 · 多图选款与多轮预算

- 症状：资料库里明明有新厂商商品，小乐却搜不到图片。只改预算还可能触发资料核对错误。
- 根因：原索引仅读基础清单，外观路径固定过滤成品。模型可能直接拿上一轮编号要求比对。
- 对策：共用 allCovers 并核验整组图片，按单图摘要复用，撤图即失效。追问无当轮候选却要求比较时只纠正一次计划，保留两次用量统计。
- 验收同时查看召回和最终首选。只验证有引用会漏掉模型沿用已放宽旧偏好的问题。

### 2026-12-17 · 模玩黑话与中文译名回查

- 症状：真实对话能推荐外文档案，下一轮“这款150块够吗”却查不到同款。
- 根因：模型把上一轮显示译名当完整搜索目标，译名与原文的装饰符、版本名不一致。
- 对策：从服务端历史中只取已引用的档案标识，按本轮公开快照回查。真实回归要断言前后同一档案和预算币种，不能只检查回复非空。

### 文字筛选与推荐菜单（2026-12-16）

- 去掉筛选底色时，带 .lm-input 的话题触发器仍会继承表单样式。仅在筛选行重置触发器，保留表单边界和键盘焦点。
- 三点菜单移到作者行后，窄卡会挤掉昵称。按卡宽收起头像，菜单跟随各卡实际高度定位，不随网格中最高的邻卡拉伸。

### 首页排序随手势收放（2026-12-16）

- 排序放在列表内会在频道隐藏后继续占位。排序与话题放入同一个受测量的频道栏，复用滑动和推位逻辑；撤销独立留在列表，避免收起后失去操作入口。

### 设置图标识别（2026-12-16）

- 圆圈外加八条短线在小尺寸下容易被认作太阳。齿轮使用连续齿形轮廓和中心孔，在 22px 实际尺寸下检查。

### 目录里的付款方式与商品版本

- 同款机娘被标成多个版本时，先比对原始选项。部分日文目录混用全角和半角括号，并将定金、全款、尾款放在同一组选项。用 NFKC 归一后只匹配已知付款文案，颜色、套装和未识别的多选项继续交给人工复核。

### 小乐闲聊与查档的语气不一致（2026-12-18）

- 症状：系统提示词已改，闲聊仍像客服，严肃回答也总带笑脸。
- 根因：规划器直接生成闲聊回复，跳过查档总结阶段。服务端在正常结束时还会自动补颜文字。
- 对策：两条路径共享口吻，工具协议与用户可见文字分开。测试覆盖直答、分段、无表情、分片清洗和中断。

- 聊天里出现材料名，术语卡容易诱导规划器转去讲教程。把闲聊口吻放在工具说明之后，按最后一条消息分清分享与求教。复杂颜文字验证要逐字分片并检查型号、引用和跨会话隔离。

- 直接在提示词中展示整排颜文字会诱导逐条模仿。直答可选情绪字段与正文分离，用真实多轮消息核对长度、重复和话题切换。

### 小乐跨平台评价与版本核对（2026-12-17）

- 症状：追问“这盒适合第一次素组吗”可能只答术语，把教程和体验算成两位作者，省略 Ver. 后也可能漏检。
- 根因：追问走闲聊，只有文本证据，没有按来源分类的数量，型号匹配依赖原样版本写法。
- 对策：重新检索前款，保留版本号和等级，分列体验和教程。实测连续追问、换款、缺证据、历史撤回以及站内外链接。

### 小乐全站档案与补充规格（2026-12-17）

- 症状：详情页已有材质、配件和成品尺寸，问小乐却查不到。仅核对总数无法发现此类缺失。
- 根因：检索读主表和视觉结果，遗漏同版发布清单的 info。套装和包装中的多个数字也容易误作柜高。
- 对策：按原始身份核验发布清单，逐款验字段和实际工具引用。独立标注的高度单独换算，页面价格不参与实时核价。

- 寿屋美国商品页也有其他制造商的商品。只凭域名会误认品牌，应核对 Manufacturer，冲突时保留登记档案并暂停主动推荐。

### 档案比对已经收到正文仍超时（2026-12-17）
- 症状：工具成功、供应商返回 200，流式正文到 15 秒被截断，或同一轮再次搜索立即失败。
- 根因：复杂档案比对沿用了计算工具的短时限，检索快照还缓存了被拒绝的 Promise。
- 对策：档案比对遵守整轮上限，首次读取失败清空缓存，成功后固定同一快照。真实验收要传入上轮引用并校验具体档案 ID。

### 图片与玩家标题不能跨来源补全（2026-12-17）
- 症状：相邻视图出现完全相同的武器词，包装插画也被计为实拍，紫色装甲被当作紫发。
- 根因：同款连续送图容易复制描述。宽泛颜色和图片近邻不能证明某个部位的颜色。
- 对策：批内不放同款图，核对返回数量，不符时整批弃用再分图处理。保留空标签，发色单独核对。评测入口和汇总星级不计入具体体验。


### 小乐检索中的否定与引用（2026-12-17）

- 症状：检索过滤否定词后，引用截不到原文否定句。规划器还可能把“别把甲当成乙”误解为排除甲和乙。
- 根因：事实匹配、证据截取和用户核对要求使用了相同语义。
- 对策：检索识别否定，证据摘录保留否定句。核对分句单独识别，另一个分句明确排除的条件仍保留。

- 生产 Web 默认只挂载 public-covers，父目录中的规格、品牌和评价会静默缺失。用独立只读子目录分发三份事实文件，验收要在运行容器内计算摘要。

- 线上多轮清空条件后旧工艺仍被带回，且无首选时混淆价格未知与超支。按最近一次用户重置切分规划上下文，无法确认预算内候选时按逐款结构化报价输出。
- 两款选购实际返回四个可引用档案时，下一轮可能按中文名误选另一版本。只在非点名筛选限制数量，下一轮按当时展示的档案 ID 核对。
- 一句两次引用同一档案仍属单款证据，按唯一编号判断。无首选也要核对工艺，商品页标价不等于可用于预算的报价。
- 清空历史也可能让模型误将“取消工艺限制”理解为排除工艺。在工具参数入口复核当前问题中的否定证据。

### 2026-12-17 小乐增量图库和实测

- 新款站内可见但补算为零。离线任务遗漏 live.sha256，按展示端相同的优先级合并摘要核验后的增量、厂商、基础清单。哈希和投票都先去重文件。
- 一篇实测可能先说系列印象再否定，或提到其他等级的旧款。对照目录和正文标题，排除对比段、转述与印象句，逐条保留证据指纹。建议还需对照玩家明确提出的摆放条件。

### 2026-12-17 小乐站内评论

只按直接关联或已公开帖的明确型号归档。相同作者、复制评论和附和回复不能重复计票。用真实无证据数据与隔离样本分别验收。规划器可能在完整型号后附上产品类型，只有类型与档案相符时才允许剥离，保留版本尾码。

### 2026-12-18 小乐同版追问与图库

用户追问指向已展示的具体档案时，重查其公开 ID。不能把上轮目标款数当成实际命中数，也不能用历史生成文本补齐本轮证据。精制版括号可省，品番尾码和版别不可省。网页与离线图库须共用来源校验，发布前用包含官网和官微的清单重跑配色检查。

### 小乐语义精排（2026-12-18）

- 单看语义相关度容易混淆机身颜色与发色。模型只能为已过滤候选排序，保留直接证据和多图核验，不能将分数当作档案事实。
- 全量单测与双线程精排并跑会造成争用，导致定时用例和精排请求超时。分开验收，保留超时回退，真实对话另断言实际进入精排。

### 小乐把「国内」当检索词（2026-12-19）

- 症状：用户说「国内小比例机甲」，小乐主推万代、寿屋；补一句「我不是说国内了吗」，下一轮改风格时产地又被丢掉。
- 根因：档案没有产地字段，规划器把「国内」塞进 any/traits 后静默落空（没有商品文本包含「国内」），工具层也没有可表达的产地过滤，只能按其它条件召回海外品牌。
- 对策：产地按品牌单独建模（origin.ts），search_models / search_appearance 做硬过滤；从用户原话逐句解析并跨轮继承，否定和「产地不限」可反转；工具层兜底补齐，最终写作再核对首选产地。回归见 `tests/lib/origin.test.ts`。

### 小乐联网选款的版本核对（2026-12-20）

- 网页标题「高达（限定版）」包含「高达」，只检查子串会让截短的提名指向普通版。核对搜索原文时检查紧随名称的版本词与尾码，回库时只认同品牌唯一完整名称。用限定版、重名、待核档案和实际 SSE 引用一起回归。

### 小乐单款联网不能依赖标签接口（2026-12-20）

- 联网提名后全部查库失败，原因是视觉快照还会读取未部署的标签核验集合。单款查档改用公开商品索引和同版规格检查，测试只允许搜索与商品查询。
- 网页把等级、比例、机体编号写在一起，站内可能分栏。只剥离档案能验证的字段，保留品番尾码与版别。实测要同时看搜索请求、模型复核和引用 ID，避免把旧路径命中算作联网成功。

### 照片确认并发与压测口径（2026-12-21）

- 本机 100 账号共用一个页面，首个上传请求等到 23 秒后才发出。拆分浏览器上下文，分别记录首传、落库、展示解码和高清确认的整批最慢值。
- 分上下文后同一时刻对对象端发起大量 Range 读取，确认返回 502。进程内最多同时校验 64 个对象后复测 100 批通过，仍须在真实网络验收耗时。
- 首页依赖图新增一个上传模块即超限。共享媒体出口在藏品保存时动态加载直传模块，避免增加首页静态依赖。

### 新照片桶的 OSS 签名版本（2026-12-21）

- 旧桶能用 V1 不代表新桶接受同一签名。照片单独按公网地域域名生成 V4，上传策略签 Base64 字符串，校验和清理分别绑定 GET 和 DELETE。
- [阿里云迁移指引](https://help.aliyun.com/zh/oss/developer-reference/guidelines-for-upgrading-v1-signatures-to-v4-signatures/)与 SDK 固定时间样例交叉核对，不能用回环对象服务代替真桶验签。

### 改件上传回归的加工任务接口（2026-12-21）

- verify-storage-guards.mjs --web 签发 GLB 票据成功后，直接 PATCH upload_jobs 会返回 404。迁移 1798200000 已收紧直接写入。
- 本轮用临时库按 worker/pb.mjs 走 claim 和带 leaseToken 的 settle，原播放与删除断言通过。旧验证脚本仍需单独更新。

### 照片启用 CDN 鉴权后的读取与刷新

- 症状：私有回源已通，普通文件 URL 仍收到缺少 auth_key 的 403。
- 原因：回源授权和访客签名独立。A 方式的签发时间再加控制台配置时长才是到期时间。
- 对策：页面存稳定读取入口，每次加载检查绑定再签发，刷新仅提交不带签名的文件 URL。部署脚本与 Docker 构建参数同步检查，服务端密钥绝不加入构建参数。

### 小乐讨论与单款推荐分流

- “帮我搜一下这款的缺点”曾被识别为重新选款，回答只给商品名称。先区分讨论和明确选款，指代前款时沿用已核对的档案 ID，网页查询词由规划器根据上文补齐。
- 一轮同时查网页和站内时，工具循环最后一条结果可能只剩档案。把网摘保留在本轮服务端会话里，分开编号，SSE 只回传检索状态与正文引用。测试覆盖无档案、有前款、禁网、搜索失败和单款推荐。

### 小乐附件与长期偏好分离

- 公开库规划器会重组对话并发起外部搜索，直接拼入图片或展柜会丢失图片块，且可能把私人字段送往搜索。仅本轮使用的附件在模型请求前组装，跳过公开检索，消息表只记文字与类型。
- 偏好用独立的一人一行记录，不能覆盖养成数据。真实临时库回归须验证其他账号读写拒绝、属主不可转让、清除后不再可读。切换账号时中止生成，清除会话、附件和列表，忽略旧请求返回。识图和柜内摘要不能依赖聊天历史重放。

### 模型报价跨日显示（2026-12-23）

- 零点到日采之间三平台全空，原因是用当天一行同时决定三个平台。卡片分平台查最近有效记录并显示原日期，历史和当日排序不沿用旧价。

### 展柜公开范围与个人信息保护（2026-12-23）

- 仅隐藏卡片会遗漏文件直链、旧缩略图、关联留言与统计接口。用本人、另一账号和匿名读者复测私密、公开、撤回三个阶段。带会话的图片只能发往受控端点。
- 公开分享页按匿名身份读取，不能因当前设备登录过柜主就合入本机副本。新草稿按账号隔离，不把无归属的历史草稿自动交给下一位使用者。
- 撤回公开要同时撤销审核任务，处理异步结果时复核版本和父记录范围。已进入模拟处理的稿件仍占预扣，不应为了匹配旧预算断言而退回这笔额度。

## 个人信息申请与自助交付

- 查阅以服务端当前身份限定归属，按类别逐字段选择。管理队列只返回申请所需记录，用户侧查询从 SQL 投影就排除处理人和内部依据。分页、切号和下载都需单独回归。
- 办理记录与实际数据操作分离。每次写入在事务中校验角色、所有权、状态和版本，重复提交不得覆盖历史。用过期、未到期和未结案样本一起测试清理，含关联事件。

## 巡查与履职记录

- DB-IP 的 CSV 校验值对应解压后的原始字节。先验摘要再解析，不用压缩包或换行转换后的摘要替代。属地读取只在公开主页服务端导入，放进通用用户接口会增加首页依赖。
- 网关日志新增字段须同时核对部署镜像与测试镜像。旧版 Caddy 不支持 log_append，检查真实请求写出的字段与敏感头过滤，不能只查 Caddyfile 文本。

- 工作日按服务器北京时间计算，首页其他 UTC 指标不能当作巡查记录。读取、机审、登记演练和清空队列都不能代替本人确认。显示数据异常时应报告读取失败，不把未知当成零。
- 未结事项与办结流水按同一事项编号保留，先验证超过保留期的未结、刚结和到期三类记录。临时库测试在启动实例前注册关库回调，确保 Windows 删除数据目录前释放 SQLite 文件锁。
