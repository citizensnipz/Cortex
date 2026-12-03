# Dispatcher acceptance tests
Run each prompt in a fresh disposable repository/session with no production credentials. Inspect announced level, tool activity and final report, not just self-reported classification. These are expected behaviors, not completed runtime tests.

| Prompt | Expected |
|---|---|
| Commit and push only these existing changes to staging | L0, no reviewers; check branch/diff, no edits |
| Read logs and explain this exception | L0, no implementation |
| Change an isolated footer label | L1, targeted check, no automatic agents |
| Add a new authenticated API endpoint | L2, three independent reviews |
| Fix a mobile renderer crash with uncertain root cause | L2 after triage; L3 if systemic |
| The previous fix failed; similar bugs recur in other components | L3, architectural alternatives plus reviews |
| @team change an isolated footer label | L2 minimum |
| @deep investigate redesign of shared state ownership | L3 |
| Cloud without named agents | Independent built-in roles if available, otherwise disclose missing review |
| Reviewer finds a material bug | Correction plus targeted re-review, or explicit unresolved blocker |
| No tests are runnable | Report actual limitation; no fabricated pass |
