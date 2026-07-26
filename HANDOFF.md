# Handoff — pi-simplify (auto, no slash)

**Status:** plan only — not implemented  
**Repo:** `/Users/witoo.h/dev/witooh/pi-simplify` (`git@github.com:witooh/pi-simplify.git`)  
**Pi version in use:** 0.82.x  
**Owner context:** Thai, terminal-friendly output, Colima for Docker, neo-plugin for card work

---

## Goal

After the agent edits **project source** in a non-trivial way, the harness must run a **simplification review on the changed lines automatically**.

- **No** `/simplify` slash command (user does not type slash commands; measured: `/simplify` = 0, `/plan` = 0)
- **No** soft rule in `AGENTS.md` / kiro steering (already removed — do not re-add)
- **Not** a defect review (`fresh-eyes`) and **not** write-time YAGNI (ponytail / “write minimum code”)

---

## Why this exists

| Attempt | Outcome |
|---|---|
| `npm:pi-simplify` (MattDevy) | Slash-only `registerCommand("simplify")` → never used |
| AGENTS.md “MUST perform a simplification review…” | Soft; unproven; **removed** from `~/.pi/agent/AGENTS.md` and `~/.kiro/steering/common.md` |
| Plan / wave rules in harness | Separate topic; also removed from AGENTS.md. Neo card plans stay in `using-neo` |

User requirement (explicit): *อยากให้มัน auto ผมไม่มานั่งสั่ง /simplify*

---

## Product shape

```
extension: pi-simplify (this repo)
  no slash command
  track write/edit of source paths during a run
  on agent_settled (preferred) / agent_end (fallback if -p never settles):
    if pending paths nonempty and not a re-entry after our own followUp:
      git-diff scope those paths
      pi.sendUserMessage(simplifyPrompt, { deliverAs: "followUp" })
      set justFired, clear pending
  loop guard: next settled with no new pending → do nothing
```

### Hooks (pi 0.82 — re-read docs before coding)

Source of truth:

`/opt/homebrew/Cellar/pi-coding-agent/0.82.0/libexec/lib/node_modules/@earendil-works/pi-coding-agent/docs/extensions.md`

Relevant events:

| Event | Use |
|---|---|
| `tool_execution_end` | If tool is `write`/`edit` and path is “source”, add to `pending` |
| `agent_settled` | Preferred fire point — Pi will not auto-continue |
| `agent_end` | May still retry/compact/followUp; only use if settled never fires in `pi -p` |
| `sendUserMessage(prompt, { deliverAs: "followUp" })` | Same pattern as upstream `pi-simplify` command handler |

Do **not** hard-block `write`/`edit`. Auto review only.

---

## Eligibility (encode in code)

### Fire when

- Tool was `write` or `edit` (and any equivalent that mutates file contents)
- Path looks like source: e.g. `.go`, `.ts`, `.tsx`, `.js`, `.jsx`, `.py`, `.rs` (keep list short and configurable)
- At least one such path in the just-finished agent run
- Diff for those paths is non-empty

### Skip when

| Skip | Reason |
|---|---|
| `.md`, lockfiles, `vendor/`, `node_modules/`, `.git/` | Not product source |
| `*_test.go`, `*.test.ts`, `*.spec.ts` (v1) | Test-only churn; optional flag later |
| Empty git diff for pending paths | Nothing to simplify |
| `justFired` and no new pending since last followUp | Loop guard |
| Optional v2: active neo card mid-BUILD | Avoid fighting long e2e waves — **not required for v1** |

---

## Prompt contract (port from upstream)

Upstream (MIT, credit MattDevy / pi-extensions):

- https://github.com/MattDevy/pi-extensions/tree/main/packages/pi-simplify  
- `simplify-command.ts` → `sendUserMessage` + `getChangedFiles`  
- `prompt-builder.ts` → principles + changed-line scope  

Keep these principles:

1. **Preserve functionality** — tests must still pass  
2. **Only changed lines** (added files = whole file)  
3. Clarity over cleverness; no new features / public API changes  
4. If a good fix needs editing outside the range → leave it and mention in summary  
5. After edits, run existing tests if present  

