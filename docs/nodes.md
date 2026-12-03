# Context schema and graph

The persisted node has schemaVersion 1. Records are JSON documents in SQLite, keyed by stable ID and positive revision. Node and edge changes append snapshots alongside the project event log in one transaction. The server supplies creation and modification times, agent, session and project identity. Every record names an authorized originating task. A correction to the substance of an observation should preserve its original record and cite it in a new node.

| Fields | Meaning |
| --- | --- |
| `id`, `revision`, `schemaVersion` | Server UUID, optimistic version, record format |
| `category` | working, episodic, semantic, procedural |
| `nodeType` | objective, constraint, definition, decision, observation, hypothesis, failure, solution, dependency, procedure, checkpoint |
| `scope`, `scopeId` | Agent, task, repository or project visibility within the bound project. The separate operator-supplied global catalog provides instance-wide context. |
| `subject`, `content`, `metadata` | Summary string and two extensible JSON objects |
| `authority`, `verification` | Origin of the claim and independent lifecycle status |
| `provenance`, `evidence` | Nonempty list of origin descriptions, and references to evidence such as a test result, source location or written authorization. Clients should include immutable revision references where available. |
| `originatingAgent`, `originatingSession`, `originatingTask`, `lastEditor` | Authenticated launcher identity, session, task and author of the last revision |
| `repositories`, `branches`, `commits`, `files`, `symbols` | Repository labels and source references. Use qualified paths when a record spans repositories. |
| `createdAt`, `updatedAt`, `validFrom`, `validUntil` | Recording time and optional real-world validity interval, inclusive start and exclusive end. Instants normalize to UTC. |
| `inheritToChildren`, `sharedWithTasks` | Explicit task inheritance and additional authorized task audiences |
| `reason` | Explanation attached to a verification, promotion, invalidation or supersession revision |

## Lifecycle

Call `context_record` to create revision 1. A source with user authority requires steward privileges and supporting evidence. All records start proposed. Ordinary agents can record task or agent knowledge and share it with other tasks they can access. A project or repository publication requires a steward. Readers need a current task assignment or steward privileges. Repository allowlists apply across sharing and inheritance. Related tasks have independent audiences. Child tasks inherit a task-scoped record only when it declares inheritance and the caller can traverse the parent assignments.

A steward uses `context_validate` with evidence and an expected revision to verify or dispute a claim. Verification preserves source authority. Evidence consists of references supplied by the caller, and a steward must inspect them. Credibility of an external reference cannot be assessed by the storage layer. A verified record can be promoted by a steward to a broader task, repository or project audience. Global catalog curation is a separate operator action. Retirement via `context_invalidate` requires a reason and evidence. Its author can retire proposed knowledge, while a steward must retire verified knowledge. Terminal records retain their history. For a new version of a claim, record a successor, verify it, then create the supersedes relation. The server atomically retires the old record.

Use `context_relate` with both node IDs, both expected revisions, a relationship type and evidence. The source node must be writable. Every edge change advances its source revision. Edge types are depends_on, contradicts, supersedes, caused_by, resolved_by, constrains, derived_from, applies_to, validates and related_to. A steward must authorize validates and supersedes edges. Supersedes is final. End other relations with the same source, target and type and action `end`. A cycle is representable; consumers traversing relationships must track visited nodes.

`context_history` returns the selected snapshot, authorized revisions and active adjacent edges. Use `afterRevision` and `limit` to page revisions. Use `asOf` for an earlier graph snapshot. Read permissions apply to the current view and requested historical snapshot. An edge is visible only when both endpoints are accessible through the task. The project event log records changes for local inspection by the trusted storage operator.

## Example record

```json
{
  "taskId": "replace-with-task-id",
  "category": "episodic",
  "nodeType": "observation",
  "subject": "Installer preserves a named ACL",
  "content": {"platform": "linux", "result": "passed"},
  "provenance": ["Local installer verification run"],
  "evidence": ["tests/test_installer.py at e2b7d7f"],
  "files": ["tests/test_installer.py"]
}
```
