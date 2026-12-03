# Instance-wide context

A private state directory identifies one Cortex instance. Project context stays in separate databases. The instance catalog uses a separate SQLite file, `.instance-global.sqlite`, alongside the project databases. All projects using this state directory can read published catalog entries. Use different directories for unrelated installations. An optional read-only seed file can supply additional operator-curated entries.

## Publication

The instance operator grants publication to an appropriately trusted launcher with both `CORTEX_ADMIN=1` and `CORTEX_CATALOG_STEWARD=1`. The steward chooses a verified, currently valid project node and reviews it for cross-project applicability. Use `context_publish_global` with its `taskId`, `sourceNodeId`, `sourceRevision`, an instance-wide `globalId`, a newly curated `subject`, `content` and `evidence` array that can safely be shared with every project. The tool never includes private source content, evidence or identity fields in its output automatically. Write citations and supporting evidence suitable for the whole instance. Credentials and private project details belong outside the catalog.

Provide `expectedRevision: 0` to create a global entry. To revise, supply its current revision and a verified source. The entry retains the source authority and type. The validity interval begins on publication. An explicitly supplied end date may shorten the source interval. A publication captures the source at a particular revision; subsequent source edits and withdrawals require steward review and explicit republication or retirement. The global history retains all revisions, including text later retired.

`context_invalidate_global` takes `globalId`, `expectedRevision`, a public reason and public supporting evidence. It retires an entry permanently. `context_global_history` accepts `globalId`, optional `asOf`, `afterRevision`, and `limit`. Each catalog revision carries a timestamp and sequence number per entry. The private audit column also identifies the publishing project, session, agent, originating task and exact source revision. The MCP tools expose the curated portion of each revision. The state directory's OS owner can inspect the full audit trail.

Every mutation commits in a transaction on the catalog database with optimistic revision checking. Source validation reads the project within the request transaction. Publication changes only the catalog. Back up the instance state using closed servers or SQLite-consistent backups of each file.