Build the file list from **this run’s pending paths**, not necessarily full `git status` of the whole repo (narrower than upstream `/simplify` default — intentional).

---

## Suggested layout

```
/Users/witoo.h/dev/witooh/pi-simplify/
  package.json          # name: pi-simplify (or @witooh/pi-simplify); pi.extensions: ["./src/index.ts"]
  src/
    index.ts            # hooks + pending + justFired
    git-diff.ts         # path-scoped diff / line ranges
    prompt.ts           # buildSimplifyPrompt
    types.ts
  README.md             # install + behaviour (auto, no slash)
  HANDOFF.md            # this file
```

Install (after implement):

```bash
pi install /Users/witoo.h/dev/witooh/pi-simplify
# or: pi install git:github.com/witooh/pi-simplify
```

Do **not** put this inside `neo-plugin`. Harness hygiene ≠ card flow.

---

## Success criteria (must pass before “done”)

| # | Case | Expected |
|---|---|---|
| 1 | `pi -p` edits one `.go` / `.ts` logic file then settles | Exactly one simplify followUp; prompt lists that path + line ranges |
| 2 | Edit only `README.md` | **No** followUp |
| 3 | FollowUp itself edits files | **No** second followUp until a later user-driven run adds new pending |
| 4 | One run edits two source files | Prompt includes both paths |

Record evidence: session-dir jsonl / UI showing followUp text, and count of followUps.

Also verify:

- [ ] Works in interactive TUI  
- [ ] Works in `pi -p` headless  
- [ ] No slash command registered  

---

## Risks

| Risk | Mitigation |
|---|---|
| Infinite followUp loop | `justFired` + only re-arm on new `write`/`edit` after that |
| Cost / latency every turn | Narrow extensions; skip tests/docs; one shot per settle |
| `agent_settled` never in `-p` | Fallback to `agent_end` with debounce / “no more tools this run” check — measure first |
| Wrong `sendUserMessage` API on 0.82 | Read extensions.md + type defs in installed package this session |
| Collides with neo long BUILD | v2 skip; v1 accept rare double work |

---

## Non-goals (v1)

- Slash `/simplify`  
- Subagent / worktree for the review  
- Replacing `fresh-eyes` or ponytail  
- Restoring AGENTS.md simplification MUST  
- Harness-level plan system (explicitly rejected; neo owns card plans)

---

## Related harness state (as of handoff)

```
~/.pi/agent/agents/
  Explore.md          grok-4.5  thinking:medium  append  + gopls-first
  general-purpose.md  grok-4.5  append
  verifier.md         grok-4.5  max_turns:40  append
  fresh-eyes.md       grok-4.5  max_turns:25  append

~/.pi/agent/AGENTS.md
  plan rules removed
  simplification post-change rule removed
  standing auth remains: verifier, fresh-eyes, Explore

using-neo (committed)
  Depends: + BUILD waves concurrent — card workflow only
```

Upstream reference implementation (slash, for porting diff/prompt only):

- was installed as `npm:pi-simplify` then `pi remove npm:pi-simplify`  
- logic: `handleSimplifyCommand` → `getChangedFiles` → `buildSimplifyPrompt` → `pi.sendUserMessage(prompt, { deliverAs: "followUp" })`

---

## Implementation order

1. Read pi `extensions.md` for `agent_settled`, `tool_execution_end`, `sendUserMessage` on **installed** 0.82  
2. Scaffold package.json + empty extension that logs events (dev only)  
3. Port/slim `git-diff` + `prompt` with attribution  
4. Wire pending + settled + loop guard  
5. Run success table with `pi -p --session-dir …`  
6. Update README; leave HANDOFF status → implemented when green  
7. `pi install` path or git URL into user settings  

---

## Open questions (resolve while building, not invent)

1. Exact event payload fields for `tool_execution_end` (tool name, args path key: `path` vs `file`)  
2. Whether `edit` tool args always include path in this harness  
3. Whether followUp from extension counts as a new agent run that re-triggers `tool_execution_end` (must for loop guard design)  

Do not guess — open the ExtensionAPI types / a minimal logging extension first.
