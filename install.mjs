// node install.mjs : copies the layout, mods and hook into place and registers the hook in
// ~/.claude/settings.json (once; existing hooks are kept). Re-run after editing anything here.
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const here = import.meta.dirname, herdr = join(homedir(), ".config", "herdr-app"), claude = join(homedir(), ".claude");
for (const mod of ["agent-work", "code-editor", "polaris-spaces", "polaris-agents", "duck-chrome", "mac-tabs", "mac-pane"]) cpSync(join(here, "mods", mod), join(herdr, "mods", mod), { recursive: true });
cpSync(join(here, "layouts", "agent-ops.json"), join(herdr, "layouts", "agent-ops.json"));
cpSync(join(here, "themes"), join(herdr, "themes"), { recursive: true });
// Ctrl+Alt+A shows or hides the Agent work panel. Only an existing keys.json is touched: herdr writes
// its defaults there, and a file holding just this key would replace them.
const keysFile = join(herdr, "keys.json");
if (existsSync(keysFile)) {
  const keys = JSON.parse(readFileSync(keysFile, "utf8"));
  keys["layout:agent-ops"] ??= {};
  if (!keys["layout:agent-ops"]["ctrl-alt-a"]) {
    keys["layout:agent-ops"]["ctrl-alt-a"] = "layout.toggle:agent-work";
    writeFileSync(keysFile, JSON.stringify(keys, null, 2) + "\n");
    console.log("keys.json: ctrl-alt-a shows or hides the Agent work panel");
  }
}
// Icons used by the layout's mods and programs.json (outside mods/: saving there hot-reloads mods).
cpSync(join(here, "assets", "my-icons"), join(herdr, "my-icons"), { recursive: true });
mkdirSync(join(claude, "hooks"), { recursive: true });
const hook = join(claude, "hooks", "herdr-work.mjs");
cpSync(join(here, "hooks", "herdr-work.mjs"), hook);

const file = join(claude, "settings.json");
const settings = JSON.parse(readFileSync(file, "utf8"));
const command = `node "${hook.replaceAll("\\", "/")}"`;
const want = {
  SessionStart: undefined,
  UserPromptSubmit: undefined,
  PreToolUse: "Skill|Agent|Task|SendMessage|SubagentHandback|TodoWrite",
  PostToolUse: "Agent|Task|Edit|Write|MultiEdit|NotebookEdit",
  SubagentStop: undefined,
};
settings.hooks ??= {};
let added = 0;
for (const [event, matcher] of Object.entries(want)) {
  const list = (settings.hooks[event] ??= []);
  const group = { ...(matcher && { matcher }), hooks: [{ type: "command", command, timeout: 5 }] };
  const i = list.findIndex((g) => g.hooks?.some((h) => h.command?.includes("herdr-work.mjs")));
  if (i < 0) { list.push(group); added++; }
  else if (JSON.stringify(list[i]) !== JSON.stringify(group)) { list[i] = group; added++; }
}
// Status line: ours saves context and usage for the panel, then runs the one that was there (orca's).
const status = join(claude, "hooks", "herdr-status.mjs");
cpSync(join(here, "hooks", "herdr-status.mjs"), status);
const statusCommand = `node "${status.replaceAll("\\", "/")}"`;
if (settings.statusLine?.command !== statusCommand) {
  const old = settings.statusLine?.command ?? "";
  mkdirSync(join(claude, "herdr-work"), { recursive: true });
  if (!old.includes("herdr-status.mjs")) writeFileSync(join(claude, "herdr-work", "statusline-next.txt"), old);
  settings.statusLine = { type: "command", command: statusCommand };
  added++;
  console.log(`status line: herdr-status, then ${old || "nothing"}`);
}
if (added) writeFileSync(file, JSON.stringify(settings, null, 2) + "\n");
console.log(`installed; ${added} setting(s) added or updated in ${file}`);

// herdr's own "Claude" menu entry starts Claude on the current account (other fields kept).
const progFile = join(herdr, "programs.json");
const progs = existsSync(progFile) ? JSON.parse(readFileSync(progFile, "utf8")) : {};
const launch = ["node", join(herdr, "mods", "agent-work", "accounts.mjs").replaceAll("\\", "/"), "run"];
progs.programs ??= {};
// ...and shows the skin's icon, unless the person already set their own.
const prog = { ...progs.programs.claude, run: launch };
if (!prog.icon) Object.assign(prog, { icon: "my-icons/claude-clear.gif", tint: false });
if (JSON.stringify(progs.programs.claude) !== JSON.stringify(prog)) {
  progs.programs.claude = prog;
  writeFileSync(progFile, JSON.stringify(progs, null, 2) + "\n");
  console.log("programs.json: claude runs on the current account, with the skin's icon");
}
