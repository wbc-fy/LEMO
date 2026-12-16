# 模型资料库

## 身份与适配

一条 `kits` 是一个发行版本，关联一律用 `kits.id`。机体编号只用于浏览同机体版本，不能将适配关系自动扩展给其他版本。商品名含等级或版本，厂商与品番组合、非空 JAN 各有唯一索引。旧库如已有同名商品，迁移保留原行与关联，运营须核对后补资料。展柜及笔记各自可选一个主型号。教程沿用笔记标签 `#教程`，预拼装资产的 linkedModelId 保持独立。

## 厂商和产品线

- 资料库先选厂商，再从该厂商完整索引中按产品线筛选，之后叠加搜索、类型和等级，最后分页。菜单显示该厂商系列总数，跨系列产品可以同时归入父子系列，合计不一定等于厂商总数。扫码清除所有筛选。
- 分类规则在 src/lib/kitLines.ts，优先用商品编号，名称、别名和品番用于补充。寿屋按 [官方拼装目录](https://kotobukiya-us.com/collections/main-plastic-models) 的 series、[官方成品目录](https://kotobukiya-us.com/collections/figures) 的 brand 及比例手办分类核对。2026-12-15 记录的商品链接末段编号见 src/lib/kotobukiyaLines.json。补录新品若只有角色名，应从对应分类页核对编号后更新索引。世界树 YGGDRASIS 同时出现在女神装置和世界树。无证据的商品保留在其他系列。
- 万代的高达拼装可继续按等级筛选。已核对的非高达字样机体按说明书品番识别。食玩来自 [万代 Candy](https://www.bandai.co.jp/candy/brand/brand99/index.html)，当前只取 FW GUNDAM CONVERGE CORE 的单体成品，不拆整盒套装。这些涂装成品可能需简单组装。

## 首批事实来源

日本时间 2026-12-15 核对。中文名和简称是站内检索用译名。日本含税标价来自商品页，可能随厂商调价变化。说明书品番与 JAN 分列。条码只代表已核对的包装，其他再版可能使用新码。官方图只链接到来源页，后台仅上传有权使用的图片。

|版本|说明书品番|商品页及含税标价|JAN 参考|
|---|---|---|---|
|MG 自由高达 Ver.2.0|[2316367](https://manual.bandai-hobby.net/menus/detail/624)|[5390 日元](https://www.bandaispirits.co.jp/products/search/detail.php?grp_id=5325&prd_id=4549660048831000)|[4549660048831](https://www.amiami.jp/top/detail/detail?gcode=TOY-GDM-2958-R)|
|RG 自由高达|[2143383](https://manual.bandai-hobby.net/menus/detail/945)|[3080 日元](https://www.bandaispirits.co.jp/products/search/detail.php?grp_id=5325&prd_id=4543112716255000)|[4543112716255](https://www.amiami.jp/top/detail/detail?gcode=TOY-GDM-1435-R)|
|HGCE 自由高达|[2304000](https://manual.bandai-hobby.net/menus/detail/463)|[2200 日元](https://www.bandaispirits.co.jp/products/search/detail.php?grp_id=5325&prd_id=4543112967275000)|[4543112967275](https://shopping.yahoo.co.jp/products/56816422b0)|
|MGEX 强袭自由高达|[2583176](https://manual.bandai-hobby.net/menus/detail/646)|[17050 日元](https://www.bandaispirits.co.jp/products/search/detail.php?grp_id=5325&prd_id=4573102633682000)|[4573102633682](https://www.sofmap.com/product_detail.aspx?sku=23956390)|
|RG 强袭自由高达|[2211988](https://manual.bandai-hobby.net/menus/detail/950)|[3850 日元](https://www.bandaispirits.co.jp/products/search/detail.php?grp_id=5325&prd_id=4543112851390000)|[4543112851390](https://www.sofmap.com/product_detail.aspx?sku=12172247)|
|MG 强袭自由高达|[2000728](https://manual.bandai-hobby.net/menus/detail/545)|[5720 日元](https://www.bandaispirits.co.jp/products/search/detail.php?grp_id=5325&prd_id=4543112480835000)|[4543112480835](https://www.amiami.jp/top/detail/detail?gcode=GDS-5529A-R)|

## 定时采集与自动扩库

后台「内容 → 机体索引 → 厂商与自动采集」按厂商统计最近一次收录数、新增量、未配置首图数、待核与异常，点击可回溯来源。真实环境以管理员实时身份校验，模拟环境仅在本机启用 LEMO_LOCAL_SYNC_PANEL=1 时可访问 /kits/sync。缺图数按配置统计，外站失效仍需浏览器核实。点击立即采集会在共享目录创建对应模式的 .request 标记，需要 Web 对该目录有写权限及同模式常驻进程，排队约十秒后由空闲进程接手。只读挂载只能看报告。网页不直接执行采集脚本。

- 使用 Node 22.13+，在项目根目录运行 `npm run models:sync` 单次采集，或 `npm run models:watch` 启动一个常驻进程。启动时立即执行，结束六小时后再次执行。关闭进程即停止，重启机器后需通过进程管理器重新启动。也可让现有定时器每六小时调用单次命令，二者选一。默认只写本机模拟快照。
- 资讯取核金重构、和模线、酋长大陆的新浪公开时间线，复查原帖号、固定 UID、作者名与日期，只采集明确的新品、出货、展会和改良信号。每家每轮最多检查 12 条候选详情，新增限最近 180 天。保存最近 200 条自动资讯。人工稿 `src/lib/modelBriefs.json` 优先。首次打开和窗口重新获得焦点时刷新。未取得可稳定核验的其他平台数据时不接入。
- 官网目录包括摩动核 MNP 和 MNQ、[万代说明书](https://manual.bandai-hobby.net/)、[寿屋美国官方商城拼装](https://kotobukiya-us.com/collections/main-plastic-models)和[成品](https://kotobukiya-us.com/collections/figures)、[藏玩阁](https://www.cangtoys.com/)拼装模型、拼装机娘、成品机娘与变形机甲。万代先收有明确比例和等级的拼装款，逐条对照详情品番，保留日文名称和可用的英文名。寿屋用完整商品标签，不把商店编号当条码。万代说明书缩略图不可直接显示，新商品须同时在 BANDAI SPIRITS 商品目录核对唯一同名版本及图源。标题有差异或同名再版时转待核。原站封面仅供回环地址预览。
- 万代、寿屋每轮先查首页，再按各自游标补一页。启动时可加 --backfill，首轮每个分页目录最多补七页；后续恢复每轮一页。历史页读取失败停在该页，末页后下轮重新从第二页开始。快照保留历史商品，待核和异常展示最近一轮。
- 资料站来源在 src/lib/modelSync.ts 的 companies 配置，含核金重构、和模线、酋长大陆、无限维度、将魂姬、模寿、藏道模型、御模道、橘猫工业、蜗之壳、无限新星。每家每轮取 Hpoi 厂商页前 10 个商品链接，核对单品页地址、名称、制作方及属性。仅提取商品事实，不取 Hpoi 图。无首图的新候选会进入最近一次采集报告，运营核对本体图后通过批量导入收录，已有型号保持可搜索，历史快照中的旧图链读取时清除。配件、多版本及不能判断类型的商品列入待核。外部编号不能当品番或条码。按稳定 ID、资料链接、厂商品番及规范名称去重，只新增，绝不根据上游缺失删除旧型号。首批旧记录的第二来源在脚本中排除。
- `LEMO_SYNC_DIR` 指定采集进程与 Web 共享目录（默认项目根目录下的 `.model-sync`，不进入 Git 或镜像）。模拟环境使用 mock.json，真实后端使用 pb.json。每轮同目录先写临时文件再替换，单源失败保留旧数据，其余继续。对应的 .report.json 给出本轮新增数、待核项与异常，待核条目只供运营核对，再走下方导入。管理员应定期检查报告与图片可用性。采集器仅记录受限域名下的首图地址，不转载图片，外链可能失效。只有本机模拟网页会请求这些缩略图。
- 接入独立的 PocketBase 时，在采集进程内配置 LEMO_SYNC_PB_URL、LEMO_SYNC_USER 和 LEMO_SYNC_PASSWORD（站内管理员，权限以 self-flags 实时校验，不要使用超管，不给 Web 注入）。运行 `npm run models:sync -- --pb --watch`。启动前确认 URL 为目标库并已完成 kits 迁移。正式库只新增型号事实，不上传未授权图片。删除已采集的行后保留 pb.json 以避免自动重建。不同数据库不要共用快照目录。容器部署时将同一目录只读挂载到 Web 并设置 LEMO_SYNC_DIR，单独运行采集进程。此命令会写库，未经授权不要指向生产环境。
- 公开只读接口 `/api/model-sync` 不接受采集参数，不发起外部访问，不返回待核清单、图片地址或凭据。正式模式只返回资讯，型号由既有 PocketBase 搜索分页读取。无快照时使用人工资讯和原资料库。停用可停止进程并移走快照，已写入数据库的型号保留。

## 运营流程

在后台内容的机体索引里，选择批量导入与收录申请。导入 JSON 数组，每批最多 100 行。字段见 `kitInputSchema`，编号、日期和价格均为字符串。先校验整批，顺序写入，遇到远端错误会停在该行，已成功行保留，重试自动跳过已存在行。不会用外部数据更新已有商品。待处理申请不是可信来源，管理员核对后新建或补全商品，再处理申请。申请名与标准名称不同的条目应先确认具体版本。

## 国产模型和购买入口

2026-12-15 收录 40 款国产模型。核金重构 7 款、和模线 8 款、酋长大陆 5 款、摩动核 20 款。商品事实和条码参考逐条保存在 sourceUrl、janUrl。参考来源含 Hpoi、蜜蜂自营和摩动核目录，未取得授权的照片不入库。拼装和成品使用 productType 区分，不根据等级推断。包含预告商品，收录不代表在售。

运行 node scripts/collect-kits.mjs 读取摩动核[拼装](https://www.mdhtoy.com/MNP.html)及[合金成品](https://www.mdhtoy.com/MNQ.html)目录，各请求一次。仅解析品番和标题，略过敬请期待，按品番去重。在空目录运行时请给脚本传入绝对路径。输出 kit-review-1.json 等文件，每份至多 100 行，不覆盖同名文件。核对版本、来源并确认使用许可后走后台导入。此命令仍保留用于手动比对，自动采集使用上方定时任务。

主条码 jan 沿用原列名，支持 EAN-13。extraBarcodes 可录入同一版本的其他 13 位条码，空格分隔。批量导入按主码和其他包装码去重。仅主码有数据库唯一索引，单独修改其他包装码时需先查重。扫码使用本机图片选择器和本地解码，只有数字进入查询，不上传照片。多条匹配须由玩家选择。

运营核实店铺、规格和商品版本后可填 pddGoodsId，仅接受数字。没有 ID 时跳转拼多多搜索，若外部页面要求登录或打开应用可复制搜索词。不采集用户订单、报价或库存。

## 产品图来源和署名

后续采集使用 `$lemo-official-models`。先查微博、小红书、哔哩哔哩的品牌原帖及厂商官网，核对账号主体、品番、配色、版本和图中实物。优先用官图，缺图时可使用逐款核实的第三方商品图。列表标明实际图源，详情将封面出处与官方发布分开。无法核实的图片留空。记录原帖、作者、核验日期、权限与缺口。仅有原帖不能计作已展示首图。

2026-12-15 核对 46 款。摩动核官网 20 款，BANDAI SPIRITS 商品页 6 款，大漫匠、和模线、酋长大陆官方动态或视频共 5 款，核金重构微博原帖 3 款。其余 12 款待核。视频只提供原帖入口，不将多款演示、试模件或其他版本截图用作首图。

运营可在商品编辑里填 photoCredit 和 photoSourceUrl，将默认入口替换为核对过的原始发布页。只有来源链接时，页面展示图源和跳转入口。获得许可后再上传 photo 文件并按约定署名。上传后不再借用资料站作为图片作者。换图时同步核对这两个字段，第三方封面保留对应商品页，不冒用厂商署名。授权凭证与原始素材放私有存储。

每款图库最多 9 张。首张为封面，后台可点选其他图片移至首位。同一图库共用一组署名与来源，提交时图片和元数据一起保存。修改图库时浏览器会重新读取保留的原图并按当前顺序重新上传。单纯编辑文字不会重新上传。移除全部图片后，如仍有外部来源，请核对图源名称与对应页面。站内列表和详情分别取 640、1080 档，原图由全屏查看器加载，WebP 沿用站内直读策略。

## 首图与本机核对

资料库以图库首张为封面。点封面进入对应版本的详情页。正式环境通过后台上传获准使用的照片并维护署名。没有图片时仍能搜索和进入详情，不用外链按钮填充图片区。

本机模拟数据可用忽略提交的 .env.local 内 LEMO_LOCAL_KIT_PREVIEWS 配置商品编号到链接预览的 JSON 映射。每项为两元素数组，依次为 HTTPS 缩略图和商品页 URL。首批本机 59 款中，摩动核官网 20 款，其他经核对的第三方商品页 34 款，5 款待核。排除 Hpoi 图床与可识别的转载副本，不通过转存或代理复用。自动新增的型号也可独立核对第三方来源后配置。官网预览按品番核对 [image, page]，第三方预览按记录 ID 核对 [brand, name, productNo, image, page] 并独立署名。将数组 JSON.stringify 后的 UTF-8 SHA-256 十六进制摘要与 src/lib/kitPreviews.ts 比对。若原站更新，先复核页面和图片再更新摘要。优先级为已上传图库、逐款核验清单、可用的厂商目录预览。清单校验失败不得使用未经核验的替代链接。分享缩略图仅在模拟模式的回环地址使用，浏览器直接访问原站图片，可能因网络或原站变更失效。勿将预览清单、第三方图片或包含未授权图片的截图提交到公开仓库。

## 升级和回退

先备份数据库与文件，再依次执行迁移 1799100000、1799200000、1799300000、1799400000，最后切换 Web。旧前端不写关联列时不会影响既有关系。应用回滚只需恢复旧前端，保留数据表。迁移 down 会移除新增字段和图片，遇到已有申请或绑定时拒绝运行，禁止在有用户数据的环境直接执行。需要恢复旧数据结构时使用部署前备份。

## 公开封面清单与 OSS 发布

生产资料库使用私有 OSS 的 mod-parts/kit-covers/，由自有 CDN 签名分发。清单只保存型号、署名、原页面和带内容摘要的文件名，不接受站外图片 URL。列表、想买清单和首屏预加载使用配对的 -thumb.webp，详情取归档原图。来源页供点击查看，禁止把原页面当作图片回退。站内已有图库优先，本地 mock 采集核对与正式库隔离。

1. 素材保留在私有目录。每款准备 <id>.original.<format> 与 <id>.list.webp，index.json 为记录数组，包含 id、name、brand、productNo、site、page、format（jpeg/png/webp）、sha256（原图摘要）、list（缩略图字节数）。核对型号、版本、出处和权利范围。合并旧记录后生成全量清单。
2. 运行 node scripts/prepare-kit-oss.mjs 私有目录 批次名。输出位于 .model-sync/批次名。核对型号数、两倍文件数和摘要。只把 objects 内容发布至上述固定前缀，凭据由服务端注入。rclone copy 以包含 mod-parts/kit-covers/ 的目录为源、桶根为目标，使用 --no-traverse --no-check-dest，不能列桶。按 checks.txt 从签名 CDN 读回校验内容与类型。不要把 index.json 或任何凭据发布到桶。
3. 保存旧清单备份，将核对完成的最终清单保存为 catalog-gallery.json，原子替换到 Web 只读挂载 .model-sync/public-covers/ 下，在 publicKitCovers.ts 更新 coverDigest 并重发 Web。清单更换与代码切换需协调，摘要不符时停止出图。回滚时恢复匹配的清单与镜像。长期保留有引用的对象，不能按改件孤儿文件删除。

### 多图与参数

每一项以 file 为首图，gallery 依次列出最多 8 个同型号副图文件名。每张都要上传同文件名前缀的 -thumb.webp。图组共用 site 和 page，必须同源同版本。第三方图源链接和商品资料链接分别展示。原始目录图长边不足 900 像素时优先找高清来源，禁止插值放大。只有分辨率确实达到要求才统计为高清。

info 支持 scale、size、material、series、sku、contents、sculptor、price、date、age 和 finish，缺项省略。尺寸用成品尺寸，包装尺寸不能代替。价格附币种和口径。仅有预定月份时不写实际发售日。优先沿用已有数据库事实。出图前核对厂商品番、条码、变体和来源页。清单只进入 Web 只读挂载，不写入公开仓库。

打包工具接受 index.json 中的 gallery 数组，每个副图对象包含 format、sha256、list，按顺序读取 <id>.1.original.<format> 与 <id>.1.list.webp，依次递增。info 与 gallery 同级。核验最终清单摘要后更新 coverDigest。首图、全部副图及其缩略图均需读回校验。上一批 catalog-oss.json 留给旧版回滚。

### 小乐中文视觉索引

图库打包机使用本地 Ollama 及 `qwen3-vl:2b-instruct`。把核对过的清单放在工作目录的 `.model-sync/public-covers/catalog-gallery.json`。在项目根目录运行以下常驻任务，末尾可追加多个批次的 objects 目录。去掉 `--watch` 则只同步一次。

```sh
ollama pull qwen3-vl:2b-instruct
node scripts/kit-visual-index.mjs --watch .model-sync/批次名/objects
```

- 任务只走回环地址，端口默认 11434，可设置 `LEMO_VISION_PORT`。每轮完成后等待 60 秒再检查清单。先核对原图与缩略图的组合摘要，只有首图缩略图和商品名进入本地模型。旧版原图目录的 `<id>.original.jpeg` 等及 `<id>.list.webp` 也可用。
- 每个目录运行一个写入任务。按档案 ID、品牌、名称、品番、首图文件名及模型提示版本复用结果，清单移除的项会回收。处理期间原子替换 `visual-zh.json`，中断可续跑。失败退出码非零，常驻模式下下一轮重试。升级模型或提示后核对样本并检查成功数。
- 将生成的 `visual-zh.json` 和匹配的图库清单放在同一私有发布目录，沿用图库发布流程。两者均不入 Git。Web 仍只读挂载该目录，无需 GPU。只更新标签文件时原子替换，下一轮查询重新加载。更换图库清单仍按上文要求更新发布摘要。回滚标签时移走派生文件即可，原始档案和外文检索仍可用。
- 封面识别含主观判断，局部图、包装、背景色可能造成误判。视觉标签只辅助选型，不能代替尺寸、零件、价格等厂商资料。中文索引保留外文原名、品番和别名供匹配，引用卡从已核对记录提取中文信息和原文关键词。广告语或否定句里的关键词不表示商品一定有该特征。

## 成品厂商与自动扩库

厂商注册在 scripts/lib/makers.mjs，站内可信来源在 src/lib/modelSync.ts，产品线在 src/lib/kitLines.ts。增加厂商时同步补齐三处及 tests/makerSync.test.ts。成品采集器依赖开发环境的 sharp，使用 Node 22.13+ 与完整 npm ci。采集目录与发布环境分别隔离，生产账号只交给正式入库进程。

|键|厂商|首批目录|核对规则|
|---|---|---|---|
|ice|冰感工作室|Bow Tie Cat Toys|虫系列，多版本同页转待核|
|hot|Hot Toys|Hot Toys 日本|MMS / TMS，核对条码、系列号和大图编号|
|three|threezero|Toy Dojo|核对供应商和产品线，MDLX 与 DLX 分开|
|inart|INART|INART 全球官网|1/6 收藏人偶，区分订金与不同版本，使用详情大图|
|good|Good Smile|Good Smile US|黏土人、POP UP PARADE，目录与单品制造商一致|

### 采集与审核

- 运行 `npm run makers:scan -- --list` 查看各厂商启用状态、候选数、待核数和游标。环境变量 LEMO_MAKERS 接受英文逗号分隔的厂商键，例如 ice,hot，未指定时启用五家。更改后重启常驻任务，暂停不删除历史。
- `npm run makers:scan -- --only=ice,hot --limit=10 --backfill` 单独运行，按厂商限制本轮处理条数。先查第一页，再续查历史页。每个成功候选落盘并按商品页跳过，失败保留游标。限流时暂停对应域名。加 --retry-review 重试当前扫描页的待核项。直跑单厂不会写客户数据库或刷新主任务报告。
- `npm run models:watch` 在原有每六小时任务中触发采集，管理页的立即采集也由同一进程消费。可用 `npm run models:sync -- --makers` 单次联跑。厂商报告沿用管理员接口，未审核的图片及参数不会写进公开快照。成品目录不生成虚构的发售日或新品资讯。
- 在 LEMO_SYNC_DIR（默认 .model-sync）下的 makers/<键>.json 查看候选、来源、参数和异常。逐张核对 objects 中的原始照片和缩略图，保留型号、版别及署名。每款至少两张长边 900 px 以上的图片，不放大原图。只记录能确认的规格。条码与店铺 SKU 不混用。
- 在 makers/approved.json 按型号 ID 保存本批全部已选记录，包括要继续保留的成品。值例如 `{"name":"核对后的商品名","aliases":"原名及产品线","order":[2,1,3]}`。序号从 1 开始，首项为封面。name、aliases、info 为可选的核对修正。不得将该文件或原图提交到 Git。核对来源与使用范围后运行 `npm run makers:pack`，检查编号冲突、文件摘要和封面顺序。

### 发布与回滚

1. 以 makers/<摘要>/upload 为源，向私有桶根执行前述 rclone copy 目录上传。该目录仅包含已选文件和 mod-parts/kit-covers/manifests/makers-<摘要>.json。对照同级 checks.txt 验证每个签名 CDN 响应及图片类型，单独核对清单摘要。旧批次继续保留。
2. 在 src/lib/makerRelease.ts 固定摘要。将核验后的清单以同名放到对应 LEMO_SYNC_DIR/public-covers/ 下，采集进程和 Web 读取同一版本。与存量图库清单分开挂载，冲突时原库图片优先。更新 Web 前检查公开展示范围。回滚保留匹配的清单和镜像，新建的记录单独审核处置。
3. `npm run makers:import` 仅向本地 mock.json 增量导入。获得正式入库授权后使用 `npm run models:sync -- --import-makers --pb`，沿用管理员鉴权和只增不改规则，先确保 Web 已能读取该批图片。清单缺失或摘要不符时导入失败。不要在管理网页暴露上传凭据。

## 多品牌目录与批次审核

1. 以 Node 22.13 以上版本运行 `npm run catalog:sync -- --sources=good,toy --pages=1`。来源键在 src/lib/catalogRegistry.mjs 内，对应目录域名、图片路径和署名。每次更新首页并继续指定页数的历史目录，达到尾页后重置。来源可单独停用，不从其他域名重试受限请求。历史目录仍留在私有缓存中。
2. `npm run catalog:sync -- --offline` 只读已缓存的目录页并重建索引。LEMO_SYNC_DIR 下 makers/index.json 是所有候选，makers/catalog-report.json 记录各厂商数量。ready 仅代表目录声称有至少两张长边 900、短边 400 像素以上的图片，至少有一项参数且没有检测出混合版本或比例冲突。相同商品不同语言标题还需人工比对，不作在售、已核或已授权统计。
3. `npm run catalog:sync -- --sources=toy --prepare=5` 按厂商轮转，最多尝试五款，支持 `--brand=孩之宝`。默认跳过独立采集器管理的品牌。下载前核对商品页 canonical 和文件名，下载后校验格式、宽高及内容去重。目录被限流时保留旧数据并停止本轮对该站请求。定时采集需在现有 models:watch 进程显式配置 LEMO_CATALOG_SOURCES 为逗号分隔的来源键，每轮尝试十款。默认不开启。
4. 核对 makers/catalog.json 的 products、review 和 errors。人工借助公开目录核对的记录保留 evidence 为 catalog，详情页核对的记为 page。遇到无法核实的品牌、比例、配件、套装或包装占图，暂缓收录。检查后可指定来源及厂商搭配 `--retry-review` 重试。失败不会自动批准图片或写生产库。管理员报告展示已处理的单品，整站错误和未下载候选留在私有目录。
5. 沿用上节 approved.json、makers:pack、私有上传、摘要读回和本地导入流程。打包前将清单内新增厂商品牌去重写入 src/lib/releasedBrands.mjs，保留先前已入库品牌。登记目录与前台筛选分开，避免展示没有实际商品的厂商。新批次同时支持拼装和成品，旧清单缺少类型时沿用成品。公开使用前需核实来源及授权范围。

### 拼装清单补充规则

- Good Smile 的 MODEROID 必须在官网单品路径和品名同时确认产品线。按拼装导入，不转为成品。按版本逐项保存选图顺序。
- 寿屋仅接受官网数字商品页。万代补充来源限 Gunpla Style、G2B，需有比例、等级和对应标题。酋长大陆、无限维度可从 Gunpla Style 核对，记录实际来源。经销商货号不能直接充当官方编号。
- 补充商品以已选批次导入，独立采集器仍优先。仅核实了网页条码的记录保留在核对表和搜索别名中，正式扫码字段需另行确认。旧清单未提供等级时使用 other。

### 610 款型号的发布后导入

本批公开商品事实放在 `scripts/ops/kit-import/1800006100_catalog_facts.js`，不含图片文件。图库清单单独按摘要挂载。先核对站点版本、文件摘要、图库接口、备份和目标库，再将该文件单独复制到 PocketBase 容器的独立目录，用 `/pb/pocketbase migrate up --migrationsDir=<该独立目录>` 导入。此操作需要正式入库授权。不要把它加入服务启动迁移目录，避免 Web 版本就绪前出现无图记录。

对照迁移日志和导入前后清单，按编号、名称、来源或说明书链接及同厂品番跳过已有条目。再次执行由迁移历史去重。回滚时保留用户关联和已建记录。持续采集仍使用原有管理员账号。

### 拼装与成品分批补录

先核对新清单是否完整保留前 610 款，再核对 OSS 文件、签发接口和目标库。独立采集渠道之外的经销商记录在 `reviewedEditions.mjs` 按 ID 和发行版本匹配，仍需快照中对应厂商、来源和图片核验通过。加入新版本时保留历史映射，普通采集不能将未经审定的记录转为已审定。

获得授权并完成 Web 发版后，沿用上节的独立目录方式，每次只放当批文件。先运行 `1800006200_assembled.js` 导入 55 款拼装，逐项比对新旧记录后，再运行 `1800006300_finished.js` 导入 99 款成品。已有记录跳过，发现冲突或缺图暂停下一批。回退不删除用户已关联的记录。

下一轮从 764 款厂商图库扩至 952 款。逐项核对旧清单与图片后，按相同流程依次运行 `1800006400_assembled.js`（74 款）和 `1800006500_finished.js`（114 款）。每次导入前检查来源页和编号是否已存在，每批导入后比对原有记录摘要和新增字段，通过后再继续。
