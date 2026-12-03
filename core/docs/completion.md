# Completion verification

The supplemental gate records the exit status of an acceptance command through its successful receipt and fingerprints the files that command covers. Use it when a later edit could invalidate an important check. L0 and L1 work needs no enrollment, extra model turn, or subagent. With hooks registered, an unenrolled prompt and stop each run a small Python process and return immediately when there is no evidence for the thread.

## Install and review

Use Python 3.11 or newer. From a checked-out, reviewed revision run `python tools/install_hook.py` (on Unix, `python3 tools/install_hook.py`). The helper registers only the two supplemental hooks. It copies a content-addressed script into the chosen Codex home, merges its own entries in `hooks.json`, and backs up any existing JSON before changing it. Use `--codex-home PATH` for an isolated profile. Run the supplied workflow installer separately with `python distribution/install.py`.

Open `/hooks` in the CLI or **Settings → Hooks** in the desktop app. Inspect the Python executable, script path and both event names. Trust the two definitions you reviewed. A new script digest changes the command and prompts a new review. Existing sandbox and approval settings continue to apply to acceptance commands. An organization that permits only managed hooks must register these through its managed configuration.

## Run an acceptance check

From the parent task's **original working directory**, use an absolute path to the pinned `tools/completion.py` or its installed copy. Include the implementation, tests, and other small inputs whose changes would invalidate the result. For example, when working in the central repository:

```text
python tools/completion.py arm --input tools/completion.py --input tests/test_completion.py -- python -m unittest discover -s tests
python tools/completion.py check -- python -m unittest discover -s tests
```

Arming fixes the command and its arguments. Checking runs that command under the normal tool sandbox and records success only if it exits zero and the declared inputs have the same contents before and after execution. Stop checks those inputs again. The hook never runs the command. If evidence is missing or stale, it requests one continuation. An unresolved second stop displays an unverified status. A fresh user prompt clears an abandoned enrollment. Keep `.aces-local/` out of commits. It contains disposable per-thread receipts in the task working directory, which works across shells that have different temporary directories.

The receipt covers the declared files and command. Choose the inputs to include relevant dependencies. Record external effects, live browser behavior and physical-device checks separately. Another process acting as the same user can edit local evidence. Use the host's activity log to establish independent agent execution, and review what the child actually checked.

## Update or roll back

Check out the intended central commit and rerun the hook installer. To roll back, check out the earlier revision and run its installer. To remove the integration, delete only the two groups matching `engineering-system-hooks/completion-<digest>.py` from `Stop` and `UserPromptSubmit`. Inspect subsequent edits before restoring a backup of the entire JSON file. Remove the registration receipt from `engineering-system-hooks/` after uninstalling if you intend to reinstall as new.
