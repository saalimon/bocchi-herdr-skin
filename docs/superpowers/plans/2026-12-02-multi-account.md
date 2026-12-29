# Multiple Claude Accounts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep several Claude subscriptions logged in at once. The agent-work panel shows the current account and switches it; each agent's card shows its account and can move its conversation to another account.

**Architecture:**
- Each extra account is its own Claude config folder (`CLAUDE_CONFIG_DIR`). Shared parts are linked back to `~/.claude`: folders by junction, files by hard link.
- One node script, `accounts.mjs`, holds the account logic and launches `claude` with the right folder.
- The hook logs each session's folder and session id. The panel reads the list from `accounts.mjs list`.

**Tech Stack:**
- Node (fs, child_process): no new dependencies.
- herdr mod JS (gpui-kit, gpui-base, `herdr` API).
- Claude Code hooks.

**Spec:** `docs/superpowers/specs/2026-12-02-multi-account-design.md`

**Not a git repo:** there are no commit steps. After each task, run `node test/check.mjs` (prints `ok`), then `node install.mjs`.

## Global Constraints
- The main account is `~/.claude`, named `main`. It is never given `CLAUDE_CONFIG_DIR`, and nothing inside it is created, linked or deleted.
- Extra accounts live in `~/.claude-accounts/<name>/`, named `acct-2`, `acct-3`, … (next number = highest existing + 1, starting at 2).
- `~/.claude-accounts/current` holds the current account's name. Missing, empty or unknown means `main`.
- Shared folders (junctions, only if they exist in main): `skills`, `plugins`, `agents`, `commands`, `hooks`, `output-styles`, `projects`, `plans`.
- Shared files (hard links, only if they exist in main): `settings.json`, `CLAUDE.md`.
- Never shared: `.credentials.json`, `.claude.json`, and everything else.
- File symlinks fail on this machine (EPERM). Use `symlinkSync(src, dst, "junction")` for folders and `linkSync` for files.
- The launcher argv is `["node", "<appHome>/mods/agent-work/accounts.mjs", "run", ...args]`, with forward slashes in the path.
- `claude` is a real exe at `~/.local/bin/claude`, so spawn it without `shell`.
- Ponytail mode: smallest working code, `ponytail:` comments on known shortcuts.

## Review Focus
1. **`current` names an account folder that was deleted.** Everything uses `main`, without a crash and without recreating the folder. Test in Task 1.
2. **A broken `settings.json` hard link** (Claude rewrote the file by rename). The next `link`/`run` replaces the account's copy with a hard link to main's file. Test in Task 1.
3. **No `~/.claude-accounts` folder at all** (fresh install). `names` gives `["main"]`, and `list` shows only main. Test in Task 1.
4. **Path spelling.** The folder logged by the hook (`C:\Users\…\acct-2`) must match the folder from `list` (`C:/Users/…/acct-2`) regardless of slash direction or letter case, or the card chip never shows. Test in Task 3 (`sameDir`).
5. **An agent started before this update** has no account event. Its card shows no chip and no "Continue on…", and nothing breaks. Test in Task 3.

---

### Task 1: Account folders (`accounts.mjs` core)

**Files:**
- Create: `mods/agent-work/accounts.mjs`
- Test: `test/check.mjs` (append before `console.log("ok")`)

**Interfaces:**
- Produces, all exported from `mods/agent-work/accounts.mjs`; `home` defaults to `homedir()`:
  - `dirOf(name: string, home?): string`: `main` → `<home>/.claude`, else `<home>/.claude-accounts/<name>`.
  - `names(home?): string[]`: `["main", ...]` plus every folder in `.claude-accounts` (not the `current` file), in number order.
  - `current(home?): string`: the name in the `current` file if it is in `names()`, else `"main"`.
  - `use(name: string, home?): void`: writes `current`. Throws `unknown account: <name>` if the name is not in `names()`.
  - `link(dir: string, home?): void`: idempotent. Junctions shared folders that are missing in `dir`. Makes each shared file a hard link of main's when it is missing or its `ino` (bigint stat) differs. Never called for main.
  - `create(home?): string`: makes the next `acct-N` folder, calls `link`, returns the name.
  - `envFor(name: string, home?, base = process.env): object`: a copy of `base`. For main, `CLAUDE_CONFIG_DIR` is deleted; otherwise it is set to `dirOf(name)`.

