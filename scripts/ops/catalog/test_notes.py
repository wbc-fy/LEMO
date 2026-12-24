import tempfile
import unittest
from pathlib import Path

import notes


class TestNotes(unittest.TestCase):
    def setUp(self):
        self.key = "auto00000000001"
        self.row = dict(id=self.key, name="Pilot DX", brand="厂商", sourceUrl="https://example.org/dx")
        self.rows = {self.key: self.row}
        self.entry = dict(self.row, title="驾驶员 豪华版", url=self.row["sourceUrl"],
                          text="驾驶员豪华版配有两顶不同涂装的头盔，驾驶舱旁的折叠梯可用于展示登机前的情景。")

    def test_missing_titles_first(self):
        other = dict(self.row, id="auto00000000002", name="新款高达")
        self.row.update(name="白いガンダム", intro="中文正文", sourceUrl="")
        rows = {other["id"]: other, **self.rows}
        products = {"厂商/白いガンダム": {"text": "现有介绍"}}
        self.assertEqual(list(notes.pending(rows, {}, products, {})), [self.row, other])
        self.assertEqual(list(notes.pending(rows, {}, products, {}, {"白いガンダム": "白色高达"})), [other])
        for title in ["白いガンダム", "Pilot 可动人偶", "Pilot 限定版"]:
            with self.assertRaises(ValueError):
                notes.merge(rows, {}, products, {}, {}, [{**self.entry, **self.row, "title": title}])
        entry = {**self.entry, **self.row, "title": "白色高达"}
        live = notes.merge(rows, {}, products, {}, {}, [entry])
        self.assertEqual(list(notes.pending(rows, {}, products, live)), [other])

    def test_keywords(self):
        def publish(words):
            return notes.merge(self.rows, {}, {}, {}, {}, [dict(self.entry, keywords=words)])
        self.assertEqual(publish(["战术", "战术", "机娘"])[self.key]["keywords"], ["战术", "机娘"])
        for bad in ["战术", ["仅"], ["<标签>"], ["战术"] * 17]:
            with self.assertRaises(ValueError):
                publish(bad)

    def test_queue_and_atomic_apply(self):
        self.assertEqual(list(notes.pending(self.rows, {}, {}, {})), [self.row])
        live = notes.merge(self.rows, {}, {}, {}, {}, [self.entry])
        with tempfile.TemporaryDirectory() as folder:
            target = Path(folder) / "kit-notes.json"
            notes.publish(target, live)
            self.assertEqual(notes.load(target), live)
            self.assertEqual(list(notes.pending(self.rows, {}, {}, live)), [])
            with self.assertRaises(ValueError):
                notes.merge(self.rows, {}, {}, {}, live, [self.entry])
            self.row["name"] = "Pilot Standard"
            self.assertEqual(list(notes.pending(self.rows, {}, {}, live)), [self.row])

    def test_reject_wrong_identity_and_bad_copy(self):
        for change in [dict(brand="另一厂"), dict(name="Pilot"), dict(sourceUrl="https://example.org/base"),
                       dict(text="暂无"), dict(title="Pilot"), dict(url="javascript:void(0)")]:
            with self.subTest(change=change), self.assertRaises(ValueError):
                notes.merge(self.rows, {}, {}, {}, {}, [{**self.entry, **change}])

    def test_do_not_reuse_paragraph_or_clobber_manual(self):
        for text in [self.entry["text"], "另外一款" + self.entry["text"]]:
            with self.assertRaises(ValueError):
                notes.merge(self.rows, {}, {"其他/产品": {"text": text}}, {}, {}, [self.entry])
        self.row.update(name="现有中文", intro="已审校介绍")
        self.assertEqual(list(notes.pending(self.rows, {}, {}, {})), [])


if __name__ == "__main__":
    unittest.main()
