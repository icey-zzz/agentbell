"""Offline packaging checks. No network, external dependencies or Windows required."""

import hashlib
import json
from pathlib import Path
import runpy
import tempfile
import unittest
from unittest.mock import patch
import zipfile


package = runpy.run_path(str(Path(__file__).with_name("package-windows.py")))


class PackagingTest(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.root = Path(work.name).resolve() / "test project"
        for name in package["APP_FILES"] + ["windows/README.md"]:
            path = self.root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(b"fixture")

    def runtime(self, name, files):
        path = self.root / name
        with zipfile.ZipFile(path, "x") as archive:
            for filename, body in files.items():
                archive.writestr(filename, body)
        return "https://example.invalid/" + name, hashlib.sha256(path.read_bytes()).hexdigest()

    def test_local_files_cannot_extend_the_package(self):
        electron = self.runtime("electron.zip", {
            "electron.exe": b"test app",
            "electron_wer.dll": b"test dll",
            "LICENSE": b"electron license",
            "resources/default_app.asar": b"skip",
        })
        prefix = package["NODE"] + "/"
        node = self.runtime("node.zip", {
            prefix + "node.exe": b"test node",
            prefix + "LICENSE": b"node license",
            prefix + "node_modules/test": b"skip",
        })
        assemble = package["assemble"]
        with patch.dict(assemble.__globals__, ELECTRON_ZIP=electron, NODE_ZIP=node):
            def pack(name):
                path = self.root / name
                assemble(package["app_files"](self.root), self.root, False, path)
                return path.read_bytes()

            first = pack("one.zip")
            (self.root / "windows/signals.jsonl").write_text("unrelated")
            (self.root / "icons/local.png").write_text("unrelated")
            self.assertEqual(first, pack("two.zip"))
            with zipfile.ZipFile(self.root / "one.zip") as z:
                self.assertEqual(z.read("AgentBell/AgentBell.exe"), b"test app")
                self.assertEqual(z.read("AgentBell/AgentBell_wer.dll"), b"test dll")
                self.assertEqual(z.read("AgentBell/resources/node.exe"), b"test node")
                self.assertEqual(z.read("AgentBell/resources/node-LICENSE.txt"), b"node license")
                self.assertNotIn("AgentBell/resources/default_app.asar", z.namelist())
                self.assertFalse(any("node_modules" in name for name in z.namelist()))
                app = "AgentBell/resources/app/"
                manifest = json.loads(z.read(app + "package.json"))
                self.assertIn(app + manifest["main"], z.namelist())

    def test_tampered_cache_is_rejected_before_opening(self):
        spec = self.runtime("test.zip", {"test": b"ok"})
        (self.root / "test.zip").write_bytes(b"changed")
        with self.assertRaisesRegex(ValueError, "checksum mismatch"):
            package["verified_runtime"](self.root, spec, False)

    def test_empty_and_linked_app_files_are_rejected(self):
        path = self.root / "windows/main.cjs"
        path.write_bytes(b"")
        with self.assertRaises(ValueError):
            package["app_files"](self.root)
        path.unlink()
        try:
            path.symlink_to(self.root / "LICENSE")
        except OSError:
            self.skipTest("This account cannot create symbolic links")
        with self.assertRaises(ValueError):
            package["app_files"](self.root)


if __name__ == "__main__":
    unittest.main()
