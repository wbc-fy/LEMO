# 第三批（batch-3）来源抽查记录 — 2026-12-14

本文件记录 [batch-3.json](batch-3.json) 的**抽样**核验，**不是全量核验**。结论只覆盖下表 16 条；其余 34 条只做了字段、格式、映射和去重校验，**未逐条打开来源页比对**。不得据此声称"50 款全部核验"。

## 方法

- 用 HTTP 抓取 `source` 指向的万代取说页，页面均返回 200。
- 逐条比对页面标题中的系列与比例、`品番`、`発売日`、`ブランド`，以及日文商品名是否与档案的 `nameJa` 一致（允许档案为检索需要而做的中英译名与别名）。
- 只核对页面事实，不转载页面图片、说明书或介绍正文；本记录也不改变任何 `rights` / `publication` 字段。

## 抽查结果（16 条，全部一致）

| # | 来源页 | 品番 | 页面标题（日文名） | 页面发售日 | 结论 |
| --- | --- | --- | --- | --- | --- |
| 1 | [detail/127](https://manual.bandai-hobby.net/menus/detail/127) | 2587102 | HG 1/144 ガンダムルブリス | 2022-08-06 | 一致 |
| 2 | [detail/128](https://manual.bandai-hobby.net/menus/detail/128) | 2587103 | HG 1/144 ベギルベウ | 2022-08-06 | 一致 |
| 3 | [detail/129](https://manual.bandai-hobby.net/menus/detail/129) | 2593849 | HG 1/144 ガンダムエアリアル | 2022-10-01 | 一致 |
| 4 | [detail/132](https://manual.bandai-hobby.net/menus/detail/132) | 2604767 | HG 1/144 ディランザ（一般機/ラウダ専用機） | 2022-11-05 | 一致 |
| 5 | [detail/144](https://manual.bandai-hobby.net/menus/detail/144) | 2620605 | HG 1/144 ティックバラン | 2023-02-11 | 一致 |
| 6 | [detail/147](https://manual.bandai-hobby.net/menus/detail/147) | 2645142 | HG 1/144 ガンダムエアリアル(改修型) | 2023-03-18 | 一致 |
| 7 | [detail/148](https://manual.bandai-hobby.net/menus/detail/148) | 2645143 | HG 1/144 ガンダムルブリスソーン | 2023-03-18 | 一致 |
| 8 | [detail/758](https://manual.bandai-hobby.net/menus/detail/758) | 2314532 | HG 1/144 ガンダムバルバトス | 2015-10-03 | 一致 |
| 9 | [detail/764](https://manual.bandai-hobby.net/menus/detail/764) | 2314538 | HG 1/144 百里 | 2015-11-14 | 一致 |
| 10 | [detail/781](https://manual.bandai-hobby.net/menus/detail/781) | 2350814 | HG 1/144 ガンダムバルバトスルプス | 2016-10-01 | 一致 |
| 11 | [detail/783](https://manual.bandai-hobby.net/menus/detail/783) | 2359216 | HG 1/144 ガンダムグシオン リベイクフルシティ | 2016-10-22 | 一致 |
| 12 | [detail/786](https://manual.bandai-hobby.net/menus/detail/786) | 2359219 | HG 1/144 ゲイレール | 2016-11-12 | 一致 |
| 13 | [detail/789](https://manual.bandai-hobby.net/menus/detail/789) | 2359293 | HG 1/144 モビルアーマーハシュマル | 2016-12-16 | 一致 |
| 14 | [detail/790](https://manual.bandai-hobby.net/menus/detail/790) | 2359294 | HG 1/144 ガンダムフラウロス（流星号） | 2016-12-10 | 一致 |
| 15 | [detail/795](https://manual.bandai-hobby.net/menus/detail/795) | 2359300 | HG 1/144 ガンダムバルバトスルプスレクス | 2017-02-11 | 一致 |
| 16 | [detail/796](https://manual.bandai-hobby.net/menus/detail/796) | 2359301 | HG 1/144 ヘルムヴィーゲ・リンカー | 2017-01-28 | 一致 |

覆盖范围：2015 年 2 条、2016 年 5 条、2017 年 2 条、2022 年 4 条、2023 年 3 条。档案中的 `品番`、日文名、发售日均与页面一致，未发现需要删除的重复来源或事实冲突，因此本批**没有删条目、没有改事实字段**。

## 未抽查的 34 条

剩余 34 条只通过以下自动化校验，均**不构成**对官方页面内容的核对：

- 字段齐全，`series` 仅取 RG/MG/HG/PG，`scale` 与系列映射一致；
- `canonicalId` 按 `bandai-<系列>-<比例>-<品番>` 生成且与 `scale` 自洽；
- `itemNo` 为 7 位数字，`source` 形如 `https://manual.bandai-hobby.net/menus/detail/<id>`；
- `releasedAt <= checkedAt <= updatedAt`；
- 与 batch-1/2 及批内无重复的 `itemNo` / `source` / `canonicalId`。

## 缺口

- **本批 50 条全部是 HG 1/144，没有 PG。** 任务原计划抽查"覆盖 HG 与 PG"，但本批数据里不存在 PG 档案，无法抽取。PG 覆盖已由[第四批 5 款](verification-batch4.md)**逐条**核对补入；全库现为 RG 24 / MG 26 / HG 50 / PG 5，共 105 款。本记录仍不把 batch-3 的任何一条写成"已核验"。
- **34 条仍待逐条复核。** 在补完之前，batch-3 的定位只能写作"来源已登记、16 条抽查一致、其余待逐条复核"。
- 抽查只比对页面事实，**未核验**改件适配、模具再版差异、盒绘或说明书内容，也未取得图文转载许可。
