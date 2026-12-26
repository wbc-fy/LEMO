"""将 DB-IP City Lite CSV.gz 变成只含省区和国家代码的只读地址段。无需联网。"""
import argparse
import csv
import datetime
import gzip
import hashlib
import io
import json
from pathlib import Path
import re
import socket
import tempfile

# DB-IP 英文一级行政区。城市、邮编、经纬度和运营商不参与也不写入。
PROVINCES = dict(zip(
    "Beijing Tianjin Hebei Shanxi Inner_Mongolia Liaoning Jilin Heilongjiang Shanghai Jiangsu Zhejiang Anhui Fujian Jiangxi Shandong Henan Hubei Hunan Guangdong Guangxi Hainan Chongqing Sichuan Guizhou Yunnan Tibet Shaanxi Gansu Qinghai Ningxia Xinjiang".split(),
    "BJ TJ HE SX NM LN JL HL SH JS ZJ AH FJ JX SD HA HB HN GD GX HI CQ SC GZ YN XZ SN GS QH NX XJ".split(),
))


def code(country, province):
    if country in ("HK", "MO", "TW"):
        return "CN-" + country
    if country == "CN":
        part = PROVINCES.get(province.replace(" ", "_"))
        return "CN-" + part if part else "CN"
    if country in {"ZZ", "XX", "EU", "AP"} or not re.fullmatch("[A-Z]{2}", country):
        return ""
    return country


def write_json(path, value):
    path.write_text(json.dumps(value, separators=(",", ":")), encoding="ascii")


class Ranges:
    def __init__(self, version, root):
        self.root = root
        self.version = version
        self.keys, self.rows = [], []
        self.last, self.count = -1, 0

    def add(self, first, last, region):
        if first > last or int(first, 16) <= self.last:
            raise ValueError(f"IPv{self.version} 地址顺序或范围异常")
        adjacent = int(first, 16) == self.last + 1
        self.last = int(last, 16)
        if not region:
            return
        if adjacent and self.rows and self.rows[-1][2] == region and int(self.rows[-1][1], 16) + 1 == int(first, 16):
            self.rows[-1][1] = last
            return
        if len(self.rows) == 1024:
            self.flush()
        self.rows.append([first, last, region])
        self.count += 1

    def flush(self):
        if self.rows:
            write_json(self.root / f"{self.version}-{len(self.keys)}.json", self.rows)
            self.keys.append(self.rows[0][0])
            self.rows = []


def build(src, target, month, expected):
    release = datetime.date.fromisoformat(month + "-01")
    if src.name != f"dbip-city-lite-{month}.csv.gz" or target.exists():
        raise ValueError("请按官方命名提供源文件，输出必须为全新目录")
    # 官网校验值对应解压后的 CSV 字节，不能直接校验 .gz 文件。
    sha1, sha256 = hashlib.sha1(), hashlib.sha256()
    with gzip.open(src, "rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            sha1.update(chunk)
            sha256.update(chunk)
    if sha1.hexdigest() != expected.lower():
        raise ValueError("DB-IP 官方 CSV 校验不符")
    with tempfile.TemporaryDirectory(dir=target.parent) as temp:
        out = Path(temp) / "db"
        out.mkdir()
        tables = {v: Ranges(v, out) for v in (4, 6)}
        count = 0
        with gzip.open(src, "rb") as f:
            for row in csv.reader(io.TextIOWrapper(f, encoding="utf-8-sig", newline="")):
                ver = 6 if ":" in row[0] else 4
                family = socket.AF_INET6 if ver == 6 else socket.AF_INET
                tables[ver].add(socket.inet_pton(family, row[0]).hex(),
                                socket.inet_pton(family, row[1]).hex(), code(row[3], row[4]))
                count += 1
        for v, table in tables.items():
            table.flush()
            if not table.keys:
                raise ValueError(f"缺少 IPv{v} 地址段")
            write_json(out / f"{v}.json", dict(month=release.isoformat(), keys=table.keys))
        summary = dict(source="DB-IP City Lite (https://db-ip.com/db/download/ip-to-city-lite)",
                       license="CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)",
                       changes="Only country and China province codes. Ranges merged and sharded.",
                       month=month, csv_sha256=sha256.hexdigest(), rows=count,
                       ipv4=tables[4].count, ipv6=tables[6].count)
        write_json(out / "source.json", summary)
        out.rename(target)
        print(json.dumps(summary))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("src", type=Path)
    parser.add_argument("target", type=Path)
    parser.add_argument("--month", required=True)
    parser.add_argument("--csv-sha1", required=True, help="DB-IP 官网当月 CSV 校验值")
    a = parser.parse_args()
    build(a.src, a.target, a.month, a.csv_sha1)
