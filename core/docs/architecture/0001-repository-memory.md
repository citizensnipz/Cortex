# 0001 — Keep architectural memory with its repository

**Accepted · 2026-11-26**

Local sessions and cloud containers can open the same Git revision while having different home directories and chat histories. Architectural decisions therefore live in the application repository they govern, under `docs/architecture/`. The repository's existing instruction file points to the index and states when to consult it.

Write a record when a decision affects a boundary, a data contract, a recovery path, or a trade-off a future maintainer will need to revisit. Identify the constraint, decision, consequences, evidence and conditions for reconsideration. Link code, tests, commits or first-party specifications. Mark hypotheses and unverified environments explicitly. A routine task needs no memory update.

Keep application-specific details inside the application's access boundary. This central repository supplies the convention. An application adopts it through an authorized change to that repository. Add the pointer alongside its existing guidance and use its existing decision log if it already has one.

**Acceptance check.** From a fresh checkout of the same commit, follow the root instruction link to the index and open the record. Confirm its evidence is valid for that revision. A cloud task can repeat this check using only the checked-out repository. Verify local and hosted checkouts separately.

**Evidence.** The [root instructions](../../AGENTS.md) and [index](index.md) implement the convention here. A cloud acceptance run is still pending.
