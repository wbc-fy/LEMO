"""One-time, interactive AccessKey installation. Never starts services."""
import getpass
import os
from pathlib import Path
import re
import stat
import sys
import tempfile
import warnings

TARGET = Path("/opt/lemo/.env")
FIELDS = ("LEMO_SMS_ID", "LEMO_SMS_SECRET", "LEMO_SMS_ENABLED")


def require(ok):
    if not ok:
        raise ValueError("unsafe input or configuration")


def prepare(data):
    """Accept only unambiguous single-line dotenv assignments."""
    text = data.decode("utf-8")
    require("\0" not in text and "\r" not in text.replace("\r\n", ""))
    require(not re.search(r"[\x0b\x0c\x1c-\x1e\x85\u2028\u2029]", text))
    kept = []
    seen = set()
    for line in text.splitlines(keepends=True):
        raw = line.strip(" \t\r\n")
        if not raw or raw.startswith("#"):
            kept.append(line)
            continue
        match = re.fullmatch(r"([A-Za-z_][A-Za-z_0-9]*)[ \t]*=[ \t]*(.*)", raw)
        require(match)
        name, value = match.groups()
        require("`" not in value)
        require(re.fullmatch(r"""(?:'[^'\\]*'|"[^"\\]*"|[^'"\\]*)(?:[ \t]+#.*)?""", value))
        if name not in FIELDS:
            require(not any(field in value for field in FIELDS))
            kept.append(line)
            continue
        require(name not in seen)
        seen.add(name)
        value = re.split(r"[ \t]+#", value, maxsplit=1)[0]
        allowed = ("0", "'0'", '"0"') if name == FIELDS[2] else ("", "''", '""')
        require(value in allowed)
    return "".join(kept)


def prompt():
    with warnings.catch_warnings():
        warnings.simplefilter("error", getpass.GetPassWarning)
        values = []
        for label in ("AccessKey ID", "AccessKey Secret"):
            value = getpass.getpass(label + ": ")
            require(re.fullmatch(r"[A-Za-z0-9_+/=-]{16,128}", value))
            require(value == getpass.getpass("Repeat " + label + ": "))
            values.append(value)
        require(values[0] != values[1])
        require(getpass.getpass("Type INSTALL to save with SMS disabled: ") == "INSTALL")
        return values


def identity(info):
    return info.st_dev, info.st_ino, info.st_mtime_ns, info.st_ctime_ns, info.st_size


def install(path):
    import fcntl

    parent = path.parent
    require(parent.resolve() == parent)
    for directory in (parent, *parent.parents):
        info = directory.stat()
        require(info.st_uid in (0, os.geteuid()))
        # A private test directory may live under sticky /tmp.
        require(not info.st_mode & 0o022 or
                (directory != parent and info.st_uid == 0 and info.st_mode & stat.S_ISVTX))
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as source:
        info = os.fstat(fd)
        require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1)
        require(info.st_uid == os.geteuid() and info.st_gid == os.getegid())
        require(stat.S_IMODE(info.st_mode) == 0o600)
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        prefix = prepare(source.read())
        key_id, secret = prompt()
        if prefix and not prefix.endswith("\n"):
            prefix += "\n"
        payload = (prefix + "LEMO_SMS_ENABLED=0\n" +
                   f"LEMO_SMS_ID='{key_id}'\nLEMO_SMS_SECRET='{secret}'\n")
        tmp = tempfile.NamedTemporaryFile(dir=parent, prefix=".env.sms-", delete=False)
        try:
            with tmp:
                os.fchmod(tmp.fileno(), 0o600)
                tmp.write(payload.encode("utf-8"))
                tmp.flush()
                os.fsync(tmp.fileno())
            require(identity(path.lstat()) == identity(info))
            os.replace(tmp.name, path)
            directory_fd = os.open(parent, os.O_DIRECTORY | os.O_RDONLY)
            try:
                os.fsync(directory_fd)
            finally:
                os.close(directory_fd)
        finally:
            Path(tmp.name).unlink(missing_ok=True)


def main():
    try:
        require(sys.argv[1:] == ["--apply"] and sys.platform == "linux")
        require(os.geteuid() == os.getegid() == 0)
        require(sys.stdin.isatty() and sys.stderr.isatty())
        import resource
        resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
        install(TARGET)
    except (Exception, KeyboardInterrupt):
        print("Installation not confirmed. Check prerequisites before retrying.", file=sys.stderr)
        return 1
    print("Saved with SMS disabled. No services restarted.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
