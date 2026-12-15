# 模型资料库

## 身份与适配

一条 `kits` 是一个发行版本，关联一律用 `kits.id`。机体编号只用于浏览同机体版本，不能将适配关系自动扩展给其他版本。商品名含等级或版本，厂商与品番组合、非空 JAN 各有唯一索引。旧库如已有同名商品，迁移保留原行与关联，运营须核对后补资料。展柜及笔记各自可选一个主型号。教程沿用笔记标签 `#教程`，预拼装资产的 linkedModelId 保持独立。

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

## 运营流程

在后台内容的机体索引里，选择批量导入与收录申请。导入 JSON 数组，每批最多 100 行。字段见 `kitInputSchema`，编号、日期和价格均为字符串。先校验整批，顺序写入，遇到远端错误会停在该行，已成功行保留，重试自动跳过已存在行。不会用外部数据更新已有商品。待处理申请不是可信来源，管理员核对后新建或补全商品，再处理申请。申请名与标准名称不同的条目应先确认具体版本。

## 国产模型和购买入口

2026-12-15 收录 40 款国产模型。核金重构 7 款、和模线 8 款、酋长大陆 5 款、摩动核 20 款。商品事实和条码参考逐条保存在 sourceUrl、janUrl。参考来源含 Hpoi、蜜蜂自营和摩动核目录，未取得授权的照片不入库。拼装和成品使用 productType 区分，不根据等级推断。包含预告商品，收录不代表在售。

运行 node scripts/collect-kits.mjs 读取摩动核[拼装](https://www.mdhtoy.com/MNP.html)及[合金成品](https://www.mdhtoy.com/MNQ.html)目录，各请求一次。仅解析品番和标题，略过敬请期待，按品番去重。在空目录运行时请给脚本传入绝对路径。输出 kit-review-1.json 等文件，每份至多 100 行，不覆盖同名文件。核对版本、来源并确认使用许可后走后台导入。其他三家目前为逐条核对录入。

主条码 jan 沿用原列名，支持 EAN-13。extraBarcodes 可录入同一版本的其他 13 位条码，空格分隔。批量导入按主码和其他包装码去重。仅主码有数据库唯一索引，单独修改其他包装码时需先查重。扫码使用本机图片选择器和本地解码，只有数字进入查询，不上传照片。多条匹配须由玩家选择。

运营核实店铺、规格和商品版本后可填 pddGoodsId，仅接受数字。没有 ID 时跳转拼多多搜索，若外部页面要求登录或打开应用可复制搜索词。不采集用户订单、报价或库存。

## 产品图来源和署名

后续采集使用 `$lemo-official-models`。先查微博、小红书、哔哩哔哩的品牌原帖及厂商官网，核对账号主体、品番、配色、版本和图中实物。优先用官图，缺图时可使用逐款核实的第三方商品图。列表标明实际图源，详情将封面出处与官方发布分开。无法核实的图片留空。记录原帖、作者、核验日期、权限与缺口。仅有原帖不能计作已展示首图。

2026-12-15 核对 46 款。摩动核官网 20 款，BANDAI SPIRITS 商品页 6 款，大漫匠、和模线、酋长大陆官方动态或视频共 5 款，核金重构微博原帖 3 款。其余 12 款待核。视频只提供原帖入口，不将多款演示、试模件或其他版本截图用作首图。

运营可在商品编辑里填 photoCredit 和 photoSourceUrl，将默认入口替换为核对过的原始发布页。只有来源链接时，页面展示图源和跳转入口。获得许可后再上传 photo 文件并按约定署名。上传后不再借用资料站作为图片作者。换图时同步核对这两个字段，第三方封面保留对应商品页，不冒用厂商署名。授权凭证与原始素材放私有存储。

每款图库最多 9 张。首张为封面，后台可点选其他图片移至首位。同一图库共用一组署名与来源，提交时图片和元数据一起保存。修改图库时浏览器会重新读取保留的原图并按当前顺序重新上传。单纯编辑文字不会重新上传。移除全部图片后，如仍有外部来源，请核对图源名称与对应页面。站内列表和详情分别取 640、1080 档，原图由全屏查看器加载，WebP 沿用站内直读策略。

## 首图与本机核对

资料库以图库首张为封面。点封面进入对应版本的详情页。正式环境通过后台上传获准使用的照片并维护署名。没有图片时仍能搜索和进入详情，不用外链按钮填充图片区。

本机模拟数据可用忽略提交的 .env.local 内 LEMO_LOCAL_KIT_PREVIEWS 配置商品编号到链接预览的 JSON 映射。每项为两元素数组，依次为 HTTPS 缩略图和商品页 URL。当前为摩动核官网 20 款、Hpoi 20 款、Newtype 5 款、USA Gundam Store 1 款。应龙号两版共用商品页本体图。官网预览按品番核对 [image, page]，第三方预览按记录 ID 核对 [brand, name, productNo, image, page] 并独立署名。将数组 JSON.stringify 后的 UTF-8 SHA-256 十六进制摘要与 src/lib/kitPreviews.ts 比对。若原站更新，先复核页面和图片再更新摘要。图库已上传时优先显示上传图。分享缩略图仅在模拟模式的回环地址使用，浏览器直接访问原站图片，可能因网络或原站变更失效。勿将预览清单、第三方图片或包含未授权图片的截图提交到公开仓库。

## 升级和回退

先备份数据库与文件，再依次执行迁移 1799100000、1799200000、1799300000、1799400000，最后切换 Web。旧前端不写关联列时不会影响既有关系。应用回滚只需恢复旧前端，保留数据表。迁移 down 会移除新增字段和图片，遇到已有申请或绑定时拒绝运行，禁止在有用户数据的环境直接执行。需要恢复旧数据结构时使用部署前备份。
