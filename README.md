# Bocchi herdr skin

A look-and-feel pack for [herdr](https://herdr.dev) with a Claude Code agent panel: a pink "Peach Rose" theme, a borderless macOS-style layout and animated GIF icons.

## What's in it

- **Peach Rose theme**: dark and light versions (`themes/`). Dark: off-black with peach text and rose accents. Light: salmon sidebar on a peach background. herdr follows your light/dark setting.
- **Borderless layout** (`layouts/agent-ops.json`):
  - rounded panes floating on one background, with no divider lines
  - frosted-glass sidebar
  - red/yellow/green window buttons at the top left (Windows and Linux; macOS keeps its own)
  - no status bar; each pane's header shows its folder and git branch
- **Sidebar**: a restyled header with an animated logo, then the Agents list, most urgent first ("Needs you", Done, Working, Idle).
  - Spaces fold into one line at the bottom; click it to open.
  - Claude agents show an animated icon. Idle agents show a still picture, so only agents that are doing something move.
- **Agent work panel** (`mods/agent-work`). **Ctrl+Alt+A** hides or shows it.
  - On top: the card of the agent whose terminal you're in, with its skills, sub-agents, messages, todos, files changed and context use, and **Handoff** and **Continue on…** buttons.
  - Below: every other agent on one line, with its status and context use.
  - At the bottom, folded: Bots and Accounts, with the 5-hour and weekly usage.
- **Bots**: saved tasks you rerun from the panel.
  - Each bot can have a pixel logo or a picture.
  - **Run** asks for the task's `{parameters}`, shows a review, offers "recheck" and "ask me first" options, then runs.
- **Several Claude accounts**: each account gets its own config folder. Switch accounts from the panel, or run agents on different accounts side by side.

## Requirements

- herdr (the `herdr-app` desktop app)
- Node.js 20.11 or newer
- Claude Code, for the Agent work panel

## Install

```sh
git clone https://github.com/saalimon/bocchi-herdr-skin.git
cd bocchi-herdr-skin
node install.mjs
herdr-app do layout.switch '{"name":"agent-ops"}'
```

You can also pick the **agent-ops** layout in herdr's Settings. Run `node install.mjs` again after pulling updates.

### What `install.mjs` changes

- **In `~/.config/herdr-app`**, it copies:
  - the mods: `agent-work`, `code-editor`, `polaris-spaces`, `polaris-agents`, `duck-chrome`, `mac-tabs`, `mac-pane`
  - the `agent-ops` layout and the two themes
  - the icons, into `my-icons/`
- **In `~/.claude/settings.json`**, it adds the `herdr-work.mjs` hooks, which log what each agent does for the panel. Your existing hooks are kept.
- **Your Claude Code status line** becomes `herdr-status.mjs`. It saves context and usage for the panel, then runs your previous status line, which is saved in `~/.claude/herdr-work/statusline-next.txt`.
- **In herdr's `keys.json`** (only if it exists): **Ctrl+Alt+A** in the agent-ops layout shows or hides the panel.
- **In herdr's `programs.json`**:
  - herdr's **Claude** entry starts Claude on the current account.
  - It shows the skin's Claude icon, unless you already set your own.

## Use your own pictures

Replace these files, then run `node install.mjs`:

| What | File |
| --- | --- |
| Sidebar logo | `mods/duck-chrome/icon.gif` (an original low-poly duck is in `mods/duck-chrome/duck.svg`) |
| Claude agent icon | `assets/my-icons/claude-clear.gif` |
| Idle agent icon | `assets/my-icons/idle-still.png` (the still picture shown; `idle.gif` is its animated source) |

A bot's picture is set in its editor: click **Use image…**, or drop a GIF on the pixel grid.

## Undo

- Switch herdr back to its default layout in Settings.
- Remove the `icon` and `tint` lines from the `claude` entry in `~/.config/herdr-app/programs.json`.
- To remove the panel's hooks, delete the entries that mention `herdr-work.mjs` from `~/.claude/settings.json`.
- Put your old status line back from `~/.claude/herdr-work/statusline-next.txt`.

## Credits and personal-use note

The pictures (`mods/duck-chrome/icon.gif`, `assets/my-icons/claude-clear.gif`, `assets/my-icons/idle.gif`, `assets/my-icons/idle-still.png`) are fan images of characters from *Bocchi the Rock!*. They belong to their original creators and artists.

They are included **for personal use only**. Nothing else in this repo covers them, and they will be removed on request. If you share or reuse this skin, replace them with your own pictures (see above).

`polaris-spaces`, `polaris-agents`, `duck-chrome`, `mac-tabs` and `mac-pane` started as copies of herdr's own mods.
