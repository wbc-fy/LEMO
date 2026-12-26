"""从宿主机读取负载。遇到压力只让采集退让，下一轮自动复查。"""
from pathlib import Path
import re
import shutil
import time


class Deferred(Exception):
    def __init__(self, phase, reason, stats):
        self.event = dict(status="deferred", phase=phase, reason=reason, stats=stats)
        super().__init__(reason)


def cpu_ticks():
    # guest 和 guest_nice 已计入 user、nice；iowait 另由 IO 压力检测。
    ticks = list(map(int, Path("/proc/stat").read_text().splitlines()[0].split()[1:9]))
    return sum(ticks), ticks[3]+ticks[4]


def stall(kind):
    path = Path("/proc/pressure") / kind
    if not path.exists():
        return None
    return float(re.search(r"^full avg10=([\d.]+)", path.read_text(), re.M)[1])


def sample(previous, current):
    total = current[0]-previous[0]
    idle = current[1]-previous[1]
    if total <= 0 or not 0 <= idle <= total:
        raise ValueError("invalid CPU counters")
    mem = int(re.search(r"MemAvailable:\s+(\d+)", Path("/proc/meminfo").read_text())[1])
    return dict(cpu=round(100*(1-idle/total), 1), memoryMiB=mem//1024,
                diskMiB=shutil.disk_usage(".").free//2**20,
                ioFull=stall("io"), memoryFull=stall("memory"))


def reason(stats):
    if stats["memoryMiB"] < 400:
        return "memory"
    if stats["diskMiB"] < 4096:
        return "disk"
    if (stats["memoryFull"] or 0) >= 5:
        return "memory_stall"
    if (stats["ioFull"] or 0) >= 10:
        return "io_stall"
    if stats["cpu"] >= 70:
        return "cpu"
    return None


def check(phase):
    try:
        previous = cpu_ticks()
        for _ in range(2):
            time.sleep(2)
            current = cpu_ticks()
            stats = sample(previous, current)
            why = reason(stats)
            if why in ("memory", "disk"):
                raise Deferred(phase, why, stats)
            if not why:
                return stats
            previous = current
        raise Deferred(phase, why, stats)
    except (OSError, IndexError, TypeError, ValueError) as error:
        raise Deferred(phase, "metrics_unavailable", {}) from error


def limits(stats, hour):
    # 北京时间，低峰期也必须先通过相同的负载检查。
    quiet = 3 <= hour < 6
    if stats["cpu"] >= 50 or stats["memoryMiB"] < 500 or (stats["ioFull"] or 0) >= 5:
        return ".15", 2
    return (".35", 8) if quiet else (".15", 2)
