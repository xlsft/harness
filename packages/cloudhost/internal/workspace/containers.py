"""Keep one durable restart list per guest account. Never trust event payloads."""
import fcntl
import os
from pathlib import Path
import re
import select
import subprocess
import sys
import time

INTERVAL = 30


def identifiers(data):
    ids = data.splitlines()
    if any(not re.fullmatch(rb"[0-9a-f]{64}", item) for item in ids):
        raise ValueError("invalid container ID")
    return ids


def replace(path, data):
    if path.exists() and path.read_bytes() == data:
        return
    tmp = path.with_suffix(".tmp")
    with tmp.open("wb") as stream:
        stream.write(data)
        stream.flush()
        os.fsync(stream.fileno())
    tmp.replace(path)
    fd = os.open(path.parent, os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


class Containers:
    def __init__(self, directory, boot, command):
        self.directory = Path(directory)
        self.running = self.directory / "running"
        self.boot = boot.encode()
        self.command = [*command, "podman"]

    def snapshot(self):
        with (self.directory / "snapshot.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            data = subprocess.check_output(
                [*self.command, "ps", "--no-trunc", "--sort", "created", "--format", "{{.ID}}"],
                timeout=10,
            )
            identifiers(data)
            replace(self.running, data)

    def restore(self):
        marker = self.directory / "restored"
        if marker.exists() and marker.read_bytes() == self.boot:
            return
        if self.running.exists():
            for item in identifiers(self.running.read_bytes()):
                container = item.decode()
                # A removal may race the last durable snapshot.
                result = subprocess.run([*self.command, "container", "exists", container], timeout=10)
                if result.returncode == 1:
                    continue
                result.check_returncode()
                subprocess.run([*self.command, "start", container], timeout=60, check=True)
        replace(marker, self.boot)

    def follow(self):
        # Replay a short overlap when connecting. Events only invalidate the
        # snapshot, so duplicates and out-of-order delivery cannot resurrect IDs.
        args = [*self.command, "events", "--since", "5s", "--filter", "type=container",
                "--format", "{{.Status}}"]
        with subprocess.Popen(args, stdout=subprocess.PIPE) as events:
            try:
                while True:
                    self.snapshot()
                    ready, _, _ = select.select([events.stdout], [], [], INTERVAL)
                    if ready and not os.read(events.stdout.fileno(), 65536):
                        return
            finally:
                if events.poll() is None:
                    events.kill()

    def watch(self):
        with (self.directory / "events.lock").open("a") as lock:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                return
            while True:
                try:
                    self.follow()
                except (OSError, ValueError, subprocess.SubprocessError):
                    # Preserve the last successful snapshot while Podman reconnects.
                    pass
                time.sleep(2)


if __name__ == "__main__":
    action, directory, boot, *command = sys.argv[1:]
    containers = Containers(directory, boot, command)
    if action == "restore":
        containers.restore()
    elif action == "snapshot":
        containers.snapshot()
    elif action == "watch":
        containers.watch()
    else:
        raise ValueError("unknown Podman action")
