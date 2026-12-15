# 第三批商品资料核验（2026-12-14）

[第三批档案](batch-3.json)收录 50 款 HG 1/144 产品，包含《水星的魔女》17 款和《铁血的奥尔芬斯》33 款。前两批与本批合计 100 个不同的万代品番。**本批 50 条已全部逐条打开来源页核对一致（见[核验记录](verification-batch3.md)），未发现需要修正或移除的条目。** 系列份额取决于本轮能核实的资料，不代表销量、受欢迎程度或全系列覆盖率；本批没有 PG。PG 覆盖另由 [5 款逐条核对的 batch-4](verification-batch4.md) 补入，全库现为 RG 24 / MG 26 / HG 50 / PG 5 共 105 款。

## 如何复核

每行 `source` 对应万代商品详情页。逐项比对页首系列、比例和日文商品名，核对「品番」「発売日」「ブランド」。以页面的品番标识产品，网址末尾数字只是页面编号。仅收录精确到日的发售日期，未用月初或月底填补缺失日期。举例而言，[风灵高达](https://manual.bandai-hobby.net/menus/detail/129)与[风灵高达改修型](https://manual.bandai-hobby.net/menus/detail/147)的品番分别为 2593849 和 2645142，日期分别为 2022-10-01 和 2023-03-18。

日文名仅去掉已单独登记的系列和比例。中文、英文及其他检索写法由编辑整理，供搜索匹配。英文拼写辅助参考[官方机体索引](https://en.gundam.info/about-gundam/series-pages/witch/mobile-suit/)及[万代商品目录](https://manual.bandai-hobby.net/)。发布日期指日本商品页所列日期，年版标签不证明再版、模具或接口差异。`checkedAt` 和 `updatedAt` 均指本地档案处理时间。

## 歧义与版本

| 搜索词 | 需区分的两条官方记录 | 处理方式 |
| --- | --- | --- |
| HG 迪兰扎、HG Dilanza | [2604765 古尔专用机](https://manual.bandai-hobby.net/menus/detail/130)与 [2604767 一般机或劳达专用机](https://manual.bandai-hobby.net/menus/detail/132) | 追问驾驶员、版本或品番。2604767 作为一款商品登记。 |
| HG 流星号、HG Ryusei-Go | [2314546 格雷兹改二](https://manual.bandai-hobby.net/menus/detail/771)与 [2359294 弗劳洛斯高达](https://manual.bandai-hobby.net/menus/detail/790) | 追问基础机体或品番。不可直接选排在前面的商品。 |
| 巴巴托斯高达 | [HG 1/144](https://manual.bandai-hobby.net/menus/detail/758)与[第二批 MG 1/100 档案](batch-2.json) | 确认系列或比例后再解析。另有第六形态、天狼座和天狼王，不能混为一个品番。 |

只收录书目式商品事实和检索词，不转载图片、说明书或介绍正文。2026-12-15 所有者批准本批 105 款以事实摘要（`public-domain`）进入 `docs/models` 正式索引；正式授权、审批人与逐文件哈希见 [models-authorizations.json](../../services/knowledge/corpus/models-authorizations.json)。各档案未声明任何改件适配关系，本表的区分示例也不计入 P4 实装证据或抽验数量。
