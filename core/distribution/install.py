"""Install the distribution into a Codex profile or an explicitly selected repository."""
import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import sys


BASE = Path(__file__).resolve().parent
sys.path.insert(0, str(BASE))
from managed_write import atomic_write as replace

START = b"<!-- BEGIN ADAPTIVE ENGINEERING SYSTEM -->"
END = b"<!-- END ADAPTIVE ENGINEERING SYSTEM -->"


def checked(path):
    # Resolve missing leaves too: a symlinked parent could redirect an atomic replace.
    if path.is_symlink() or path.resolve() != path:
        raise ValueError(f"Redirected installation path: {path}")
    if path.exists() and not path.is_file():
        raise ValueError(f"Expected a regular file: {path}")
    return path


def read(path):
    checked(path)
    return path.read_bytes() if path.exists() else None


def guidance(old, source):
    old.decode("utf-8-sig")  # Refuse other encodings instead of mixing them.
    newline = b"\r\n" if b"\r\n" in old else b"\n"
    policy = newline.join(source.strip().splitlines())
    block = START + newline + policy + newline + END
    if START in old or END in old:
        if old.count(START) != 1 or old.count(END) != 1 or old.index(END) < old.index(START):
            raise ValueError("Malformed existing managed block; aborting.")
        return old[:old.index(START)] + block + old[old.index(END) + len(END):]
    separator = b"" if not old or old == b"\xef\xbb\xbf" else newline
    return old + separator + block + newline


def plan(guide, codex, skills, source_dir=BASE):
    override = guide.with_name("AGENTS.override.md")
    if (read(override) or b"").decode("utf-8-sig").strip():
        raise ValueError(f"Active override {override}; integrate the policy there explicitly.")
    manifest = codex / "engineering-system-installed.json"
    manifest_bytes = read(manifest)
    previous = json.loads(manifest_bytes) if manifest_bytes is not None else {}
    if not isinstance(previous, dict) or any(not isinstance(v, str) for v in previous.values()):
        raise ValueError(f"Invalid installer receipt: {manifest}")
    old = read(guide)
    updated = guidance(old or b"", (source_dir / "AGENTS.md").read_bytes())
    def block_digest(content):
        block = content.split(START, 1)[1].split(END, 1)[0]
        return hashlib.sha256(block.replace(b"\r\n", b"\n")).hexdigest()
    expected = block_digest(updated)
    if old and START in old:
        current = block_digest(old)
        if current not in (expected, previous.get("guidance")):
            raise ValueError(f"Locally modified or unrecognized managed guidance: {guide}")
    changes = [(guide, old, updated)]
    owned = {"guidance": expected}
    for directory, target in [(source_dir / "agents", codex / "agents"), (source_dir / "skills", skills)]:
        for source in sorted(directory.rglob("*")):
            if not source.is_file():
                continue
            name = source.relative_to(source_dir).as_posix()
            destination = target / source.relative_to(directory)
            old = read(destination)
            new = source.read_bytes()
            if old is not None and old != new and hashlib.sha256(old).hexdigest() != previous.get(name):
                raise ValueError(f"Unmanaged or locally modified asset: {destination}")
            owned[name] = hashlib.sha256(new).hexdigest()
            changes.append((destination, old, new))
    if previous.keys() - owned.keys():
        raise ValueError("This update removes installed assets; review them before migration.")
    changes.append((manifest, manifest_bytes, (json.dumps(owned, indent=2) + "\n").encode()))
    return [entry for entry in changes if entry[1] != entry[2]]


def install(args):
    if args.repo:
        root = args.repo.expanduser().resolve(strict=True)
        if not root.is_dir():
            raise ValueError("Repository directory does not exist.")
        codex, skills, guide = root / ".codex", root / ".agents/skills", root / "AGENTS.md"
    else:
        codex = Path(os.environ.get("CODEX_HOME") or Path.home() / ".codex").expanduser().absolute()
        skills, guide = Path.home() / ".agents/skills", codex / "AGENTS.md"
    source_dir = getattr(args, "source", BASE).resolve(strict=True)
    changes = plan(guide, codex, skills, source_dir)
    if not changes or args.dry_run:
        for path, _, _ in changes:
            print(f"WOULD WRITE {path}")
        if not changes:
            print("Already installed.")
        return
    codex.mkdir(parents=True, exist_ok=True)
    lock = codex / "engineering-system.install.lock"
    lock.touch(exist_ok=False)
    written = []
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
    try:
        for path, old, new in plan(guide, codex, skills, source_dir):
            if read(path) != old:
                raise ValueError(f"File changed during installation: {path}")
            backup = path.with_name(path.name + ".bak." + stamp) if old is not None else None
            replace(path, new, backup)
            written.append((path, old, new))
            print(f"WRITE {path}")
    except (OSError, ValueError):
        for path, old, new in reversed(written):
            if read(path) == new:
                if old is None:
                    path.unlink()
                else:
                    replace(path, old)
        raise
    finally:
        lock.unlink()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", type=Path, help="Install repository-scoped guidance")
    parser.add_argument("--source", type=Path, default=BASE, help="Install assets from a reviewed distribution checkout")
    parser.add_argument("--dry-run", action="store_true")
    try:
        install(parser.parse_args())
    except (OSError, ValueError) as exc:
        sys.exit(str(exc))
