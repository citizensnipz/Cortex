"""Prepare a new, opt-in Codex workspace outside the source checkout."""
import argparse
import json
from pathlib import Path
import shutil
import subprocess
import sys

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("directory", type=Path, help="New workspace with an existing parent")
parser.add_argument("--project", required=True, help="Cortex project identifier")
parser.add_argument("--agent", default="lead")
parser.add_argument("--repository", action="append", default=[])
args = parser.parse_args()
root = Path(__file__).resolve().parents[2]
workspace = args.directory.resolve()
if workspace.is_relative_to(root):
    parser.error("Choose a new workspace outside the Cortex checkout")
entry = root / "dist/mcp/server.js"
node = shutil.which("node")
if not entry.is_file() or not node:
    parser.error("Build Cortex and install Node.js 24 before preparing the workspace")
workspace.mkdir(mode=0o700, exist_ok=False)
subprocess.run([sys.executable, "-I", "-B", str(root / "core/distribution/install.py"),
                "--repo", str(workspace)], check=True)
guide = workspace / "AGENTS.md"
with guide.open("ab") as stream:
    stream.write(b"\n" + Path(__file__).with_name("context-workflow.md").read_bytes())

# Workspace-scoped MCP endpoint. The operator supplies an external state directory.
config = workspace / ".codex/config.toml"
with config.open("x") as stream:
    stream.write("[mcp_servers.cortex]\n")
    stream.write("command = " + json.dumps(node) + "\n")
    stream.write("args = [" + json.dumps(str(entry)) + "]\n")
    stream.write('env_vars = ["CORTEX_STATE_DIR"]\n')
    stream.write("[mcp_servers.cortex.env]\n")
    for key, value in {"CORTEX_PROJECT":args.project, "CORTEX_AGENT":args.agent,
                       "CORTEX_REPOSITORIES":json.dumps(args.repository), "CORTEX_ADMIN":"0"}.items():
        stream.write(key + " = " + json.dumps(value) + "\n")
print("Prepared workspace:", workspace)
