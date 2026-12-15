# 第三批（batch-3）来源核验记录 — 2026-12-14

本文件记录 [batch-3.json](batch-3.json) 的 **50 条全量来源核验**：16 条在早前的抽样轮次核对，其余 34 条于 2026-12-14 本轮逐条打开来源页补核。**50/50 全部一致，未发现需要修正字段或移除的条目。**

## 方法

- 用 HTTP 抓取每条 `source` 指向的万代取说页 (`https://manual.bandai-hobby.net/menus/detail/<id>`)；本轮 34 条均返回 HTTP 200，无页面不可用。
- 逐条比对页面标题中的系列与比例、`品番`、`発売日`、`ブランド`，以及日文商品名是否与档案的 `nameJa` 一致（档案的中文/英文名与别名是编辑检索名，不作页面事实比对）。
- 只核对页面事实，不转载页面图片、说明书或介绍正文；本记录不改变任何 `rights` / `publication` 字段。

## 首批核验（16 条，全部一致）

| # | 来源页 | 品番 | 页面日文商品名（去系列・比例） | 页面发售日 | 结论 |
| --- | --- | --- | --- | --- | --- |
| 1 | [detail/127](https://manual.bandai-hobby.net/menus/detail/127) | 2587102 | ガンダムルブリス | 2022-08-06 | 一致 |
| 2 | [detail/128](https://manual.bandai-hobby.net/menus/detail/128) | 2587103 | ベギルベウ | 2022-08-06 | 一致 |
| 3 | [detail/129](https://manual.bandai-hobby.net/menus/detail/129) | 2593849 | ガンダムエアリアル | 2022-10-01 | 一致 |
| 4 | [detail/132](https://manual.bandai-hobby.net/menus/detail/132) | 2604767 | ディランザ（一般機/ラウダ専用機） | 2022-11-05 | 一致 |
| 5 | [detail/144](https://manual.bandai-hobby.net/menus/detail/144) | 2620605 | ティックバラン | 2023-02-11 | 一致 |
| 6 | [detail/147](https://manual.bandai-hobby.net/menus/detail/147) | 2645142 | ガンダムエアリアル(改修型) | 2023-03-18 | 一致 |
| 7 | [detail/148](https://manual.bandai-hobby.net/menus/detail/148) | 2645143 | ガンダムルブリスソーン | 2023-03-18 | 一致 |
| 8 | [detail/758](https://manual.bandai-hobby.net/menus/detail/758) | 2314532 | ガンダムバルバトス | 2015-10-03 | 一致 |
| 9 | [detail/764](https://manual.bandai-hobby.net/menus/detail/764) | 2314538 | 百里 | 2015-11-14 | 一致 |
| 10 | [detail/781](https://manual.bandai-hobby.net/menus/detail/781) | 2350814 | ガンダムバルバトスルプス | 2016-10-01 | 一致 |
| 11 | [detail/783](https://manual.bandai-hobby.net/menus/detail/783) | 2359216 | ガンダムグシオン リベイクフルシティ | 2016-10-22 | 一致 |
| 12 | [detail/786](https://manual.bandai-hobby.net/menus/detail/786) | 2359219 | ゲイレール | 2016-11-12 | 一致 |
| 13 | [detail/789](https://manual.bandai-hobby.net/menus/detail/789) | 2359293 | モビルアーマーハシュマル | 2016-12-16 | 一致 |
| 14 | [detail/790](https://manual.bandai-hobby.net/menus/detail/790) | 2359294 | ガンダムフラウロス（流星号） | 2016-12-10 | 一致 |
| 15 | [detail/795](https://manual.bandai-hobby.net/menus/detail/795) | 2359300 | ガンダムバルバトスルプスレクス | 2017-02-11 | 一致 |
| 16 | [detail/796](https://manual.bandai-hobby.net/menus/detail/796) | 2359301 | ヘルムヴィーゲ・リンカー | 2017-01-28 | 一致 |

## 本轮补核（34 条，全部一致）

| # | 来源页 | 品番 | 页面日文商品名（去系列・比例） | 页面发售日 | 结论 |
| --- | --- | --- | --- | --- | --- |
| 17 | [detail/130](https://manual.bandai-hobby.net/menus/detail/130) | 2604765 | ディランザ (グエル専用機) | 2022-10-08 | 一致 |
| 18 | [detail/131](https://manual.bandai-hobby.net/menus/detail/131) | 2604766 | デミトレーナー （チュチュ専用機） | 2022-11-05 | 一致 |
| 19 | [detail/133](https://manual.bandai-hobby.net/menus/detail/133) | 2604768 | ガンダムファラクト | 2022-12-17 | 一致 |
| 20 | [detail/134](https://manual.bandai-hobby.net/menus/detail/134) | 2604769 | ダリルバルデ | 2022-12-03 | 一致 |
| 21 | [detail/135](https://manual.bandai-hobby.net/menus/detail/135) | 2604770 | デミトレーナー | 2022-12-10 | 一致 |
| 22 | [detail/137](https://manual.bandai-hobby.net/menus/detail/137) | 2616268 | ミカエリス | 2023-01-14 | 一致 |
| 23 | [detail/142](https://manual.bandai-hobby.net/menus/detail/142) | 2620603 | ベギルペンデ | 2023-01-14 | 一致 |
| 24 | [detail/143](https://manual.bandai-hobby.net/menus/detail/143) | 2620604 | ザウォート | 2023-02-11 | 一致 |
| 25 | [detail/145](https://manual.bandai-hobby.net/menus/detail/145) | 2620606 | ガンダムルブリスウル | 2023-03-04 | 一致 |
| 26 | [detail/146](https://manual.bandai-hobby.net/menus/detail/146) | 2620607 | ハインドリー | 2023-02-18 | 一致 |
| 27 | [detail/759](https://manual.bandai-hobby.net/menus/detail/759) | 2314533 | グレイズ(一般機/指揮官機） | 2015-10-10 | 一致 |
| 28 | [detail/760](https://manual.bandai-hobby.net/menus/detail/760) | 2314534 | シュヴァルベグレイズ（マクギリス機） | 2015-10-17 | 一致 |
| 29 | [detail/762](https://manual.bandai-hobby.net/menus/detail/762) | 2314536 | ガンダムグシオン | 2015-12-12 | 一致 |
| 30 | [detail/763](https://manual.bandai-hobby.net/menus/detail/763) | 2314537 | グレイズ改 | 2015-11-07 | 一致 |
| 31 | [detail/766](https://manual.bandai-hobby.net/menus/detail/766) | 2314541 | ガンダムキマリス | 2016-01-16 | 一致 |
| 32 | [detail/768](https://manual.bandai-hobby.net/menus/detail/768) | 2314543 | 百錬 | 2015-11-14 | 一致 |
| 33 | [detail/769](https://manual.bandai-hobby.net/menus/detail/769) | 2314544 | ガンダムグシオンリベイク | 2016-01-30 | 一致 |
| 34 | [detail/770](https://manual.bandai-hobby.net/menus/detail/770) | 2314545 | グリムゲルデ | 2016-02-13 | 一致 |
| 35 | [detail/771](https://manual.bandai-hobby.net/menus/detail/771) | 2314546 | 流星号(グレイズ改弐) | 2016-01-30 | 一致 |
| 36 | [detail/772](https://manual.bandai-hobby.net/menus/detail/772) | 2314547 | 百錬(アミダ機) | 2015-12-12 | 一致 |
| 37 | [detail/774](https://manual.bandai-hobby.net/menus/detail/774) | 2314549 | ガンダムバルバトス第6形態 | 2016-02-27 | 一致 |
| 38 | [detail/775](https://manual.bandai-hobby.net/menus/detail/775) | 2314550 | ガンダムキマリストルーパー | 2016-03-12 | 一致 |
| 39 | [detail/776](https://manual.bandai-hobby.net/menus/detail/776) | 2314551 | グレイズアイン | 2016-04-09 | 一致 |
| 40 | [detail/777](https://manual.bandai-hobby.net/menus/detail/777) | 2314552 | グレイズリッター（カルタ機） | 2016-03-12 | 一致 |
| 41 | [detail/778](https://manual.bandai-hobby.net/menus/detail/778) | 2322770 | マンロディ | 2015-12-12 | 一致 |
| 42 | [detail/779](https://manual.bandai-hobby.net/menus/detail/779) | 2340122 | ガンダムアスタロト | 2016-05-13 | 一致 |
| 43 | [detail/780](https://manual.bandai-hobby.net/menus/detail/780) | 2340123 | ガンダムアスタロト オリジン | 2016-08-27 | 一致 |
| 44 | [detail/782](https://manual.bandai-hobby.net/menus/detail/782) | 2359215 | モビルレギンレイズ(ジュリエッタ機) | 2016-10-29 | 一致 |
| 45 | [detail/785](https://manual.bandai-hobby.net/menus/detail/785) | 2359218 | ユーゴー | 2016-10-08 | 一致 |
| 46 | [detail/787](https://manual.bandai-hobby.net/menus/detail/787) | 2359290 | イオフレーム獅電 | 2016-11-12 | 一致 |
| 47 | [detail/791](https://manual.bandai-hobby.net/menus/detail/791) | 2359295 | ガンダムヴィダール | 2016-12-03 | 一致 |
| 48 | [detail/793](https://manual.bandai-hobby.net/menus/detail/793) | 2359298 | 辟邪 | 2017-01-14 | 一致 |
| 49 | [detail/794](https://manual.bandai-hobby.net/menus/detail/794) | 2359299 | レギンレイズジュリア | 2017-02-18 | 一致 |
| 50 | [detail/797](https://manual.bandai-hobby.net/menus/detail/797) | 2359302 | ガンダムキマリスヴィダール | 2017-03-04 | 一致 |

## 统计与结论

| 项目 | 数量 | 说明 |
| --- | --- | --- |
| 核验条目 | 50 | batch-3 全部条目，无抽样 |
| 一致 | 50 | 页面可访问（HTTP 200），品番・日文名・发售日（精确到日）均与档案一致 |
| 已修正 | 0 | 无名称或发售日差异 |
| 已移除 | 0 | 无品番/系列/比例冲突，也无页面不存在 |
| 页面不可用 | 0 | 34 条补核页面全部返回 200 |

覆盖年份：2015 年 6 条、2016 年 22 条、2017 年 5 条、2022 年 9 条、2023 年 8 条。档案中的 `品番`、日文名、发售日均与页面一致，因此本批**没有删条目、没有改事实字段**，batch-3 仍为 50 条。

## 缺口

- **本批 50 条全部是 HG 1/144，没有 PG。** PG 覆盖已由[第四批 5 款](verification-batch4.md)**逐条**核对补入；全库现为 RG 24 / MG 26 / HG 50 / PG 5，共 105 款。本记录只证明 batch-3 这 50 条来源页事实一致，不代表 HG 全系列覆盖。
- 核验只比对页面事实，**未核验**改件适配、模具再版差异、盒绘或说明书内容，也未取得图文转载许可；`rights=facts-only`、`publication=pending` 不变。
- P3-B 阻断项（`review_status`/`visibility` 契约）仍未解决，本批资料不得接入生产索引，也不构成发布审批。