- [ ] **Step 1: Write the failing test.** Append it to `test/check.mjs` with its import:

```js
import { dirOf, names, current, use, link, create, envFor } from "../mods/agent-work/accounts.mjs";
import { existsSync, rmSync, statSync, lstatSync, readlinkSync } from "node:fs"; // merge with the existing fs import

const h = mkdtempSync(join(tmpdir(), "acc-"));
mkdirSync(join(h, ".claude/skills/mine"), { recursive: true });
mkdirSync(join(h, ".claude/projects"), { recursive: true });
writeFileSync(join(h, ".claude/settings.json"), "{}");
writeFileSync(join(h, ".claude/.credentials.json"), "secret");
assert.deepEqual(names(h), ["main"], "no accounts folder yet");
assert.equal(current(h), "main");
const n = create(h);
assert.equal(n, "acct-2");
assert.equal(create(h), "acct-3");
assert.deepEqual(names(h), ["main", "acct-2", "acct-3"]);
const d = dirOf(n, h);
assert.ok(existsSync(join(d, "skills/mine")), "skills shared");
assert.ok(lstatSync(join(d, "projects")).isSymbolicLink(), "projects is a junction");
assert.ok(!existsSync(join(d, "agents")), "missing in main → not linked");
assert.ok(!existsSync(join(d, ".credentials.json")), "login not shared");
const ino = (p) => statSync(p, { bigint: true }).ino;
assert.equal(ino(join(d, "settings.json")), ino(join(h, ".claude/settings.json")), "settings hard-linked");
rmSync(join(d, "settings.json")); writeFileSync(join(d, "settings.json"), "{\"broken\":1}"); // Claude rewrote it by rename
link(d, h);
assert.equal(ino(join(d, "settings.json")), ino(join(h, ".claude/settings.json")), "relinked, main wins");
use("acct-2", h);
assert.equal(current(h), "acct-2");
assert.throws(() => use("nope", h), /unknown account: nope/);
rmSync(dirOf("acct-2", h), { recursive: true });
assert.equal(current(h), "main", "current points at a deleted account");
assert.ok(!existsSync(dirOf("acct-2", h)), "not recreated");
assert.equal(envFor("acct-3", h, { A: "1" }).CLAUDE_CONFIG_DIR, dirOf("acct-3", h));
assert.equal("CLAUDE_CONFIG_DIR" in envFor("main", h, { CLAUDE_CONFIG_DIR: "x" }), false);
```

When removing an account folder that contains junctions, `rmSync` with `recursive` must remove the junction, not what it points at. Confirm main's `skills/mine` still exists after the `rmSync` with `assert.ok(existsSync(join(h, ".claude/skills/mine")))`.

- [ ] **Step 2: Run the test and confirm it fails.** `node test/check.mjs` should fail with `Cannot find module …accounts.mjs`.
- [ ] **Step 3: Implement the seven exports** in `mods/agent-work/accounts.mjs`, as the Interfaces block describes. The shared lists are module constants `DIRS` and `FILES`, copied from Global Constraints.
- [ ] **Step 4: Run the test and confirm it passes.** `node test/check.mjs` prints `ok`.

### Task 2: Launcher and CLI (`accounts.mjs` commands, `programs.json`)

**Files:**
- Modify: `mods/agent-work/accounts.mjs` (add a CLI block guarded by `import.meta.url === pathToFileURL(process.argv[1]).href`, the same as `img2sprite.mjs`)
- Modify: `install.mjs`

