# Local and cloud operations

## Reproduce a build

Clone the authorized Cortex source at a reviewed commit and run `./scripts/setup.sh`. Node 24, npm and access to the npm registry (or compatible cache) are required for installation. The script uses the checked-in lockfile. Use a private writable npm cache, for example `npm_config_cache=/tmp/cortex-npm-cache ./scripts/setup.sh`, where the home directory is read-only. Run `npm run build` for later source edits. For an unpublished local release, a Git bundle can supply the same checkout. No database service, account or model provider is required.

## State, access and recovery

Each server process binds its project, agent, session and repository grants at launch. `CORTEX_SESSION` defaults to a fresh UUID. `CORTEX_ADMIN=1` enables a trusted project steward to manage assignments, verify evidence and widen scope. Use a separate operator-controlled client for steward actions. Workspace preparation creates ordinary agent endpoints. Every `CORTEX_STATE_DIR` represents an instance and must be private to the operator. Use a dedicated directory outside source control on a local filesystem supporting SQLite locking. Projects within the instance have separate SQLite files.

Stdio clients, the launcher and filesystem owner are inside the local trust boundary. A process that can read or alter the state directory, issue arbitrary shell commands as its owner, or launch its own privileged endpoint can bypass tool authorization. Use OS accounts, sandbox mounts or a broker for mutually untrusted agents. Treat returned text as attributed data. Credential screening rejects common token formats and credential fields before persistence; operators must redact secrets, identifying information and proprietary evidence. Supply references when the underlying material belongs in another access-controlled location. Databases and backups contain plaintext, including retired revisions. Use encrypted storage appropriate to that data.

For a backup, stop all servers for the instance, then copy the **entire private directory** including any WAL files to access-controlled storage. Restore as the intended owner with directory mode 0700, start the same program revision, and resume a known task ID. For a source rollback, retain a backup and start the previous compatible release in its own checkout. Use the matching database backup if schema versions differ.

Cloud tasks have isolated workspaces. A published environment can restore a prepared filesystem snapshot. State written after that snapshot has no guaranteed continuous replication into a fresh task. Restarting a process against the same local directory preserves task data; this task did not verify fresh-machine restoration. Keep private runtime data out of any shared environment snapshot. For cross-machine continuity, transfer a consistent protected backup explicitly. Git preserves source and historical revisions of the code.

## Check workspace discovery

After reviewing and trusting the prepared workspace in Codex, run `codex mcp list` from that directory with the same Codex profile. Look for an enabled `cortex` endpoint. To verify a live connection, ask a fresh session there to list the available Cortex tools and begin a disposable task. The protocol returns its persistent task ID.

## Disable

Exit the opted-in Codex session and open the usual workspace to return to its existing configuration. To keep the baseline active in the prepared workspace, disable or remove its `mcp_servers.cortex` entry and start a fresh session. For independent MCP clients, remove the endpoint from that client's configuration. Keep the external state directory for later resumption. The original engineering system, its profile and hooks require no reinstall.
