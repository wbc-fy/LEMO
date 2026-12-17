"""对盲于精排分数的外观证据清单打分。只评文字证据，不推断真实外观。"""
import json
import math
import re
import statistics
import sys
from pathlib import Path

# 与候选导出题目一一对应。区分发色、机身配色及背景色。
RUBRIC = [
    ("金色", "重装|重甲", "骑士"),
    ("蓝色", "白色", "翅膀|羽翼"),
    ("绿色|军绿", "军事|军用", "盾牌|盾装"),
    ("红色", "长枪", "武士|武者"),
    ("黑色", "金色", "巨剑|大剑"),
    ("白发|白色头发", "猫耳"),
    ("粉发|粉色头发", "双马尾", "可爱|萌系"),
    ("蓝发|蓝色头发", "冷酷|清冷|高冷"),
    ("娇小|小巧", "兔耳"),
    ("黑色", "重装|重甲", "科幻"),
]


def relevance(text, rubric):
    main, _, single = text.split("图片配色线索")[0].partition("单图线索")
    return sum(1 if re.search(t, main) else 0.5 if re.search(t, single) else 0 for t in rubric)


def dcg(values):
    return sum((2**x - 1) / math.log2(i+2) for i, x in enumerate(values[:5]))


def report(root, model):
    cases = json.loads((root/"cases.json").read_text(encoding="utf-8"))
    run = json.loads((root/(model+".json")).read_text(encoding="utf-8"))
    times = [r["seconds"] for r in run["results"]]
    print(model, "峰值MiB,常驻MiB,冷启秒,中位秒,最大秒,平均CPU秒",
          *(round(x, 3) for x in [run["peak"]/2**20, run["rss"]/2**20, run["cold"],
                                 statistics.median(times), max(times),
                                 statistics.mean(r["cpu"] for r in run["results"])]))
    table = []
    for case, result, rubric in zip(cases, run["results"], RUBRIC, strict=True):
        grades = [relevance(doc["document"], rubric) for doc in case["rows"]]
        original = list(range(len(grades)))
        assert len(result["scores"]) == len(original)
        neural = sorted(original, key=result["scores"].__getitem__, reverse=True)
        hybrid = sorted(original, key=lambda i: 1/(6+i) + 1/(6+neural.index(i)), reverse=True)
        # 原始首位与语义首位交叉保留，证据较少的候选不可挤入。后续按两路名次融合。
        lead = neural[0]
        head = [0]
        if lead and case["rows"][lead]["coverage"] >= max(1, case["rows"][0]["coverage"]):
            head.append(lead)
        head = (head + [i for i in original if i not in head])[:5]
        guarded = head + [i for i in hybrid if i not in head]
        ideal = dcg(sorted(grades, reverse=True))
        if ideal:
            scores = [dcg([grades[i] for i in rank])/ideal for rank in (original, neural, hybrid, guarded)]
            table.append(scores)
            print(case["query"], *(round(x, 3) for x in scores))
    print("有证据题数", len(table), "原序、纯模型、融合、证据优先 nDCG@5",
          *(round(statistics.mean(col), 4) for col in zip(*table)))


if __name__ == "__main__":
    for name in sys.argv[2:]:
        report(Path(sys.argv[1]), name)
