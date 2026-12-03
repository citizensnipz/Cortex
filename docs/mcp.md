# MCP interface

The server implements MCP stdio using the official TypeScript SDK. Initialize and request `tools/list` for the installed version's schemas. Call tools with structured JSON arguments. Results include a JSON text representation for text clients and the same value under `structuredContent.result`. A tool error sets `isError`. Client code must check it before consuming an expected result. Mutating a versioned entity requires the indicated expected revision. Resume or inspect after a conflict.

| Operation | Purpose |
| --- | --- |
| `context_begin_task` | Create from an objective or resume by task ID |
| `context_resolve` | Retrieve a bounded, authorized package for a task |
| `context_record` | Create proposed knowledge with origin and provenance |
| `context_relate` | Connect two visible nodes; add or end a typed relationship |
| `context_checkpoint` | Save resumable working state and references |
| `context_validate` | Steward verifies or disputes from evidence |
| `context_promote` | Steward broadens the scope of verified project knowledge |
| `context_invalidate` | Retire a claim while retaining its revisions |
| `context_complete_task` | Persist outcome, resulting commits and optional task-visible evidence references |
| `context_history`, `context_task_history` | Inspect authorized versions, past relationships and checkpoints |

Instance catalog operations and their additional operator permission are documented in [Global catalog](catalog.md). For example, call `context_begin_task` with `{"objective":"Review installer behavior","acceptanceCriteria":["Confirm rollback preserves prior settings"]}`. Copy its returned `id` into `taskId` for `context_record`. Supply a category, node type, subject, content object, and provenance array. Retrieve it with `context_resolve`, then checkpoint with the task's current revision. Task and node revision counters are independent. Ending the MCP connection leaves the task available to its assigned agents.
