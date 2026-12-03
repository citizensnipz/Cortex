# Adaptive Codex Engineering System

The distribution installs the v0.2.0 adaptive protocol, four named agents, and the engineering-team skill. Fresh sessions classify software work from L0 through L3. Routine actions and isolated edits stay with the parent. Cross-boundary or uncertain work requests three independent reviews. Recurrent failures trigger architectural assessment. Runtime support and evaluation results vary by host.

## Installation on another computer

1. Clone with `gh repo clone citizensnipz/codex-engineering-system`. From the clone, check out your reviewed full commit with `git checkout --detach <sha>`.
2. Run `python -B -m unittest discover -s tests -v` with Python 3.11 or later. Use `python3` on Unix if needed.
3. Run `python distribution/install.py --dry-run`, inspect the destination paths, then run `python distribution/install.py`. A second dry run should report `Already installed.` Start a fresh Codex session. The personal skill is installed under the user's `.agents/skills` even when `CODEX_HOME` is customized.
4. Where the client supports lifecycle hooks, run `python tools/install_hook.py` and review the two definitions in the client. Follow the [completion guide](docs/completion.md) to exercise a failing and a passing check.
5. For updates, fetch the central repository, inspect the diff between the installed and proposed SHAs, check out the new SHA, and repeat steps 2–4. For a rollback across installer versions, keep the current installer and check out the earlier release separately. Run `python distribution/install.py --source <earlier-checkout>/distribution --dry-run`, then repeat without `--dry-run`. This keeps ownership metadata compatible while restoring the earlier policy and assets. The original e3d3abc installer cannot read the newer guidance receipt. Inspect the timestamped backups before restoring earlier files. An ownership conflict or active override requires preserving and reconciling the local customization.
6. For an explicitly authorized repository-scoped installation, append `--repo /path/to/checkout` to both distribution installer invocations. Review the resulting diff. This central repo already carries that installation so hosted tasks receive the guidance via Git.

The [cloud runbook](docs/cloud.md) covers pinned setup, private-repository access, cache refreshes and hosted acceptance. The [architecture index](docs/architecture/index.md) contains the memory convention in use by this repository. Application repositories can adopt it individually through an authorized change.

## Verification on 2026-11-26

| Surface | Observation |
| --- | --- |
| Windows CLI | `0.156.1`. Native `hooks/list` found both user hooks as enabled and awaiting trust. `features list` reported hooks and multi-agent support as stable. |
| Windows desktop binary | `0.171.0-alpha.13.2`. Native `hooks/list` also found both hooks awaiting trust. Its feature list marked `multi_agent` deprecated. Both clients share the profile, so the existing setting was retained. |
| Ubuntu WSL | Native CLI upgraded from 0.50.0 to 0.156.1. The runtime discovered the skill and both hooks. Hook trust and a working WSL login are required for end-to-end use. |
| Hook suite | The original eight hook tests passed on Windows and Ubuntu WSL. Coverage includes a failing command, inputs changing after a pass, concurrent sessions, fresh prompts, and preservation of existing config. |
| Independent review | Runtime metadata identifies child `01a217f3-8312-7930-8af8-b85c9b71512a` as a depth-one subagent of parent `01a217ee-4517-7220-a472-9c41c1c55ce1`. Its two own turns contain ten execution tool calls and two completion events. It reproduced the original temporary-directory and locking failures, then exercised the corrected implementation across separate shell calls. |
| Hosted Codex | Environment inventory inspected. Hosted hook dispatch, package discovery and behavioral evaluations await verification. |

The supplied archive SHA-256 is `aa75024a3c55c17689ca10d19d3acdd608b227a15c1d54c3c4818ac7b2ff6a73`. The maintained distribution includes installer preservation fixes and supplemental gate instructions. The original [evaluation scenarios](distribution/EVALS.md) remain the behavioral acceptance criteria.
