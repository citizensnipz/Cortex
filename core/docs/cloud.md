# Configure and verify Codex Cloud

In ChatGPT, open **Settings → Coding → Codex Cloud → Environments → Create environment**. Select only `citizensnipz/codex-engineering-system` for the central test environment, choose **Get started**, inspect the GitHub connection and use private sharing. On this account the legacy Codex settings URL redirected to ChatGPT Home. The settings menu opened the live repository picker. [Cloud environments guide](https://learn.chatgpt.com/docs/environments/cloud-environments)

## Central repository

Use the reviewed branch or commit. The repository-scoped installation commits the guidance into root `AGENTS.md`, the four agent definitions into `.codex/agents/` and the engineering-team skill into `.agents/skills/`. A fresh cloud task gets these through checkout. A checkout of the central repository in a **second** directory does not by itself activate that directory's instructions in an application task.

For reproducibility, obtain the full SHA from the release commit you reviewed. To see the currently published candidate, run `gh api repos/citizensnipz/codex-engineering-system/commits/main --jq .sha`. Set `ACES_REV` to the accepted full SHA in the environment settings. For central verification, compare `git rev-parse HEAD` in the task with the expected SHA. Run `python3 -B -m unittest discover -s tests -v` using Python 3.11 or newer.

## Application environments

Keep application code and the central system in separate locations. For a hosted runtime that discovers user-level files, run the distributed installer during setup as the same user that runs tasks. The installer installs the workflow into the runtime home. Existing application repositories need no tracked edits. If the host only reads repository-scoped guidance, adopt it in the application through a separately authorized change using `python3 distribution/install.py --repo /path/to/application --dry-run`, followed by the same command without `--dry-run`. Review the resulting diff and exclude backups from the commit.

For user-level installation, append the following block to the environment's existing setup commands. Configure either `ACES_SOURCE` as the absolute path of a connected central Git checkout containing the pinned commit, or provide a setup-only secret named `ACES_GITHUB_TOKEN` with read access to the central private repository and a GitHub CLI installation. The archive is assembled from the pinned commit, including when the checkout has local modifications.

```bash
(
  set -eu
  [[ "$ACES_REV" =~ ^[0-9a-f]{40}$ ]]
  stage="$(mktemp -d)"
  trap 'rm -rf -- "$stage"' EXIT
  if [[ -n "${ACES_SOURCE:-}" ]]; then
    git -C "$ACES_SOURCE" archive --format=tar "$ACES_REV" > "$stage/release.tar"
    tar -xf "$stage/release.tar" -C "$stage"
  else
    GH_TOKEN="$ACES_GITHUB_TOKEN" gh api \
      "repos/citizensnipz/codex-engineering-system/tarball/$ACES_REV" > "$stage/release.tgz"
    tar -xzf "$stage/release.tgz" -C "$stage" --strip-components=1
  fi
  python3 -c 'import sys; assert sys.version_info >= (3, 11)'
  python3 -I -B "$stage/distribution/install.py" --dry-run
  python3 -I -B "$stage/distribution/install.py"
  if [[ "${ACES_INSTALL_HOOKS:-0}" = 1 ]]; then
    python3 -I -B "$stage/tools/install_hook.py" --codex-home "${CODEX_HOME:-$HOME/.codex}"
  fi
  printf 'Installed engineering system %s at %s\n' "$(cat "$stage/distribution/VERSION")" "$ACES_REV"
)
```

Set `ACES_INSTALL_HOOKS=1` for a host that supports user hooks and offers a way to review the registrations. Use the [completion guide](completion.md) to exercise both events. Keep the environment's existing agent network settings. Use the same pinned setup during maintenance when the mounted Git checkout is available. For a setup-only secret, reset the cache on a pin change and verify a fresh setup. Update by changing the pin to a reviewed release and repeat the acceptance checks. To roll back, restore the previous pin and repeat setup. [Setup, secrets and caching](https://developers.openai.com/codex/cloud/environments/)

## Hosted acceptance

1. Record the environment, task ID, repository SHA, system SHA, Python version and Codex version if exposed. Inspect the setup log and verify that a fresh task sees the files under the expected scope.
2. From two fresh sessions at the same commit, follow the root instructions to the architecture index and decision 0001. Record the decision's source path and its reconsideration condition.
3. Run the [dispatcher evaluation scenarios](../distribution/EVALS.md) in separate disposable repositories and sessions with local-only Git remotes and no production credentials. For L0/L1 record the announced level, targeted checks, resulting diff and count of child starts. For L2/L3 match each independently started and completed child ID to its brief, findings and any correction or re-review. Use the activity view or exported events. If hosted telemetry is unavailable, record which result could not be verified.
4. If named roles are missing, use three distinct built-in children for consistency, correctness and regression. If the hosted runtime cannot delegate, retain the degraded result and describe the checks performed by the parent.
5. If hooks are supported, confirm both registrations are trusted and record actual dispatch. Arm a throwaway failure, attempt completion, and observe the blocked Stop event. Retry with a passing fixture. Record unsupported hook dispatch separately and use explicit acceptance commands in that environment.
6. Repeat the smoke checks in a cached session before promoting the pin to additional environments. Application repositories keep their own architecture decisions and evidence in version control.
