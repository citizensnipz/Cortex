"""Opt-in Codex Stop gate for a real acceptance command and its declared inputs."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import uuid


RETRY = ("Run the declared acceptance command with completion.py check in the parent "
         "task. If verification is blocked, report the blocker and mark the work unverified.")


def state_file(root, session):
    key = hashlib.sha256(session.encode()).hexdigest()
    directory = root / ".aces-local"
    if directory.resolve() != directory:
        raise ValueError("The evidence directory must be inside the task working directory.")
    path = directory / (key + ".sqlite3")
    if path.resolve() != path:
        raise ValueError("The evidence database must be a regular local file.")
    return path


def connect(path):
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    db = sqlite3.connect(path, timeout=3)
    db.execute("""CREATE TABLE IF NOT EXISTS gates
        (session TEXT PRIMARY KEY, generation TEXT, root TEXT, inputs TEXT,
         argv TEXT, passed TEXT, blocked_turn TEXT)""")
    return db


def snapshot(root, names):
    values = {}
    for name in names:
        path = (root / name).resolve()
        if not path.is_relative_to(root) or path == root:
            raise ValueError(f"Input outside the working directory: {name}")
        if path.is_file():
            with path.open("rb") as stream:
                values[name] = hashlib.file_digest(stream, "sha256").hexdigest()
        elif path.exists():
            raise ValueError(f"Expected a file: {name}")
        else:
            values[name] = None
    return json.dumps(values, sort_keys=True)


def session_id():
    value = os.environ.get("CODEX_THREAD_ID")
    if not value:
        raise ValueError("Run from the parent Codex task with CODEX_THREAD_ID available.")
    return value


def arm(args):
    session = session_id()
    root = Path.cwd().resolve()
    if not args.command or args.command[0] != "--" or len(args.command) < 2:
        raise ValueError("Supply -- followed by the acceptance command and its arguments.")
    inputs = sorted({str(Path(name)) for name in args.input})
    if any(Path(name).is_absolute() for name in inputs):
        raise ValueError("Use input paths relative to the task working directory.")
    snapshot(root, inputs)
    with connect(state_file(root, session)) as db:
        db.execute("INSERT INTO gates VALUES (?, ?, ?, ?, ?, NULL, NULL)",
                   (session, uuid.uuid4().hex, str(root), json.dumps(inputs),
                    json.dumps(args.command[1:])))
    print("Completion check armed for this task.")


def check(args):
    session = session_id()
    root = Path.cwd().resolve()
    path = state_file(root, session)
    if not path.is_file():
        raise ValueError("No completion check is armed in this working directory.")
    with connect(path) as db:
        row = db.execute("SELECT generation, root, inputs, argv FROM gates WHERE session=?",
                         (session,)).fetchone()
        if row is None:
            raise ValueError("No completion check is armed for this task.")
        previous, directory, inputs, command = row
        if str(root) != directory or args.command != ["--", *json.loads(command)]:
            raise ValueError("Run check with the same working directory and -- command used to arm.")
        generation = uuid.uuid4().hex
        updated = db.execute("UPDATE gates SET generation=?, passed=NULL "
                             "WHERE session=? AND generation=?", (generation, session, previous))
        if not updated.rowcount:
            raise ValueError("Another check started. Retry after it finishes.")
    names = json.loads(inputs)
    before = snapshot(root, names)
    result = subprocess.run(args.command[1:], cwd=root, check=False)
    if result.returncode:
        return result.returncode
    if snapshot(root, names) != before:
        raise ValueError("Inputs changed during verification. Rerun the check.")
    with connect(path) as db:
        updated = db.execute("UPDATE gates SET passed=? WHERE session=? AND generation=?",
                             (before, session, generation))
        if not updated.rowcount:
            raise ValueError("The check was superseded.")
    print("Acceptance command passed for the recorded inputs.")
    return 0


def stop(event):
    kind = event["hook_event_name"]
    if kind not in ("Stop", "UserPromptSubmit"):
        return {}
    session = event["session_id"]
    root = Path(event["cwd"]).resolve()
    if not (root / ".aces-local").is_dir():
        return {}
    path = state_file(root, session)
    if not path.is_file():
        return {}
    with connect(path) as db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute("SELECT inputs, passed, blocked_turn FROM gates WHERE session=?",
                         (session,)).fetchone()
        if row is None:
            return {}
        inputs, passed, blocked_turn = row
        if kind == "UserPromptSubmit":
            # Some clients expose a Stop continuation as a synthetic prompt.
            if blocked_turn and (event.get("turn_id") == blocked_turn or event.get("prompt") == RETRY):
                return {}
            db.execute("DELETE FROM gates WHERE session=?", (session,))
            return {}
        try:
            current = passed is not None and snapshot(root, json.loads(inputs)) == passed
        except (OSError, ValueError):
            current = False
        if current or event.get("stop_hook_active"):
            db.execute("DELETE FROM gates WHERE session=?", (session,))
            if not current:
                return {"systemMessage": "Completion remains unverified. The check did not pass for the current inputs."}
            return {}
        db.execute("UPDATE gates SET blocked_turn=? WHERE session=?", (event["turn_id"], session))
        return {"decision": "block", "reason": RETRY}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    configure = commands.add_parser("arm")
    configure.add_argument("--input", action="append", required=True)
    configure.add_argument("command", nargs=argparse.REMAINDER)
    run = commands.add_parser("check")
    run.add_argument("command", nargs=argparse.REMAINDER)
    commands.add_parser("stop")
    args = parser.parse_args()
    if args.action == "stop":
        event = json.load(sys.stdin)
        try:
            answer = stop(event)
        except (KeyError, OSError, sqlite3.Error, ValueError):
            warning = "The completion evidence could not be read. Report this task as unverified."
            answer = ({"systemMessage": warning} if event.get("stop_hook_active") or event.get("hook_event_name") != "Stop"
                      else {"decision": "block", "reason": warning})
        print(json.dumps(answer))
    elif args.action == "arm":
        arm(args)
    else:
        return check(args)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, sqlite3.Error) as error:
        sys.exit(str(error))
