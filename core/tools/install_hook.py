"""Register only the supplemental completion hook. Requires Python 3.11+."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import shlex
import sys
import tomllib


EVENTS = ("Stop", "UserPromptSubmit")


sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "distribution"))
from managed_write import atomic_write


def registration(script):
    if os.name == "nt":
        # The default Windows hook runner uses cmd.exe /C.
        words = [str(Path(sys.executable).resolve()), str(script)]
        if any(any(c in word for c in '%!"^&|<>\r\n`$') for word in words):
            raise ValueError("Install Python and the hook under shell-safe Windows paths.")
        interpreter, filename = [f'"{word}"' if " " in word else word for word in words]
        command = f'{interpreter} -I -B {filename} stop'
    else:
        command = shlex.join([sys.executable, "-I", "-B", str(script), "stop"])
    return {"hooks": [{"type": "command", "command": command, "timeout": 15}]}


def install(home):
    if not home.is_dir():
        raise ValueError("Choose an existing Codex home.")
    if (home / "config.toml").exists():
        config = tomllib.loads((home / "config.toml").read_text(encoding="utf-8-sig"))
        if any(event in config.get("hooks", {}) for event in EVENTS):
            raise ValueError("Inline hooks exist for these events. Review and merge in the existing layer.")
    directory = home / "engineering-system-hooks"
    directory.mkdir(mode=0o700, exist_ok=True)
    config_path = home / "hooks.json"
    manifest = directory / "registration.json"
    lock = directory / "install.lock"
    if directory.is_symlink() or directory.resolve() != directory or config_path.is_symlink():
        raise ValueError("Review redirected hook paths before installing.")
    lock.touch(exist_ok=False)
    try:
        original = config_path.read_bytes() if config_path.exists() else None
        config = json.loads(original) if original is not None else {}
        hooks = config.setdefault("hooks", {})
        old = json.loads(manifest.read_bytes()) if manifest.exists() else None
        content = Path(__file__).with_name("completion.py").read_bytes()
        digest = hashlib.sha256(content).hexdigest()
        script = directory / f"completion-{digest}.py"
        new = registration(script)
        for event in EVENTS:
            groups = hooks.setdefault(event, [])
            if not isinstance(groups, list):
                raise ValueError(f"Invalid hook groups for {event}.")
            if groups.count(new) == 1:
                continue
            if new in groups:
                raise ValueError(f"Duplicate completion hook in {event}.")
            if old is None:
                groups.append(new)
            elif groups.count(old) == 1:
                groups[groups.index(old)] = new
            else:
                raise ValueError(f"Existing managed entry in {event} was edited. Review it first.")
        if script.exists():
            if script.read_bytes() != content:
                raise ValueError("Installed script digest mismatch.")
        else:
            with script.open("xb") as stream:
                stream.write(content)
        candidate = (json.dumps(config, indent=2) + "\n").encode()
        changed = original is None or json.loads(original) != config
        if changed:
            backup = None
            if original is not None:
                backup = directory / ("hooks-before-" + hashlib.sha256(original).hexdigest() + ".json")
                if backup.exists():
                    if backup.read_bytes() != original:
                        raise ValueError("Existing hook backup has unexpected contents.")
                    backup = None
            if (config_path.read_bytes() if config_path.exists() else None) != original:
                raise ValueError("hooks.json changed during installation. Retry.")
            atomic_write(config_path, candidate, backup)
        if new != old:
            try:
                atomic_write(manifest, json.dumps(new).encode())
            except OSError:
                if changed and config_path.read_bytes() == candidate:
                    if original is None:
                        config_path.unlink()
                    else:
                        atomic_write(config_path, original)
                raise
        print(f"Registered {script}\nReview the two entries in /hooks or Settings > Hooks.")
    finally:
        lock.unlink()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--codex-home", type=Path,
                        default=Path(os.environ.get("CODEX_HOME") or Path.home() / ".codex"))
    args = parser.parse_args()
    install(args.codex_home.resolve())


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError) as exc:
        sys.exit(str(exc))