**Interfaces:**
- Consumes: everything from Task 1.
- Produces these CLI commands:
  - `node accounts.mjs list`: prints a JSON array of `{ name, dir, email, plan, loggedIn, current }`.
    - `dir` uses forward slashes; `plan` is `subscriptionType`.
    - It runs `claude auth status --json` with `envFor(name)` for all accounts in parallel (`execFile`, 15 s timeout).
    - A failure or non-JSON output becomes `loggedIn: false, email: null, plan: null`.
  - `node accounts.mjs add`: `create()`, then `claude auth login` in that account (stdio inherited).
  - `node accounts.mjs login <name>`: `link` (not for main), then `claude auth login`.
  - `node accounts.mjs use <name>`.
  - `node accounts.mjs run [--account <name>] [claude args…]`:
    - Uses the named account, or `current()` if none is given.
    - Calls `link` (not for main), then spawns `claude` with the args and `envFor`, stdio inherited.
    - `process.on("SIGINT", () => {})`, so Claude gets Ctrl+C and node doesn't die on it.
    - Exits with the child's exit code.
  - On any error: print the message to stderr and exit 1.

- [ ] **Step 1: Implement the CLI block.**
- [ ] **Step 2: Check `list` from the shell.**
  - Run `node mods/agent-work/accounts.mjs list`.
  - Expected: `[{"name":"main","dir":"C:/Users/…/.claude","email":"…","plan":"…","loggedIn":true,"current":true}]`.
  - Don't paste the email into the chat. Check only that it isn't null.
- [ ] **Step 3: Check the launcher in herdr. This is spec risk 1.**
  - Run `herdr-app do tab.new --name acct-test --argv '["node","C:/Users/<user>/.config/herdr-app/mods/agent-work/accounts.mjs","run"]'`. Install first, or point at the repo copy.
  - Then `herdr-app status` / `agents()` (via `hc ls --json`).
  - Expected: the new terminal is listed as an agent, with program Claude and a status.
  - Also run `hc keys <t> ctrl+c` twice (spec risk 2). Expected: Claude exits, the shell prompt comes back, and no orphaned `claude` process is left (check with `tasklist | findstr claude`).
  - If herdr doesn't see it as an agent: try a `.cmd` launcher next to it. If that also fails, skip Step 4 and note in the spec that only the panel and bots launch on the current account.
  - Close the test tab.
- [ ] **Step 4: Point herdr's Claude menu entry at the launcher.**
  - In `install.mjs`, merge `programs.claude.run = ["node", "<herdr>/mods/agent-work/accounts.mjs", "run"]` into `~/.config/herdr-app/programs.json`:
    - Create the file if it is missing.
    - Keep every other key.
    - Write only when the value changes.
  - Log `programs.json: claude runs on the current account`.
- [ ] **Step 5: Install and check.**
  - Run `node install.mjs`, then `herdr-app status` (`programs.error` must be absent).
  - `knownAgents` should still show Claude as installed: open the herdr new-agent menu, or check the `knownAgents` output through a quick mod check if one is available.

### Task 3: Each agent's account (hook + fold)

**Files:**
- Modify: `hooks/herdr-work.mjs` (`toEvents` SessionStart case, signature)
- Modify: `mods/agent-work/fold.js`
- Test: `test/check.mjs`

