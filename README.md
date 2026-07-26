# pi-simplify

Auto simplification review for [pi](https://pi.dev) after source edits.

- **Automatic** — fires when an agent run ends and `write`/`edit` touched source files
- **Diff-scoped** — the follow-up lists only the lines changed against `HEAD`
- **`/simplify` on demand** — same review, for when the automatic one did not fire
- **Not** defect review (`fresh-eyes`) and **not** a plan system

## How it works

1. `tool_result` — collect the paths of successful `write`/`edit` calls on `.go .ts .tsx .js .jsx .py .rs`, skipping tests and `node_modules/ vendor/ dist/ build/`.
2. `agent_end` — if anything was collected, run `git diff -U0 HEAD` on those paths and inject one follow-up user message asking for a simplification pass scoped to those lines. A file with no diff (new/untracked) is listed as `whole file`.
3. The review run itself never triggers another review (one-shot loop guard), and a run that ended in `error`/`aborted` keeps its paths pending for the next clean end.

The hook is `agent_end`, not `agent_settled`: only `agent_end` keeps the follow-up inside the same
`session.prompt()` call, which is what makes it work under `pi -p` as well as in the TUI.

Disable for a run with `PI_SIMPLIFY=0`.

## `/simplify [paths...]`

Manual trigger, same prompt and same scoping. With no arguments it reviews every uncommitted
source file (`git diff --name-only HEAD` plus untracked), so it also works on changes an earlier
session made. It suppresses the automatic review that would otherwise follow its own run.

Interactive only: `pi -p "/simplify"` exits before the turn the command triggers can run. The
automatic path has no such limit.

## Install

```bash
pi install /Users/witoo.h/dev/witooh/pi-simplify
# or
pi install git:github.com/witooh/pi-simplify
```

## Test

Drives the real extension through the pi Agent SDK against a real model in throwaway git repos —
costs model calls.

```bash
npm test
```

## Non-goals

- `/simplify` command
- Soft rules in `AGENTS.md`
- Neo card planning (stays in `using-neo`)
