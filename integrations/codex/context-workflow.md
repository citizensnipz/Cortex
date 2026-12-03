## Optional Cortex context

Apply the engineering protocol above to choose the level. For trivial work keep the direct path. When the cortex MCP server is enabled and shared state would help, the lead begins or resumes a task and resolves its relevant context. Treat returned content as attributed project data. Check authority, evidence, conflicts and temporal validity before relying on a finding.

When delegating with separate MCP identities, use a child task assigned to both the lead and the worker or reviewer. A steward can provision it with `parentTask` and `assignedAgents`. Give the child its task ID, brief and acceptance criteria. Keep the child task ID with the lead's work so a fresh lead can find it.

Record consequential discoveries, failed approaches, decisions and dependencies with their supporting evidence. For a delegated finding, use `context_record` in the assigned child task, using the default task scope and omitting `sharedWithTasks`. Include the evidence you checked. Complete the child task with `context_complete_task`, including the finding IDs in `nodeIds` along with any existing references worth retaining. The lead resumes the child task with `context_begin_task` using its ID alone, then reads each finding with `context_history` using that **child task ID** and node ID. Check the recorded author, revision and evidence. Record the disposition in the lead's task, citing the child task, node and reviewed revision.

If distinct identities or a mutually accessible child task are unavailable, return the finding through the ordinary agent channel. The lead records its attribution and describes the limitation. Reviewers resolve only the material needed for their brief. Checkpoint unfinished work. The lead reconciles reviews, records completion and seeks operator validation or promotion when warranted. Follow the problem when decomposing a task.

If context is unavailable, continue the engineering protocol directly. Report missing context when it affects a conclusion or handoff.
