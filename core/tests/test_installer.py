import argparse
import importlib.util
import os
import struct
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

PACKAGE = Path(__file__).resolve().parents[1] / "distribution"


class InstallerTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.base = Path(temp.name).resolve()
        self.repo = self.base / "repo"
        self.repo.mkdir()
        self.source = self.base / "distribution"
        shutil.copytree(PACKAGE, self.source)

    def install(self, *flags, ok=True):
        result = subprocess.run([sys.executable, "-B", str(self.source / "install.py"),
                                 "--repo", str(self.repo), *flags], capture_output=True, text=True)
        self.assertEqual(result.returncode == 0, ok, result.stderr)
        return result

    def test_dry_run_is_read_only_and_repeat_install_is_idempotent(self):
        self.install("--dry-run")
        self.assertEqual(list(self.repo.iterdir()), [])
        self.install()
        files = {f: f.read_bytes() for f in self.repo.rglob("*") if f.is_file()}
        self.assertEqual(len(files), 7)
        self.assertIn("Already installed", self.install().stdout)
        self.assertEqual(files, {f: f.read_bytes() for f in self.repo.rglob("*") if f.is_file()})

    def test_guidance_preserves_bytes_on_update_and_rollback(self):
        guide = self.repo / "AGENTS.md"
        existing = b"\xef\xbb\xbf# Project rules\r\nkeep my spaces   \r\n\r\n"
        guide.write_bytes(existing)
        self.install()
        tail = b"\r\nUnrelated suffix.  \r\n"
        original = guide.read_bytes() + tail
        guide.write_bytes(original)
        self.assertTrue(original.startswith(existing))
        policy = self.source / "AGENTS.md"
        v1 = policy.read_bytes()
        policy.write_bytes(b"# Updated guidance\n")
        self.install()
        self.assertTrue(guide.read_bytes().endswith(tail))
        self.assertTrue(guide.read_bytes().startswith(existing))
        policy.write_bytes(v1)
        self.install()
        self.assertEqual(guide.read_bytes(), original)
        self.assertIn(existing, [p.read_bytes() for p in guide.parent.glob("AGENTS.md.bak.*")])

    def test_overrides_malformed_blocks_and_asset_collisions_abort_before_writes(self):
        override = self.repo / "AGENTS.override.md"
        override.write_text("active")
        self.install(ok=False)
        override.unlink()
        guide = self.repo / "AGENTS.md"
        guide.write_text("<!-- BEGIN ADAPTIVE ENGINEERING SYSTEM -->")
        self.install(ok=False)
        guide.unlink()
        asset = self.repo / ".codex/agents/eng_correctness.toml"
        asset.parent.mkdir(parents=True)
        asset.write_text("other person's role")
        self.install(ok=False)
        self.assertFalse(guide.exists())
        self.assertEqual(asset.read_text(), "other person's role")

    def test_modified_managed_assets_and_concurrent_writer_are_protected(self):
        self.install()
        guide = self.repo / "AGENTS.md"
        original = guide.read_bytes()
        guide.write_bytes(original.replace(b"architect.", b"architect. Extra local rule.", 1))
        self.install(ok=False)
        self.assertIn(b"Extra local rule.", guide.read_bytes())
        guide.write_bytes(original)
        asset = self.repo / ".agents/skills/engineering-team/SKILL.md"
        old = asset.read_bytes()
        asset.write_text("local edits")
        self.install(ok=False)
        self.assertEqual(asset.read_text(), "local edits")
        asset.write_bytes(old)
        src = self.source / "skills/engineering-team/SKILL.md"
        src.write_bytes(old + b"\nrevision")
        lock = self.repo / ".codex/engineering-system.install.lock"
        lock.touch()
        self.install(ok=False)
        self.assertTrue(lock.exists())
        self.assertEqual(asset.read_bytes(), old)
        lock.unlink()
        self.install()
        self.assertEqual(asset.read_bytes(), src.read_bytes())

    def test_failure_restores_prior_files(self):
        spec = importlib.util.spec_from_file_location("aces_install", self.source / "install.py")
        installer = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(installer)
        guide = self.repo / "AGENTS.md"
        guide.write_bytes(b"existing")
        replace = installer.replace
        def fail(path, data, backup=None):
            if path.name == "eng_worker.toml":
                raise OSError("injected write failure")
            replace(path, data, backup)
        with mock.patch.object(installer, "replace", fail):
            with self.assertRaisesRegex(OSError, "injected"):
                installer.install(argparse.Namespace(repo=self.repo, dry_run=False))
        self.assertEqual(guide.read_bytes(), b"existing")
        self.assertFalse(list(self.repo.rglob("*.toml")))
        self.install()

    def test_rollback_with_current_installer_and_earlier_payload(self):
        previous = self.base / "previous"
        shutil.copytree(self.source, previous)
        (self.source / "AGENTS.md").write_text("Newer policy")
        self.install()
        self.install("--source", str(previous))
        self.assertIn(b"Adaptive engineering protocol", (self.repo / "AGENTS.md").read_bytes())
        self.assertIn("Already installed", self.install("--source", str(previous), "--dry-run").stdout)

    def test_redirected_directory_refused(self):
        outside = self.base / "outside"
        outside.mkdir()
        try:
            (self.repo / ".codex").symlink_to(outside, target_is_directory=True)
        except OSError as err:
            self.skipTest(f"Cannot create symlink on this host: {err}")
        self.install(ok=False)
        self.assertFalse(list(outside.iterdir()))
        self.assertFalse((self.repo / "AGENTS.md").exists())

    @unittest.skipUnless(sys.platform.startswith("linux"), "Linux POSIX ACL")
    def test_backup_and_installed_guidance_preserve_named_acl(self):
        guide = self.repo / "AGENTS.md"
        guide.write_text("existing guidance")
        entries = [(1, 6, -1), (2, 4, os.getuid()), (4, 0, -1), (16, 4, -1), (32, 0, -1)]
        acl = struct.pack("<I", 2) + b"".join(struct.pack("<HHi", *e) for e in entries)
        os.setxattr(guide, "system.posix_acl_access", acl)
        with guide.open("ab", buffering=0) as previous:
            self.install()
            previous.write(b"late write on old descriptor")
        self.assertEqual(next(self.repo.glob("AGENTS.md.bak.*")).read_text(), "existing guidance")
        for file in (guide, next(self.repo.glob("AGENTS.md.bak.*"))):
            self.assertEqual(os.getxattr(file, "system.posix_acl_access"), acl)
