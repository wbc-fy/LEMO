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

## 升级和回退

先备份数据库与文件，再执行迁移 1799100000，最后切换 Web。旧前端不写关联列时不会影响既有关系。应用回滚只需恢复旧前端，保留数据表。迁移 down 会移除新增字段和图片，遇到已有申请或绑定时拒绝运行，禁止在有用户数据的环境直接执行。需要恢复旧数据结构时使用部署前备份。
