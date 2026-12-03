# Task state and resumption

A task is a durable project record with a server-issued UUID. Its revision starts at 1. The server assigns the calling agent and records the current session. Authentication, authorized repositories and project identity come from the trusted local launcher. Each non-administrator must be assigned to a task and allowed every repository associated with it. Only an administrator can assign other agents. Task access gives those agents access to the task snapshot, including its checkpoint, objectives and questions. Choose the audience before adding private material.

| Operation | Required input | Effect |
| --- | --- | --- |
| `context_begin_task` | `objective` | Creates an active task. Optional creation fields are `parentTask`, `relatedTasks`, `acceptanceCriteria`, `repositories`, `startingCommits` and `assignedAgents`. |
| `context_begin_task` | `taskId` alone | Returns the current snapshot, including status, revision and latest checkpoint. |
| `context_checkpoint` | `taskId`, `expectedRevision`, `note` | Appends a revision, records the writing session and optionally replaces fields. |
| `context_complete_task` | `taskId`, `expectedRevision`, `summary` | Persists the outcome, optional `resultingCommits` and optional replacement `nodeIds` in one revision. Omitting `nodeIds` retains checkpoint references. |
| `context_task_history` | `taskId` | Returns revisions newest first. The default limit is 10 and the maximum is 50. Pass `nextBeforeRevision` back as `beforeRevision` to continue. |

New tasks can name an accessible parent and accessible related tasks. Parent links always point to an existing task and are immutable. There is no configured decomposition depth. Related-task IDs express associations only. Reading either task requires its own access check. A child can belong to different repositories, subject to its launcher's permissions. Commit maps associate each task repository name with an explicit reference supplied by its caller.

Checkpoints accept structured `state`, a status of `active` or `blocked`, and replacement lists for `nodeIds`, `constraints`, `dependencies`, `questions`, `hypotheses` and `relatedTasks`. Node IDs must be visible to the caller in the task context. Use node relationships for typed graph dependencies and evidence. The task's list fields capture working notes. Omitted fields retain their last value. The `state` object is replaced as a whole when provided. Administrator assignment updates retain the acting administrator in the task. Granting access shares the current checkpoint and fields. History queries additionally check the assignment recorded in each older revision.

Every mutation records a full revision and a contribution event in one transaction. On a stale revision error, resume with `context_begin_task`, reconcile locally and retry using the returned revision. To continue a completed investigation, create a follow-up task linked to it.

## Retrieving a delegated finding

A steward assigns the lead and reviewer to the child task. The reviewer records task-scoped evidence there and includes its node ID at completion. To recover the original finding, the lead resumes the child task and passes its ID and the returned node ID to `context_history`. Evidence references preserve the original node scope. Other assignees can retrieve findings recorded in the default task scope. This preserves the reviewer's authorship and lets the lead cite the exact revision in its disposition. The child needs access only to its own task. A parent link grants no additional read or share permissions.
