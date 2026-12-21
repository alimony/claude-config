# claude-config

Version-controlled [Claude Code](https://docs.anthropic.com/en/docs/claude-code) configuration. Keeps settings, instructions, and customizations in a Git repo and symlinks them into `~/.claude/`.

## What's included

| Path | Purpose |
|---|---|
| `CLAUDE.md` | Global instructions that apply to all projects – engineering principles, coding standards, and workflow preferences |
| `settings.json` | Claude Code settings: permission rules (allow, ask, deny), the `SessionStart` hooks (the link check, the Headroom instructions and the compaction resume), the `PreCompact` hook, the auto-compact window, model, effort level, plugins, and statusline config |
| `statusline-command.sh` | Custom statusline showing model, directory, git state, context usage, token counts, and quota or spend pacing |
| `scripts/` | `headroom-context.sh`, the `SessionStart` hook that adds `headroom-context.md` to a session while Claude Code runs through a local Headroom proxy; `compaction-handoff.sh`, the compaction hooks (see [Compaction](#compaction)) |
| `plugins/` and `.claude-plugin/marketplace.json` | This repository is also a plugin marketplace, `claude-config`. It holds one mod, `compaction-handoff` |
| `skills/` | Documentation-derived skill files for Django, htmx, React, pytest, Strawberry, Celery, Vercel, Pandoc, Sentry, HackerOne, Linearis, Next.js, Wrangler, Reason, Letterboxd, TMDB, Virtuous CRM+, Headroom, and Resident Advisor (`ra`), plus `sentry-cli`, a guide to the Sentry command-line tool; `writing-standards`, the writing standards that `CLAUDE.md` routes to beyond Default; and `test-suite-audit` (`/test-suite-audit`), which audits a project's test suite and writes a prioritised, evidence-backed report |
| `install.sh` | Installer that symlinks everything into `~/.claude/` |

## Setup

```bash
git clone <this-repo> ~/Documents/claude-config
cd ~/Documents/claude-config
./install.sh
```

The installer will:
- Create `~/.claude/` if it doesn't exist
- Symlink each config file and directory into `~/.claude/`
- Back up any existing files to `*.bak` before replacing them
- Skip files or directories that don't exist in the repo

Restart Claude Code after installing to pick up changes.

## Making changes

Edit the files in this repo, not in `~/.claude/` directly. Since the installer creates symlinks, changes here are picked up immediately (no need to re-run the installer unless you add a top-level file or folder, such as `agents/`).

`./install.sh --check` prints each link a run would create or change, changes no link, and exits 1 if there is any. It does create a missing shared folder in `~/.claude` (such as `tasks` or `plans`) without a report. Claude Code's startup cleanup removes those folders when they are empty, so a missing one is not drift.

## Second account

A second Claude account runs from its own config dir, which Claude Code uses when `CLAUDE_CONFIG_DIR` is set. Login credentials stay separate: Claude Code keeps `.claude.json` inside the config dir, and on macOS it names the Keychain entry after a hash of the dir path.

1. Run the installer against the new dir:

   ```bash
   CLAUDE_CONFIG_DIR="$HOME/.claude-2" ./install.sh
   ```

2. Add an alias to your shell profile:

   ```bash
   alias claude2='CLAUDE_CONFIG_DIR="$HOME/.claude-2" claude'
   ```

3. Run `claude2` and log in with `/login`.

For a second config dir, the installer does two things beyond linking the repo files:

- It links `projects/` (transcripts and auto memory), `file-history/`, `plans/`, `tasks/`, `plugins/`, and `history.jsonl` back to `~/.claude`. Either account can then resume the other's sessions and use the same memory.
- If the dir has no `.claude.json`, it creates one from your `~/.claude.json`. It copies project trust and UI state, but never the account, the user ID, or cached server data.

The `SessionStart` hooks check and read whichever config dir the session runs from, because `install.sh` and the hook command read `CLAUDE_CONFIG_DIR`. The status line also reads it, so each account shows its own spend.

## Headroom instructions

When `ANTHROPIC_BASE_URL`, `ANTHROPIC_VERTEX_BASE_URL` or `ANTHROPIC_FOUNDRY_BASE_URL` points at `127.0.0.1` or `localhost`, the `SessionStart` hook adds `scripts/headroom-context.md` to the session. It tells Claude how to read the markers that the Headroom proxy leaves in compressed tool output. Without a local proxy, a session gets nothing. To change the instructions, edit `scripts/headroom-context.md`.

## Compaction

Sessions compact at 400K tokens (`autoCompactWindow`), not at the default of about 967K on models with a 1M window. Model quality drops from about 300–400K tokens, and the model writes the compaction summary at that low point. A window below about 256K leaves too little room once `CLAUDE.md`, skills and plugins fill the start of the context. Haiku 5.5 compacts at 100K (`modelSettings.claude-haiku-5-5.autoCompactWindow`), because it costs more per token once a prompt passes 100K. To change the window for one session, start Claude Code with `claude --autocompact <size>`.

Three parts keep work across a compaction. Each agent writes its handoff file to `~/.local/state/claude-handoffs/<session id>.md`, or `<session id>-<agent id>.md` for a subagent.

- **The `compaction-handoff` mod** (`plugins/compaction-handoff/`) adds a warning to an agent's next tool result when its context is within 5% of its compaction point. The warning tells the agent to save its work, write the handoff file and name its path. After a subagent compacts, the mod tells it to read its handoff file. The engine does not report a subagent's own compaction point, so the mod takes the lower of the subagent's window and the main session's compaction point.
- **The `PreCompact` hook** (`compaction-handoff.sh precompact`) gives the summary a checklist of what to keep, in this order: rules about how to work, word for word; the plan; the changed files and failing tests; the approaches ruled out; the skills in use; and the handoff file's path.
- **The `SessionStart` hook with the `compact` matcher** (`compaction-handoff.sh resume`) tells the main session to load its skills again and to read its handoff file.

Claude Code reads the mod from this folder, so an edit takes effect after `/reload-plugins`. Run its tests with `claude plugin test plugins/compaction-handoff`. On a new machine, install it with `claude plugin install compaction-handoff@claude-config`.

## Statusline

The custom statusline displays two lines:

```
Claude Opus 5.6  ~/my-project on main +1~2?3
██████░░░░ 58% | 45.2K in 12.1K out | 42%w △5 · 18%s
```

It runs on every session event, and also every 30 seconds (`statusLine.refreshInterval`), so the pacing marker keeps moving while you are idle. It needs macOS, `jq` and `git`.

**Line 1 – model, directory, git:**
- Model display name
- Working directory (with `$HOME` abbreviated to `~`)
- Git branch, or the short commit hash when detached, plus file status: `+N` staged (green), `~N` modified (yellow), `?N` untracked (red)
- Git state is cached for 5 seconds per directory in `$TMPDIR`, to keep the statusline fast in large repos. Git runs with `--no-optional-locks`, so it never takes the index lock that a commit needs.

**Line 2 – context, then quota or spend:**
- Context-window usage bar + percentage (green < 70%, yellow < 90%, red ≥ 90%)
- Input / output token counts formatted as `K` / `M`
- A quota or spend segment, which depends on how the account is billed:

| Billing | Segment | Source |
| --- | --- | --- |
| Subscription (Pro, Max) | `42%w △5 · 18%s`: weekly quota used, pacing, five-hour quota used. `18%s` alone when only the five-hour window is reported. | Rate limits that Claude Code sends |
| Claude gateway spend limit | `$261/$500 52% △7 · $1.23s`: spend and limit, pacing over the limit's period (daily, weekly or monthly), this session's spend. `52%$` in place of the amounts when the gateway sends none. | Rate limits that Claude Code sends; no network call |
| Token-based, no gateway (API, Enterprise, spend-limit account) | `$123/$500 25% ▽4 · $1.23s`: month-to-date spend and limit, pacing over the month in UTC, this session's spend | `GET /api/oauth/usage` with the account's OAuth token, refreshed in the background every 5 minutes |
| Token-based, usage endpoint unavailable | `~$88mo · $1.23s`, or `~$88/$200 44% ▼3 · $1.23s` with a budget: a list-price estimate, marked `~` | An installed `ccusage`, refreshed every 15 minutes. It is never downloaded during a render. For a budget, put a dollar number in `monthly-budget` in the account's config dir, such as `~/.claude/monthly-budget`. The estimate is gross: it does not subtract prepaid credit. |

Quota uses the context bar's colors. Spend is green below 80%, yellow below 100%, and red at 100% or more.

The pacing marker is the usage percentage minus the calendar percentage of the window elapsed:
- `▲N` red: over-pacing by ≥ 10 points (burning faster than time)
- `△N` yellow: over-pacing by 3–9 points
- `•N` dim: on track (within ±2 points)
- `▽N` cyan: under-pacing by 3–9 points (banking)
- `▼N` green: under-pacing by ≥ 10 points

The segment appears after the session's first API response, because Claude Code sends rate limits only from then on. Before that, every account looks token-based, so the status line waits instead of calling the usage endpoint.

## Usage cache

`usage.json` in the account's config dir (`$CLAUDE_CONFIG_DIR`, default `~/.claude/usage.json`) holds the account's latest rate-limit windows. Any tool can read it to see how much of the subscription is used, without a network call or the OAuth token.

```json
{
  "version": 1,
  "observed_at": 1797436100,
  "source": "statusline",
  "rate_limits": {
    "seven_day": {"used_percentage": 40, "resets_at": 1797829200},
    "five_hour": {"used_percentage": 12, "resets_at": 1797000000}
  }
}
```

| Field | Meaning |
| --- | --- |
| `version` | The format version. A change that breaks readers raises it. |
| `observed_at` | When the reading was taken, in Unix seconds. |
| `source` | Who wrote it: `statusline`, or another tool's name, such as `bbhunter`. |
| `rate_limits` | The windows as Claude Code sends them to the status line: `seven_day`, `five_hour` and `spend_limit`, each present only when reported. `used_percentage` runs from 0 to 100; `resets_at` is in Unix seconds. |

Rules for readers:
- Ignore a window whose `resets_at` has passed: its percentage no longer holds.
- Pace, as the statusline's marker shows it, is `used_percentage − 100 × (now − (resets_at − 604800)) / 604800` for `seven_day`.

Rules for writers:
- Write only an observation newer than the file's `observed_at`.
- Write a temporary file in the same directory, then rename it over `usage.json`, so a reader never sees half a file.
- Keep the shape above. Add a field rather than change one.

The statusline writes it whenever a session's rate limits change. An idle session keeps sending its last rate limits on every render, so it compares them with what it sent last (kept in `$TMPDIR`) and writes nothing when they are the same. The bbhunter runner writes it when a worker reports its windows.

## Slash commands

Each command is a skill folder, `skills/<name>/SKILL.md`, and any script it runs lives inside that folder.

- **`/i-know-kung-fu <docs-url>`** – crawl a documentation site and generate a Claude Code skill from it. Output lands in `skills/<project>/`.
- **`/linkedin-contacts [connections.html]`** – diff a saved LinkedIn connections page against macOS Contacts and write a CSV of the connections missing from Contacts.
- **`/test-suite-audit [path] [focus]`** – audit a project's test suite and write a prioritised, evidence-backed improvement plan.
