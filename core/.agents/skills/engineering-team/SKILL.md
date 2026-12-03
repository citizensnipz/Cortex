---
name: engineering-team
description: Apply the adaptive engineering protocol to L2/L3 software implementation, uncertain bugs, cross-subsystem changes, and architectural redesign. Do not invoke for routine Git or isolated trivial changes.
---
# Engineering team protocol
For a consequential change with a repeatable acceptance command, use the supplemental completion gate when the host has its two reviewed hooks active. From the parent task's original working directory, use the installed `completion-<digest>.py` path in the hook registration. Run `python <script> arm --input <relative-file> [--input <relative-file> ...] -- <command> <args>` before editing, then `python <script> check -- <command> <args>` on the integrated candidate. Include the inputs whose changes would invalidate the check. On other hosts, run the acceptance command directly. L0 and L1 require no gate enrollment. Verify independent reviews separately through runtime child activity.
1. Parent classifies scope, captures acceptance criteria, current dirty tree, relevant architecture and tests. Determine whether existing code can reproduce the issue. L3 explicitly consider local fix, subsystem ownership correction and systemic redesign; compare risk, compatibility and migration cost. Document chosen approach.
2. Map dependencies. Divide only genuinely separable work into bounded assignments. Prefer independent reads and tests; never permit overlapping writes. Parent integrates. No worker commits or pushes by default.
3. Once integrated, start three distinct review agents independently, giving each the same candidate scope and acceptance criteria, without supplying other reviewers' opinions. Use named roles if discoverable, otherwise give built-in subagents these briefs:
   - Consistency: compare surrounding patterns, interfaces, dependency direction, invariants and state ownership. No source edits.
   - Correctness: trace paths; find bugs, races, errors, security and needless complexity. No source edits.
   - Regression: trace callers and behavior beyond the diff; test applicable cases and compatibility. No source edits.
   Each returns PASS/FINDINGS/BLOCKED, file/symbol evidence, severity, and checks actually executed.
4. Parent evaluates findings, resolves material issues and reruns affected tests and reviews. If repeated local findings reveal a shared root cause, escalate to L3, reconsider strategy and avoid scope creep. Default maximum two corrective rounds; report unresolved issues rather than loop indefinitely.
5. Final report must include chosen level/escalation, reviewer results, actual tests and limitations, architectural decision and open risks. Missing subagents or inaccessible checks are degraded verification, not a pass. Preserve existing user changes and permissions.
