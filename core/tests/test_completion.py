import json
from contextlib import closing
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from unittest import mock
import runpy


TOOLS = Path(__file__).resolve().parents[1] / "tools"
PASS = [sys.executable, "-c", "from pathlib import Path; assert Path('input').read_text() == 'ok'"]


class CompletionTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(dir=Path.cwd())
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.input = self.root / "input"
        self.input.write_text("ok")

    def invoke(self, *args, session="parent", payload=None, success=True):
        proc = subprocess.run([sys.executable, "-B", str(TOOLS / "completion.py"), *args],
                              input=json.dumps(payload), cwd=self.root, text=True,
                              capture_output=True, env={**os.environ, "CODEX_THREAD_ID": session})
        if success:
            self.assertEqual(proc.returncode, 0, proc.stderr)
        return proc

    def event(self, name="Stop", session="parent", **fields):
        data = dict(cwd=str(self.root), session_id=session, hook_event_name=name,
                    turn_id="first", stop_hook_active=False)
        data.update(fields)
        return json.loads(self.invoke("stop", payload=data).stdout)

    def arm(self, command=PASS):
        self.invoke("arm", "--input", "input", "--", *command)

    def test_light_task_writes_nothing(self):
        self.assertEqual(self.event("UserPromptSubmit"), {})
        self.assertEqual(self.event(), {})
        self.assertFalse((self.root / ".aces-local").exists())

    def test_concurrent_sessions_do_not_share_locks_or_receipts(self):
        self.arm()
        database = next((self.root / ".aces-local").glob("*.sqlite3"))
        with closing(sqlite3.connect(database)) as db:
            db.execute("BEGIN EXCLUSIVE")
            self.assertEqual(self.event(session="other"), {})
        self.assertEqual(self.event()["decision"], "block")
        self.invoke("check", "--", *PASS)
        self.assertEqual(self.event(), {})
        self.assertEqual(self.event(), {})

    def test_later_edits_and_failed_retry_invalidate_pass(self):
        self.arm()
        self.invoke("check", "--", *PASS)
        self.input.write_text("changed")
        self.assertEqual(self.event()["decision"], "block")
        result = self.invoke("check", "--", *PASS, success=False)
        self.assertNotEqual(result.returncode, 0)
        self.input.write_text("ok")
        self.assertIn("unverified", self.event(stop_hook_active=True)["systemMessage"])

    def test_command_cannot_be_substituted_and_exit_code_survives(self):
        fail = [sys.executable, "-c", "raise SystemExit(7)"]
        self.arm(fail)
        self.assertNotEqual(self.invoke("check", "--", *PASS, success=False).returncode, 0)
        self.assertEqual(self.invoke("check", "--", *fail, success=False).returncode, 7)
        self.assertEqual(self.event()["decision"], "block")

    def test_mutation_during_check(self):
        change = [sys.executable, "-c", "from pathlib import Path; Path('input').write_text('new')"]
        self.arm(change)
        self.assertNotEqual(self.invoke("check", "--", *change, success=False).returncode, 0)
        self.assertEqual(self.event()["decision"], "block")

    def test_fresh_prompt_clears_interrupted_work(self):
        self.arm()
        self.assertEqual(self.event("UserPromptSubmit", prompt="new task", turn_id="next"), {})
        self.assertEqual(self.event(turn_id="next"), {})

    def test_continuation_preserves_the_check(self):
        self.arm()
        retry = self.event()["reason"]
        self.assertEqual(self.event("UserPromptSubmit", prompt=retry, turn_id="continuation"), {})
        self.invoke("check", "--", *PASS)
        self.assertEqual(self.event(stop_hook_active=True, turn_id="continuation"), {})

    def test_hook_installer_preserves_unrelated_config_and_is_repeatable(self):
        existing = {"hooks": {"Stop": [{"hooks": [{"type": "command", "command": "unrelated"}]}]}}
        config = self.root / "hooks.json"
        original = json.dumps(existing).encode()
        config.write_bytes(original)
        toml = self.root / "config.toml"
        toml.write_bytes(b"# retain comments\n[features]\nhooks=true\n")
        install = [sys.executable, "-B", str(TOOLS / "install_hook.py"), "--codex-home", str(self.root)]
        subprocess.run(install, capture_output=True, check=True)
        first = config.read_bytes()
        subprocess.run(install, capture_output=True, check=True)
        self.assertEqual(config.read_bytes(), first)
        groups = json.loads(first)["hooks"]
        self.assertEqual(groups["Stop"][0], existing["hooks"]["Stop"][0])
        self.assertEqual(len(groups["Stop"]), 2)
        self.assertEqual(len(groups["UserPromptSubmit"]), 1)
        self.assertEqual(toml.read_bytes(), b"# retain comments\n[features]\nhooks=true\n")
        backup = next((self.root / "engineering-system-hooks").glob("hooks-before-*.json"))
        self.assertEqual(backup.read_bytes(), original)

    def test_hook_receipt_failure_restores_config(self):
        config = self.root / "hooks.json"
        original = b'{"hooks": {}}\n'
        config.write_bytes(original)
        install = runpy.run_path(str(TOOLS / "install_hook.py"))["install"]
        replace = install.__globals__["atomic_write"]
        def fail_on_receipt(path, data, backup=None):
            if path.name == "registration.json":
                raise OSError("receipt unavailable")
            replace(path, data, backup)
        with mock.patch.dict(install.__globals__, atomic_write=fail_on_receipt):
            with self.assertRaisesRegex(OSError, "receipt unavailable"):
                install(self.root)
        self.assertEqual(config.read_bytes(), original)
        install(self.root)
