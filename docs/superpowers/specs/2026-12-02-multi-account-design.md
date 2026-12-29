# Multiple Claude accounts in herdr: design

## Intent
The user has more than one Claude subscription. In herdr they want to see which account is current and switch between accounts. Agents on different accounts can run at the same time.

## Goals
- An Accounts list in the agent-work panel. Each row shows the account's email and plan, and the current account is marked.
- **Use** makes an account current. New agents start on it: the panel, bots, and herdr's own "Claude" menu entry. Agents already running keep their account.
- **+ Add account** opens a terminal tab that runs `claude auth login` for a new account folder.
- **Log in** appears on an account that is logged out or expired.
- Each agent card shows the account it runs on.
- **Continue on <account>**: starts the same conversation on another account in a new tab (`--resume <session>`) and stops the old one.

## Non-goals
These can be added later:
- Removing an account. For now, delete its folder by hand.
- A per-account usage meter.
- Accounts on other machines.
- Codex or other agents' accounts.
- `claude` typed by hand in a shell. It stays on the main `~/.claude` login.

## Anti-goals
- Touching or logging out the main `~/.claude` login.
- An agent quietly running on a different account than the one it shows.
- Losing the user's skills, plugins, settings or history in any account.

## Constraints found
- Claude Code keeps one login per config folder. `CLAUDE_CONFIG_DIR` selects the folder; the login is `<dir>/.credentials.json` plus `<dir>/.claude.json`.
- `claude auth status --json` reports `email`, `orgName`, `subscriptionType`, `loggedIn` and `configDirectory`. `claude auth login` signs in through the browser.
- On this machine, links behave differently by kind:
  - Folder junctions work without admin.
  - File symlinks fail (EPERM). Files need hard links (same drive) instead.
- herdr's `tab.new` and `exec` cannot set environment variables, so a small launcher has to set `CLAUDE_CONFIG_DIR`.
- herdr's `programs.json` can override how its "Claude" menu entry starts (`"claude": {"run": [...]}`).
- The herdr-work hook already writes to `~/.claude/herdr-work/` through `homedir()`, so every account logs to the same place.

## Approaches
- **A. A folder per account, with shared parts linked (picked).** Accounts can run at the same time, and each agent keeps its own login. It needs links and a launcher.
- **B. One folder, swap the login file.** Simplest, but only one account is active at a time. A running agent that renews its token can overwrite the swapped login, so you end up on the wrong account. Rejected: it fails the "at the same time" goal.

## Design
- **Accounts:**
  - The main account is `~/.claude` (named `main`).
  - Others live in `~/.claude-accounts/<name>/` (names `acct-2`, `acct-3`, …).
  - `~/.claude-accounts/current` holds the current name. A missing or empty file means `main`.
- **Sharing (my call):**
  - Each account folder gets junctions to the main folder's `skills`, `plugins`, `agents`, `commands`, `hooks`, `output-styles`, `projects` and `plans`, for those that exist.
  - It also gets hard links to `settings.json` and `CLAUDE.md`.
  - Not shared: the login (`.credentials.json`, `.claude.json`), sessions, caches and telemetry.
  - `projects` must be shared so that `--resume` works across accounts.
- **`mods/agent-work/accounts.mjs`** is one node script with these commands:
  - `list`: JSON of every account (name, dir, email, plan, loggedIn, current). It runs `claude auth status --json` once per account.
  - `add`: makes the next account folder with its links, then runs `claude auth login` in it. `login <name>` runs the login again for an existing account.
  - `use <name>`: writes `current`.
  - `run [--account <name>] [claude args…]`:
    - re-checks the links (the main folder wins if a hard link broke)
    - sets `CLAUDE_CONFIG_DIR`, leaving it unset for `main`
    - starts `claude` with stdio inherited and Ctrl+C ignored in node, so Claude handles it
- **Launching:**
  - `install.mjs` sets `programs.json` `"claude": {"run": ["node", "<appHome>/mods/agent-work/accounts.mjs", "run"]}`.
  - The panel's new-agent path and `runBot` use the same argv.
