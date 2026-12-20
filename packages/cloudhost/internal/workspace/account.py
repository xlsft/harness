"""Manage local accounts in a guest. Run with python3 -I -S as guest root."""
import fcntl
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import tempfile


REGISTRY = Path("/var/lib/harness-users")
ETC = Path("/etc")
HOME = Path("/home")
FILES = ("shadow", "gshadow", "subuid", "subgid", "group", "passwd")
BLOCK = 65536


def require(condition):
    if not condition:
        raise RuntimeError("unsafe or conflicting workspace account")


def valid(login):
    return login != "root" and re.fullmatch("[a-z_][a-z0-9_-]{0,31}", login)


def private(path):
    path.mkdir(mode=0o700, exist_ok=True)
    info = path.lstat()
    require(stat.S_ISDIR(info.st_mode) and info.st_uid == 0 and not info.st_mode & 0o022)
    path.chmod(0o700)


def sync_dir(path):
    fd = os.open(path, os.O_DIRECTORY | os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def write(path, content, original=None):
    fd, temp = tempfile.mkstemp(dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf8", errors="surrogateescape") as output:
            output.write(content)
            output.flush()
            if original:
                os.fchown(fd, original.st_uid, original.st_gid)
                os.fchmod(fd, stat.S_IMODE(original.st_mode))
            os.fsync(fd)
        os.replace(temp, path)
        sync_dir(path.parent)
    finally:
        Path(temp).unlink(missing_ok=True)


def rows(name):
    path = ETC / name
    info = path.lstat()
    require(stat.S_ISREG(info.st_mode) and info.st_uid == 0 and not info.st_mode & 0o022)
    return [line.split(":") for line in path.read_text(errors="surrogateescape").splitlines()]


def vacant(login):
    for name in FILES:
        for row in rows(name):
            require(row[0] != login)
            if name in ("group", "gshadow"):
                require(all(login not in members.split(",") for members in row[2:]))


def lookup(login, home):
    record = {}
    for name in FILES:
        matches = [row for row in rows(name) if row[0] == login]
        require(len(matches) == 1)
        record[name] = matches[0]
    user = record["passwd"]
    uid, gid = map(int, user[2:4])
    require(uid >= 1000 and gid >= 1000 and user[5] == home)
    require(record["shadow"][1].startswith(("!", "*")))
    require(int(record["group"][2]) == gid)
    for name, number in (("passwd", uid), ("group", gid)):
        require(sum(1 for row in rows(name) if len(row) > 2 and row[2] == str(number)) == 1)
    for row in rows("group"):
        if len(row) == 4 and row[0] != login:
            require(login not in row[3].split(","))
    info = Path(home).lstat()
    require(stat.S_ISDIR(info.st_mode) and info.st_uid == uid and info.st_gid == gid)
    starts = []
    for name in ("subuid", "subgid"):
        start, count = map(int, record[name][1:])
        require(count == BLOCK and start >= 100000 and start + count < 2**32)
        for row in rows(name):
            if row[0] == login or not row[0] or row[0].startswith("#"):
                continue
            other, size = map(int, row[1:])
            require(other + size <= start or start + count <= other)
        starts.append(start)
    Path(home).chmod(0o700)
    return f"{login} {uid} {gid} {home} {starts[0]} {starts[1]}\n"


def rename(old, new):
    # usermod refuses to rename active UIDs. Change the login keys only,
    # preserving the primary IDs, home, password lock and subordinate ranges.
    for name in FILES:
        path = ETC / name
        entries = rows(name)
        match = [row for row in entries if row[0] in (old, new)]
        require(len(match) == 1)
        if match[0][0] == new:
            continue
        match[0][0] = new
        if name in ("group", "gshadow"):
            for row in entries:
                for index in range(3 if name == "group" else 2, len(row)):
                    row[index] = ",".join(new if user == old else user for user in row[index].split(","))
        write(path, "".join(":".join(row) + "\n" for row in entries), path.stat())


def provision(digest, login):
    require(re.fullmatch("[a-f0-9]{64}", digest) and valid(login))
    directory = REGISTRY / digest
    private(directory)
    account = directory / "account"
    pending = REGISTRY / ".pending"
    if pending.exists():
        # A single root-owned intent serializes recovery across all accounts.
        owner, target = pending.read_text().split()
        require(re.fullmatch("[a-f0-9]{64}", owner) and valid(target))
        finish(REGISTRY / owner / "account", target)
        pending.unlink()
        sync_dir(REGISTRY)
    if account.exists():
        line = account.read_text()
        old, _, _, home, _, _ = line.split()
        require(valid(old) and Path(home).parent == HOME and line == lookup(old, home))
        if old == login:
            account.chmod(0o600)
            return
    else:
        require(not os.path.lexists(HOME / login))
    vacant(login)
    write(pending, f"{digest} {login}\n")
    try:
        finish(account, login)
    except subprocess.CalledProcessError:
        # A failed useradd must never turn a conflicting unmanaged login
        # into the next caller's recoverable account.
        pending.unlink()
        sync_dir(REGISTRY)
        raise
    pending.unlink()
    sync_dir(REGISTRY)


def finish(account, login):
    if account.exists():
        old, rest = account.read_text().split(" ", 1)
        home = rest.split()[2]
        require(valid(old) and Path(home).parent == HOME)
        if old != login:
            rename(old, login)
        line = lookup(login, home)
        require(line == login + " " + rest)
    else:
        home = str(HOME / login)
        if not any(row[0] == login for row in rows("passwd")):
            subprocess.run(["/usr/sbin/useradd", "-m", "-U", "-d", home, "-s", "/bin/bash",
                            "-K", "HOME_MODE=0700", "-K", "SUB_UID_COUNT=65536",
                            "-K", "SUB_GID_COUNT=65536", login], check=True)
        line = lookup(login, home)
    write(account, line)


if __name__ == "__main__":
    os.umask(0o077)
    private(REGISTRY)
    with (REGISTRY / ".lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        for name in ("subuid", "subgid"):
            path = ETC / name
            if not os.path.lexists(path):
                path.touch(mode=0o644, exist_ok=False)
                path.chmod(0o644)
        provision(*sys.argv[1:])
