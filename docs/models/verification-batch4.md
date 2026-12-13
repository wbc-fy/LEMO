# 第四批（batch-4）PG 来源核对记录 — 2026-12-14

本文件记录 [batch-4.json](batch-4.json) 的 5 条 PG 档案。**5 条全部逐条打开万代取说页核对一致**，不是抽样；但仍只覆盖这 5 款，不能代表整个 PG 系列。

## 方法

- 用 HTTP 抓取每条 `source` 指向的万代取说页，页面均返回 200。
- 逐条比对页面标题中的系列与比例、`品番`、`発売日`、`ブランド`，以及日文商品名是否与档案的 `nameJa` 一致。
- 只登记页面事实，不转载图片、说明书或介绍正文；`rights=facts-only`、`publication=pending` 不变。
- 只收页面精确到日的发售日。页面只写"某年某月発売"的 PG 商品一律不进本批（见文末"未收录"）。

## 核对结果（5 条，全部一致）

| # | 来源页 | 品番 | 页面标题（日文名） | 页面发售日 | 结论 |
| --- | --- | --- | --- | --- | --- |
| 1 | [detail/1056](https://manual.bandai-hobby.net/menus/detail/1056) | 2251374 | PG 1/60 ストライク フリーダム ガンダム | 2010-12-11 | 一致 |
| 2 | [detail/1057](https://manual.bandai-hobby.net/menus/detail/1057) | 2266770 | PG 1/60 RX-0 ユニコーンガンダム | 2014-12-13 | 一致 |
| 3 | [detail/1059](https://manual.bandai-hobby.net/menus/detail/1059) | 2408772 | PG 1/60 ガンダムエクシア | 2017-12-02 | 一致 |
| 4 | [detail/1060](https://manual.bandai-hobby.net/menus/detail/1060) | 2440860 | PG 1/60 ダブルオーガンダムセブンソード/G | 2018-12-15 | 一致 |
| 5 | [detail/1066](https://manual.bandai-hobby.net/menus/detail/1066) | 2530615 | PG UNLEASHED 1/60 RX-78-2 ガンダム | 2020-12-19 | 一致 |

## 备注

- 第 5 条的日文商品名在页面上带产品线前缀 `UNLEASHED`，档案只去掉已单列的系列与比例，因此 `nameJa` 记为 `UNLEASHED RX-78-2 ガンダム`，`version` 记为 `PG UNLEASHED 2020 年发售版`。
- `RX-78-2` 现有 RG 初版、RG Ver.2.0、MG Ver.3.0 和本条 PG UNLEASHED 共 4 条同名不同系列记录。检索返回全部候选并要求区分系列或比例，不按排序猜选；测试里对应断言为 4 条。
- 全库现为 RG 24 / MG 26 / HG 50 / PG 5，共计 105 款。PG 样本仅 5 款，不代表 PG 系列覆盖率。

## 未收录

以下真实 PG 商品在取说页只写到"某年某月発売"，没有日，按本批"只收精确到日"的规则**未纳入**，也没有用月初或月末补日期：

- [PG 1/60 ガンダムMk-II(ティターンズカラー)](https://manual.bandai-hobby.net/menus/detail/1054)，品番 1112816，页面写 2002 年 7 月発売。
- [PG 1/60 ガンダムアストレイ レッドフレーム](https://manual.bandai-hobby.net/menus/detail/655)，品番 2038041，页面写 2009 年 3 月発売。
- [PG 1/60 RX-78-2 ガンダム](https://manual.bandai-hobby.net/menus/detail/985)，品番 1060625，页面写 1998 年 11 月発売。

这三条只作为"为什么不加"的证据，不进入任何清单或检索。
