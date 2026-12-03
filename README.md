# Cortex

Cortex (Contextual Orchestration Runtime and Task Execution) adds an optional, persistent context service to the adaptive engineering system. A task can resume by ID from another session. A consumer can ask why a claim matters, who contributed it, which evidence supports it and which revision applied at a past time. The engineering protocol still determines the level of effort and who reviews the work.

## Start the local MCP server

Use Node.js 24 with npm on Linux or macOS. Python 3.11+ is needed only for the preserved engineering tools and Codex workspace preparation. From a clean checkout run:

```sh
./scripts/setup.sh
export CORTEX_STATE_DIR="$HOME/.local/state/cortex"
export CORTEX_PROJECT=example
export CORTEX_AGENT=lead
export CORTEX_REPOSITORIES='["example/service"]'
node dist/mcp/server.js
```

On a managed cloud computer with writable storage under /workspace, choose a private directory such as /workspace/cortex-private-state. Place it outside every repository. Start the Node command as a subprocess of an MCP client. Stdio carries the protocol. A silent process waiting for input is normal. The compiled entry point, arguments and environment also work with other stdio MCP clients.

## Use Cortex with Codex

The following prepares a **new workspace** for an opted-in session. Run it from this checkout. Choose a fresh directory with an existing parent and keep the exported state directory from the previous example. The workspace can be used for new work or for coordinating explicitly attached work directories.

```sh
python3 -B integrations/codex/prepare.py /workspace/cortex-session \
  --project example --agent lead --repository example/service
codex -C /workspace/cortex-session
```

Review the project configuration and trust the prepared workspace in a client that supports project-scoped configuration. For work in an existing codebase, grant access deliberately with Codex's `--add-dir` option and say which repository the task concerns. Repository names in Cortex are authorization labels and reference metadata. Registering a name grants no filesystem permissions. For a second agent identity, prepare another session directory with its own agent name, authorized repository list and an assignment from the project steward.

For a context-free baseline, use the preserved checkout under `core/` or follow its repo-scoped installer instructions in a **new** disposable workspace. Context alone is usable through stdio without Codex.

## Project map

| Path | Contents |
| --- | --- |
| `core/` | Verbatim reviewed baseline, Python installer, optional hooks, existing tests and decision 0001 |
| `context-engine/` | Typed task and node operations, versioned storage, global catalog and retrieval |
| `mcp/server.ts` | Official MCP SDK, tool discovery, validation, transaction and response handling |
| `integrations/codex/` | Explicit isolated activation and additive engineering guidance |
| `scripts/setup.sh` | Locked dependency installation and TypeScript compilation |
| `docs/` | Architecture, schema, lifecycle, retrieval and operations |

See [baseline provenance](BASELINE.md), [architecture decisions](docs/architecture/index.md), [task lifecycle](docs/tasks.md), [node schema and graph](docs/nodes.md), [global catalog](docs/catalog.md), [resolution](docs/resolution.md), [MCP operations](docs/mcp.md) and [cloud storage, disable and rollback](docs/operations.md).
