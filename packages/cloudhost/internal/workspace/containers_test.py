"""Exercise guest restart state without access to real container stores."""
from pathlib import Path
import runpy
import subprocess
import tempfile
import unittest
from unittest.mock import patch, call

Containers = runpy.run_path(str(Path(__file__).with_name("containers.py")))["Containers"]


class RestartState(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.store = Containers(self.root, "first", ["as-user"])
        self.web = b"a" * 64
        self.worker = b"b" * 64
        self.store.running.write_bytes(self.web + b"\n" + self.worker + b"\n")

    def test_stopped_and_empty(self):
        with patch("subprocess.check_output", side_effect=[self.web + b"\n", b""]):
            self.store.snapshot()
            self.assertEqual(self.store.running.read_bytes(), self.web + b"\n")
            self.store.snapshot()
            self.assertEqual(self.store.running.read_bytes(), b"")

    def test_keep_last_snapshot_on_error(self):
        before = self.store.running.read_bytes()
        with patch("subprocess.check_output", side_effect=[
            subprocess.TimeoutExpired("podman", 10), b"--all\n", self.web + b"\nshort",
        ]):
            for error in (subprocess.TimeoutExpired, ValueError, ValueError):
                with self.assertRaises(error):
                    self.store.snapshot()
                self.assertEqual(self.store.running.read_bytes(), before)

    def test_restore_once_per_boot_skip_deleted(self):
        def podman(args, **kwargs):
            code = int("exists" in args and args[-1] == self.worker.decode())
            return subprocess.CompletedProcess(args, code)
        with patch("subprocess.run", side_effect=podman) as run:
            self.store.restore()
            self.store.restore()
            self.assertEqual(run.call_count, 3)
            self.assertEqual(run.call_args_list[1], call(
                ["as-user", "podman", "start", self.web.decode()], timeout=60, check=True))
            Containers(self.root, "second", ["as-user"]).restore()
            self.assertEqual(run.call_count, 6)

    def test_failure_does_not_mark_restored(self):
        with patch("subprocess.run", side_effect=subprocess.CalledProcessError(125, "podman")):
            with self.assertRaises(subprocess.CalledProcessError):
                self.store.restore()
        self.assertFalse((self.root / "restored").exists())

    def test_event_and_interval_both_refresh(self):
        with patch("subprocess.Popen") as popen, patch("select.select", side_effect=[
            ([1], [], []), ([], [], []), ([1], [], []),
        ]), patch("os.read", side_effect=[b"start\nstop\n", b""]), patch.object(self.store, "snapshot") as save:
            self.store.follow()
            self.assertIn("events", popen.call_args.args[0])
            self.assertEqual(save.call_count, 3)