- **Per-agent account:**
  - On SessionStart the hook logs `{e:"account", dir: CLAUDE_CONFIG_DIR || ~/.claude, session: session_id}`.
  - `fold` keeps the latest of these. The card maps `dir` to the account's email.
- **Panel:**
  - An Accounts section sits above Bots. Each row shows email · plan · [Use] or [Log in], with the current one marked. **+ Add account** is at the end.
  - The list refreshes when the panel opens and after any account action.
  - The card shows the account chip. **Continue on…** lists the other accounts. Picking one runs `tab.new {name, folder: cwd, argv: run --account X --resume S}`, then `terminal.kill` on the old terminal.
- **Check:** `test/check.mjs` gains tests for:
  - account folder setup in a temporary home (junctions and hard links made; login files not shared)
  - `current` read/write
  - the hook's account event folded onto the card

## Risks to verify first, in the live app
1. Does herdr still recognise an agent started through the `node … run` launcher as Claude, with its icon and working/blocked status? If not, try a `.cmd` launcher. If that also fails, launch through the panel only and leave `programs.json` alone.
2. Does Ctrl+C or Esc reach Claude through the launcher?
3. Does `--resume <session>` find the conversation from another account folder through the shared `projects` junction?

## Added 2026-12-09: usage, tokens, handoff, shorter cards

### What the user asked for
- Collapse "Files changed", which is too long.
- Show the tokens used in each agent's current session.
- Show 5-hour and weekly usage.
- Add a Handoff button.

### Design
- **Files changed** is collapsed by default. It shows `Files changed · N ▸` and expands on click, the same way "Installed skills" does. "Review all changes (git diff)" moves inside the expanded part.
- **Tokens:** the open card shows `Context 84k / 200k · 42%` with a thin bar, and a collapsed card shows just `42%`.
  - The numbers come from the status line's `context_window.total_input_tokens`, `context_window_size` and `used_percentage`.
  - My call: "tokens in the current session" means what is in the context now, because that tells you when to hand off. The total tokens spent over the session are left out.
- **5-hour and weekly usage:**
  - Each Accounts row shows `5h 23% · resets 14:30` and `week 41% · resets Mon`.
  - The panel header shows the current account's 5-hour figure.
  - The numbers come from the status line's `rate_limits.five_hour` and `rate_limits.seven_day` (`used_percentage`, `resets_at` in epoch seconds).
  - They only exist for subscription logins, and only after a session's first reply. A missing or expired window (`resets_at` passed) shows `—`.
- **Handoff:** the open card gets a **Handoff** button. It sends `/handoff` to that agent with `hc send <terminal> /handoff`. That runs the user's handoff skill, which writes its document to the OS temp folder.
- **Where the numbers come from:** a new `hooks/herdr-status.mjs` becomes the status line command.
  - For each run, it saves `~/.claude/herdr-work/<HC_TERMINAL_ID>.status.json` (context), but only inside herdr.
  - It also saves `~/.claude/herdr-work/usage-<account>.json` (rate limits plus the time they were seen). The account is `basename(CLAUDE_CONFIG_DIR)` or `main`.
  - It then runs the status line command that was there before, which is orca's today, with the same input, and prints that command's output. Orca's status line keeps working.
  - `install.mjs` saves the old command in `~/.claude/herdr-work/statusline-next.txt` and points `statusLine` at `node "<hooks>/herdr-status.mjs"`. If `statusLine` is already ours, it changes nothing.
- **Rejected:** reading the saved OAuth token to call the usage endpoint. It touches login secrets, it is undocumented, and it gives no context tokens.
- **Risk:** orca may put its own status line back when it starts. If that happens, usage stops updating until `node install.mjs` runs again. Check this during the build.

## Left to the builder
- Exact UI spacing.
- Chip colors.
- Error text.
- How `list` handles an account whose `auth status` fails: show it as logged out.