**Interfaces:**
- Produces:
  - `toEvents(i, t = Date.now(), env = process.env)`. SessionStart now returns `[installed, { t, e: "account", dir, session: i.session_id }]`, where `dir = env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude")`.
  - `fold(log).account`: the latest `{ dir, session }` from account events, or `null`.
  - `sameDir(a: string, b: string): boolean`, exported from `fold.js`: equal after turning `\` into `/`, dropping trailing slashes, and lower-casing.

- [ ] **Step 1: Write the failing test.**

```js
import { sameDir } from "../mods/agent-work/fold.js"; // merge with the existing fold import
const ss = (env, id) => toEvents({ hook_event_name: "SessionStart", source: "startup", session_id: id, cwd: home }, 1, env);
assert.deepEqual(ss({ CLAUDE_CONFIG_DIR: "C:\\U\\.claude-accounts\\acct-2" }, "s1").at(-1), { t: 1, e: "account", dir: "C:\\U\\.claude-accounts\\acct-2", session: "s1" });
assert.equal(ss({}, "s2").at(-1).dir, join(homedir(), ".claude"));
const lines = (...evs) => evs.map((e) => JSON.stringify(e)).join("\n");
assert.deepEqual(fold(lines(...ss({}, "s1"), ...ss({ CLAUDE_CONFIG_DIR: "D:/x" }, "s3"))).account, { dir: "D:/x", session: "s3" });
assert.equal(fold(log).account, null, "agent from before the update");
assert.ok(sameDir("C:\\Users\\Me\\.claude-accounts\\acct-2\\", "c:/users/me/.claude-accounts/acct-2"));
assert.ok(!sameDir("C:/a/acct-2", "C:/a/acct-3"));
```

`homedir` must be imported from `node:os` in check.mjs.

- [ ] **Step 2: Run the test and confirm it fails.** `node test/check.mjs` should fail on the first new assert.
- [ ] **Step 3: Implement the `toEvents` env parameter and account event, `fold`'s `account` field (in `s`, returned as is), and `sameDir`.**
- [ ] **Step 4: Run the test and confirm it passes.** `node test/check.mjs` prints `ok`.

### Task 4: Accounts in the panel

**Files:**
- Modify: `mods/agent-work/bots.js` (`launch`; `runBot` uses it)
- Modify: `mods/agent-work/main.js` (accounts state, Accounts section, card chip, Continue on…)

**Interfaces:**
- Consumes: the CLI from Task 2, `fold().account` and `sameDir` from Task 3.
- Produces:
  - `launch(...args: string[]): string[]`, exported from `bots.js`. It returns `["node", \`${appHome()}/mods/agent-work/accounts.mjs\`, "run", ...args]`.
  - `runBot` uses `launch()` instead of `["claude"]`.

- [ ] **Step 1: Load the account list in `AgentWork`.**
  - Add `loadAccounts(cx)`:
    - runs `exec("node", [ACCOUNTS, "list"])`
    - sets `this.accounts` (an array; `[]` on failure, with `this.accountsError` set to the last stderr line)
    - calls `cx.notify()`
  - Call it in `init`, after every account action, and every 60 s with `cx.timer.every(60000, …)`.
  - `ACCOUNTS = \`${appHome()}/mods/agent-work/accounts.mjs\``.
- [ ] **Step 2: Add the Accounts section above `botList`, styled like `botList`.**
  - Header row: "Accounts" and a small "+ Add account" button, which runs `run("tab.new", { name: "Add Claude account", argv: ["node", ACCOUNTS, "add"] })`.
  - One row per account:
    - `●` for current or `○` otherwise, then the email (or `"<name> · not logged in"`), then the plan in dim text.
    - The right side is one of three things:
      - "current" in accent, for the current account
      - **Use**, which runs `exec("node", [ACCOUNTS, "use", name])` and then `loadAccounts`
      - **Log in**, when `!loggedIn`, which runs `run("tab.new", { name: "Log in", argv: ["node", ACCOUNTS, "login", name] })`
  - Clicking the "Accounts" label calls `loadAccounts`, as a manual refresh.
- [ ] **Step 3: Add the account chip to the card.** When `w?.account` exists and an account has `sameDir(acc.dir, w.account.dir)`, show a chip with its email in the card head, before the status dot. Use `truncate`, max width 140.
- [ ] **Step 4: Add "Continue on…" to the open card.**
  - It appears when `open && w?.account?.session` and there are other logged-in accounts.
  - Show one button per other logged-in account, labeled "Continue on <email>".
  - On click:
    - `run("tab.new", { name: a.tab_name, folder: <pane cwd as in saveAsBot>, argv: launch("--account", acc.name, "--resume", w.account.session) })`
    - then `run("terminal.kill", { terminal: a.address })`
- [ ] **Step 5: Static check.** Run `node install.mjs`, then `herdr-app check agent-work`. Expected: no errors.
- [ ] **Step 6: Live check.**
  - Open the agent-ops layout and `herdr-app shot`. Expected: the Accounts section shows main with "current".
  - Start an agent from the bot list (or `herdr-app do tab.new` with `launch()` argv), send it one prompt with `hc send <t> "say hi"`, then shot again. Expected: its card shows the account chip.
  - `herdr-app status` errors must be `[]`.
- [ ] **Step 7: Check resume across accounts (spec risk 3).**
  - Make a test account folder with `node accounts.mjs add`. Skip the browser login: close the tab.
  - Run `node accounts.mjs run --account acct-2 --resume <session from a log> -p "x"` from a shell.
  - Expected: Claude complains only about the login (not "session not found"). That proves `projects` is shared.
  - Delete `~/.claude-accounts/acct-2` afterwards with `rmSync` recursive. Verify main's `projects` still exists.
- [ ] **Step 8: Run the tests.** `node test/check.mjs` prints `ok`.

### Task 5: Usage and token capture (status line)

**Files:**
- Create: `hooks/herdr-status.mjs`
- Modify: `install.mjs`
- Test: `test/check.mjs`

**Interfaces:**
- Produces:
  - `snapshot(input: object, env: object, t: number): { status: { file, data } | null, usage: { file, data } | null }`, exported from `hooks/herdr-status.mjs`.
    - `status = { t, session: input.session_id, used: context_window.total_input_tokens, size: context_window_size, pct: used_percentage }`.
      - It is null when `env.HC_TERMINAL_ID` is unset or `context_window` is missing.
      - The file is `<HC_TERMINAL_ID>.status.json`.
    - `usage = { name: env.CLAUDE_CONFIG_DIR ? basename(env.CLAUDE_CONFIG_DIR) : "main", data: { t, five_hour, seven_day } }`.
      - It is null when `input.rate_limits` is missing.
      - The file is `usage-<name>.json`.
  - The main block:
    1. reads stdin
    2. writes both files into `~/.claude/herdr-work/` and swallows any errors
    3. runs the command in `~/.claude/herdr-work/statusline-next.txt` (if there is one) with `spawnSync(cmd, { shell: true, input: raw, encoding: "utf8", timeout: 5000 })`
    4. writes that command's stdout to its own stdout and exits 0
  - `install.mjs`:
    1. copies the file to `~/.claude/hooks/herdr-status.mjs`
    2. if `settings.statusLine.command` doesn't include `herdr-status.mjs`, writes the old command to `statusline-next.txt`
    3. sets `statusLine = { type: "command", command: 'node "<hooks>/herdr-status.mjs"' }`

- [ ] **Step 1: Write the failing test.**

```js
import { snapshot } from "../hooks/herdr-status.mjs";
const inp = { session_id: "s1", context_window: { total_input_tokens: 84000, context_window_size: 200000, used_percentage: 42 },
  rate_limits: { five_hour: { used_percentage: 23.5, resets_at: 1738425600 }, seven_day: { used_percentage: 41.2, resets_at: 1738857600 } } };
let sn = snapshot(inp, { HC_TERMINAL_ID: "t9", CLAUDE_CONFIG_DIR: "C:\\U\\.claude-accounts\\acct-2" }, 5);
assert.deepEqual(sn.status, { file: "t9.status.json", data: { t: 5, session: "s1", used: 84000, size: 200000, pct: 42 } });
assert.deepEqual(sn.usage, { file: "usage-acct-2.json", data: { t: 5, five_hour: inp.rate_limits.five_hour, seven_day: inp.rate_limits.seven_day } });
sn = snapshot({ session_id: "s2" }, {}, 5);
assert.equal(sn.status, null, "outside herdr, no context yet");
assert.equal(sn.usage, null, "API-key login: no rate limits");
assert.equal(snapshot(inp, {}, 5).usage.file, "usage-main.json");
```

(Both `status` and `usage` have the shape `{ file, data }`. The Interfaces bullets above describe what `data` holds.)

- [ ] **Step 2: Run the test and confirm it fails.** `node test/check.mjs` fails with "Cannot find module".
- [ ] **Step 3: Implement `herdr-status.mjs` and the `install.mjs` change.**
- [ ] **Step 4: Run the test and confirm it passes.** `node test/check.mjs` prints `ok`.
- [ ] **Step 5: Pipe test, then install.**
  - Run `echo '{"session_id":"x","rate_limits":{"five_hour":{"used_percentage":1,"resets_at":1}}}' | node hooks/herdr-status.mjs`. Expected: exit 0, and `~/.claude/herdr-work/usage-main.json` written. Delete it afterwards: the next real status line run writes the real one.
  - Run `node install.mjs`. Then check that `settings.json` `statusLine` points at herdr-status and `statusline-next.txt` holds orca's command.
  - Run install again. Expected: nothing changes and `statusline-next.txt` still holds orca's command, not ours.
- [ ] **Step 6: Live check.**
  - Send a prompt to a herdr Claude agent (`hc send <t> "say hi"`).
  - Expected: `<t>.status.json` and `usage-main.json` appear with real numbers.
  - Restart orca if it's running and check whether `statusLine` is still ours (spec risk). Tell the user the result.

### Task 6: Panel: usage, tokens, collapsed files, Handoff

**Files:**
- Modify: `mods/agent-work/fold.js` (formatting helpers)
- Modify: `mods/agent-work/main.js`
- Test: `test/check.mjs`

**Interfaces:**
- Consumes: Task 5's files, Task 4's `this.accounts`, and `fold().account`.
- Produces, exported from `fold.js`:
  - `tokens(n: number): string` gives `"84k"`, `"1.2M"`, `"950"`.
  - `windowText(w: {used_percentage, resets_at} | undefined, now: number /* ms */): string`:
    - `"23% · resets 14:30"` when it resets within 24 h
    - `"41% · resets Mon"` otherwise
    - `"—"` when `w` is missing or `resets_at * 1000 <= now`
    - the time and weekday are formatted with `toLocaleTimeString([], {hour: "2-digit", minute: "2-digit"})` / `toLocaleDateString([], {weekday: "short"})`

- [ ] **Step 1: Write the failing test.**

```js
import { tokens, windowText } from "../mods/agent-work/fold.js"; // merge with the existing import
assert.equal(tokens(84000), "84k"); assert.equal(tokens(1234567), "1.2M"); assert.equal(tokens(950), "950");
const now = Date.UTC(2026, 11, 9, 8, 0);
assert.equal(windowText(undefined, now), "—");
assert.equal(windowText({ used_percentage: 23.5, resets_at: now / 1000 - 1 }, now), "—", "window already reset");
assert.match(windowText({ used_percentage: 23.5, resets_at: now / 1000 + 3600 }, now), /^24% · resets \d\d:\d\d$/);
assert.match(windowText({ used_percentage: 41.2, resets_at: now / 1000 + 3 * 86400 }, now), /^41% · resets \w+$/);
```

- [ ] **Step 2: Run the test and confirm it fails.** Then implement `tokens` and `windowText`, and run the test again until it prints `ok`.
- [ ] **Step 3: Wire it into `main.js`.**
  - In `load()`, for each agent, also read `${dir()}/${a.address}.status.json` into `this.status[a.address]`, as null on failure.
  - In `loadAccounts()`, also read `${dir()}/usage-<name>.json` for each account into `acc.usage`, also on the 5 s `load`.
  - Accounts rows: under the email, show a dim line `5h <windowText(five_hour)>  ·  week <windowText(seven_day)>`.
  - Panel header: after the agent count, add the current account's `5h NN%` chip. Color it `t.blocked` from 90 %, `t.working` from 70 %, otherwise muted.
  - Card head: add `NN%` context before the status dot when the status file exists.
  - Open card: add `Context <tokens(used)> / <tokens(size)> · NN%` with a 4 px bar under the skills (`pct` width, accent color; `t.blocked` from 80 %).
  - Files changed:
    - It becomes a toggle row `Files changed · N ▸/▾`, collapsed by default, using a `this.showFiles` Set like `showInstalled`.
    - The file rows and "Review all changes" show only when it's expanded.
  - Open card: a **Handoff** button next to "Save as bot" runs `hc(["send", a.address, "/handoff"])`.
- [ ] **Step 4: Static and live checks.**
  - Run `node install.mjs`, then `herdr-app check agent-work`, then `herdr-app shot` on the agent-ops layout.
  - Expected:
    - the header shows the 5h chip
    - the Accounts row shows the 5h and week lines
    - the open card shows the context bar
    - Files changed is collapsed
    - the Handoff button is there
  - `herdr-app status` errors must be `[]`.
  - Run `node test/check.mjs`. It prints `ok`.

## Untestable here (tell the user)
- A real second login, which needs your browser and account.
- Clicking **Use**, **Log in**, **+ Add account** and **Continue on…** in the panel. I can't click inside the app; the commands behind them are checked from the shell.
