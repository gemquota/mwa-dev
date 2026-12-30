import importlib.util
import pathlib
import shutil
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location(
    "check_foundation", ROOT / "scripts" / "check_foundation.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)


class CheckFoundation(unittest.TestCase):
    def copy(self):
        tmp = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, tmp)
        dst = pathlib.Path(tmp) / "mwa-dev"
        shutil.copytree(ROOT, dst, ignore=shutil.ignore_patterns("__pycache__"))
        return dst

    def test_real_foundation_passes(self):
        self.assertEqual(mod.check(ROOT), [])

    def test_missing_doc_fails(self):
        dst = self.copy()
        (dst / "docs" / "verification.md").unlink()
        self.assertTrue(any("verification" in e for e in mod.check(dst)))

    def test_unsupported_claim_fails(self):
        dst = self.copy()
        with open(dst / "README.md", "a", encoding="utf-8") as f:
            f.write("\nNow mobile-ready.\n")
        self.assertTrue(any("unsupported claim" in e for e in mod.check(dst)))

    def test_premature_scaffolding_fails(self):
        dst = self.copy()
        (dst / "package.json").write_text("{}", encoding="utf-8")
        self.assertTrue(any("package.json" in e for e in mod.check(dst)))


if __name__ == "__main__":
    unittest.main()
