"""Exercise guest account changes against a temporary directory, never host accounts."""
from pathlib import Path
import os
import runpy
import tempfile
import unittest
from unittest.mock import patch


class Accounts(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.etc = root / "etc"
        self.registry = root / "registry"
        self.home = root / "home"
        for directory in (self.etc, self.registry, self.home):
            directory.mkdir(mode=0o700)
        self.digest = "a" * 64
        self.account = self.registry / self.digest / "account"
        self.ns = runpy.run_path(str(Path(__file__).with_name("account.py")))["provision"].__globals__
        self.ns.update(ETC=self.etc, REGISTRY=self.registry, HOME=self.home)
        self.provision = self.ns["provision"]
        for name in self.ns["FILES"]:
            (self.etc / name).write_text("")
        self.addUser("existing", 1001, 100000)
        # Map the fixture's ownership to virtual guest IDs without chown.
        original = Path.lstat
        def lstat(path):
            info = list(original(path))
            info[4] = info[5] = 1002 if path.parent == self.home else 0
            return os.stat_result(info)
        patches = [
            patch.object(Path, "lstat", lstat),
            patch("os.fchown"),
            patch("subprocess.run", side_effect=self.useradd),
        ]
        for item in patches:
            item.start()
            self.addCleanup(item.stop)

    def addUser(self, login, uid, start):
        home = self.home / login
        home.mkdir()
        for file, row in {
            "passwd": f"x:{uid}:{uid}::{home}:/bin/bash",
            "group": f"x:{uid}:",
            "shadow": "!:20000:0:99999:7:::",
            "gshadow": "!::",
            "subgid": f"{start}:65536",
            "subuid": f"{start}:65536",
        }.items():
            with (self.etc / file).open("a") as output:
                output.write(f"{login}:{row}\n")

    def useradd(self, argv, check):
        self.assertTrue(check)
        self.assertEqual(argv[0], "/usr/sbin/useradd")
        self.assertIn("-U", argv)
        self.addUser(argv[-1], 1002, 165536)

    def test_create_rename_retry(self):
        self.provision(self.digest, "alex")
        home = self.home / "alex"
        self.assertEqual(home.stat().st_mode & 0o777, 0o700)
        self.assertEqual(self.account.stat().st_mode & 0o777, 0o600)
        expected = f"renamed 1002 1002 {home} 165536 165536\n"
        self.provision(self.digest, "renamed")
        self.provision(self.digest, "renamed")
        self.assertEqual(self.account.read_text(), expected)
        for name in self.ns["FILES"]:
            rows = (self.etc / name).read_text().splitlines()
            self.assertTrue(rows[0].startswith("existing:"))
            self.assertTrue(rows[1].startswith("renamed:"))

    def test_rename_recovery(self):
        self.provision(self.digest, "alex")
        replace = os.replace
        def interrupted(source, destination):
            if destination.name == "subuid":
                raise OSError("mock interrupted update")
            replace(source, destination)
        with patch("os.replace", interrupted), self.assertRaises(OSError):
            self.provision(self.digest, "renamed")
        self.provision(self.digest, "renamed")
        self.assertTrue(self.account.read_text().startswith("renamed "))
        self.assertFalse((self.registry / ".pending").exists())

    def test_reject_conflicts_and_overlaps(self):
        for login in ("existing", "root", "-r", "user.name"):
            with self.assertRaises(RuntimeError):
                self.provision(self.digest, login)
        self.provision(self.digest, "alex")
        with self.assertRaises(RuntimeError):
            self.provision(self.digest, "existing")
        with self.assertRaises(RuntimeError):
            self.provision("b" * 64, "alex")
        with (self.etc / "subuid").open("a") as output:
            output.write("other:170000:65536\n")
        with self.assertRaises(RuntimeError):
            self.provision(self.digest, "renamed")
        self.assertTrue(self.account.read_text().startswith("alex "))


if __name__ == "__main__":
    unittest.main()
