"""Replace an installed file while retaining its access controls."""
import ctypes
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile


def copy_access(path, temp):
    src, dst = path.stat(), temp.stat()
    if (src.st_uid, src.st_gid) != (dst.st_uid, dst.st_gid):
        os.chown(temp, src.st_uid, src.st_gid)
    shutil.copystat(path, temp)
    if sys.platform.startswith("linux"):
        acl = "system.posix_acl_access"
        if acl in os.listxattr(path):
            if os.getxattr(path, acl) != os.getxattr(temp, acl):
                raise OSError("Could not preserve file ACL")
        elif acl in os.listxattr(temp):
            os.removexattr(temp, acl)


def atomic_write(path, data, backup=None):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as stream:
        temp = Path(stream.name)
    try:
        existing = path.exists()
        if backup is not None and (backup.exists() or backup.is_symlink()):
            raise FileExistsError(backup)
        if existing and sys.platform == "darwin":
            # macOS cp -p also copies extended ACL entries.
            if subprocess.run(["/bin/cp", "-p", str(path), str(temp)]).returncode:
                raise OSError(f"Could not preserve permissions on {path}")
        temp.write_bytes(data)
        if existing and os.name == "nt":
            kernel = ctypes.WinDLL("kernel32", use_last_error=True)
            if not kernel.ReplaceFileW(str(path), str(temp), str(backup) if backup else None, 0, None, None):
                raise ctypes.WinError(ctypes.get_last_error())
            return
        if existing:
            copy_access(path, temp)
        if backup is not None:
            with tempfile.NamedTemporaryFile(dir=backup.parent, delete=False) as stream:
                scratch = Path(stream.name)
            try:
                if sys.platform == "darwin":
                    if subprocess.run(["/bin/cp", "-p", str(path), str(scratch)]).returncode:
                        raise OSError(f"Could not back up {path}")
                else:
                    shutil.copyfile(path, scratch)
                copy_access(path, scratch)
                os.link(scratch, backup)  # Publish a private copy without clobbering.
            finally:
                scratch.unlink(missing_ok=True)
        os.replace(temp, path)
    finally:
        temp.unlink(missing_ok=True)
