// node test/check.mjs : hook events → fold → panel state, end to end. Prints "ok".
import assert from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installedSkills, toEvents } from "../hooks/herdr-work.mjs";
import { fold, sameDir, resumedIn, fields, fill } from "../mods/agent-work/fold.js";
import { sprite } from "../mods/agent-work/pixel.js";
import { PRESETS } from "../mods/agent-work/presets.js";
import { decodePng, toSprite } from "../mods/agent-work/img2sprite.mjs";
import { deflateSync } from "node:zlib";
import { dirOf, names, current, use, link, create, envFor, toRow } from "../mods/agent-work/accounts.mjs";

const hook = (i) => toEvents(i, 1).map((e) => JSON.stringify(e)).join("\n");
const log = [
  hook({ hook_event_name: "UserPromptSubmit", prompt: "/superpowers:brainstorming add a panel" }),
  hook({ hook_event_name: "PreToolUse", tool_name: "Skill", tool_input: { skill: "frontend-design" } }),
  hook({ hook_event_name: "PreToolUse", tool_name: "Agent", tool_use_id: "u1", tool_input: { description: "Find hooks", subagent_type: "Explore" } }),
  hook({ hook_event_name: "PreToolUse", tool_name: "Agent", tool_use_id: "u2", tool_input: { description: "Review", subagent_type: "Plan", run_in_background: true } }),
  hook({ hook_event_name: "PostToolUse", tool_name: "Agent", tool_use_id: "u2", tool_response: { status: "async_launched", agentId: "a2" } }),
  hook({ hook_event_name: "PostToolUse", tool_name: "Agent", tool_use_id: "u1", tool_response: { status: "completed", content: [{ type: "text", text: "Found 3 files" }] } }),
  hook({ hook_event_name: "PostToolUse", tool_name: "Edit", tool_input: { file_path: "D:\\x\\a.js" }, agent_type: "Explore" }),
  hook({ hook_event_name: "PostToolUse", tool_name: "Write", tool_input: { file_path: "D:\\x\\b.js" } }),
  hook({ hook_event_name: "PostToolUse", tool_name: "Edit", tool_input: { file_path: "D:\\x\\a.js" } }),
  hook({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command: "ls" } }),
  "not json",
].join("\n");

let s = fold(log);
assert.equal(s.prompt.text, "/superpowers:brainstorming add a panel");
assert.deepEqual(s.skills.map((k) => k.name), ["superpowers:brainstorming", "frontend-design"]);
assert.deepEqual(s.tasks.map((k) => [k.type, k.status]), [["Explore", "done"], ["Plan", "running"]]);
assert.equal(s.tasks[0].result, "Found 3 files");
assert.deepEqual(s.files.map((f) => f.file), ["D:\\x\\a.js", "D:\\x\\b.js"], "latest first, no duplicates");
assert.deepEqual(s.messages.map((m) => `${m.from}>${m.to}`), ["main>Explore", "main>Plan", "Explore>main"]);

// The background agent finishes later, by its agent id.
s = fold(log + "\n" + hook({ hook_event_name: "SubagentStop", agent_id: "a2", agent_type: "Plan", last_assistant_message: "Plan ready" }));
assert.equal(s.tasks[1].status, "done");
assert.equal(s.messages.at(-1).text, "Plan ready");

// Or it hands its report back (closing text empty): the report is the message, shown once.
s = fold([log,
  hook({ hook_event_name: "PreToolUse", tool_name: "SubagentHandback", agent_id: "a2", agent_type: "Plan", tool_input: { message: "3 steps" } }),
  hook({ hook_event_name: "SubagentStop", agent_id: "a2", agent_type: "Plan", last_assistant_message: "" }),
].join("\n"));
assert.equal(s.tasks[1].status, "done");
assert.equal(s.tasks[1].result, "3 steps");
assert.deepEqual(s.messages.filter((m) => m.text === "3 steps").map((m) => `${m.from}>${m.to}`), ["Plan>main"]);

assert.deepEqual(toEvents({ hook_event_name: "UserPromptSubmit", prompt: "<task-notification>x" }), []);

// Installed skills: personal, project, enabled plugins (user scope or this project), not disabled ones.
const home = mkdtempSync(join(tmpdir(), "hw-")), proj = join(home, "Proj");
const mk = (...p) => { mkdirSync(join(...p), { recursive: true }); if (p.at(-1).includes("skills/")) writeFileSync(join(...p, "SKILL.md"), ""); };
mk(home, ".claude/skills/.trash"); mk(home, ".claude/skills/synced/uuid"); // not skills
mk(home, ".claude/skills/mine"); mk(proj, ".claude/skills/local");
mk(home, "cache/sp/skills/brainstorming"); mk(home, "cache/off/skills/nope"); mk(home, "cache/other/skills/elsewhere");
writeFileSync(join(home, ".claude/settings.json"), JSON.stringify({ enabledPlugins: { "sp@m": true, "off@m": true, "other@m": true } }));
writeFileSync(join(proj, ".claude/settings.json"), JSON.stringify({ enabledPlugins: { "off@m": false } }));
mk(home, ".claude/plugins");
writeFileSync(join(home, ".claude/plugins/installed_plugins.json"), JSON.stringify({ plugins: {
  "sp@m": [{ scope: "local", projectPath: proj.toUpperCase(), installPath: join(home, "cache/sp") }],
  "off@m": [{ scope: "user", installPath: join(home, "cache/off") }],
  "other@m": [{ scope: "local", projectPath: join(home, "Other"), installPath: join(home, "cache/other") }],
} }));
assert.deepEqual(installedSkills(proj, home), ["mine", "local", "sp:brainstorming"]);
assert.deepEqual(fold(JSON.stringify({ e: "installed", skills: ["a"] })).installed, ["a"]);

// Logos: 16×16, the same per name, mirrored, different names differ.
const a = sprite("Release notes"), rows = a.match(/.{16}/g);
assert.equal(a.length, 256);
assert.equal(sprite("Release notes"), a);
assert.notEqual(sprite("Triage bugs"), a);
assert.ok(rows.every((r) => r === [...r].reverse().join("")), "mirrored");
assert.ok(/^[.0-7]+$/.test(a));

// Presets: whole, valid and mirrored.
for (const [name, p] of Object.entries(PRESETS)) {
  assert.ok(p.length === 256 && /^[.0-7]+$/.test(p), name);
  assert.ok(p.match(/.{16}/g).every((r) => r === [...r].reverse().join("")), `${name} mirrored`);
}

// PNG import: 32×32, left half palette red, right half clear; rows use filters None, Sub, Up.
const W = 32, rgba = new Uint8Array(W * W * 4);
for (let y = 0; y < W; y++) for (let x = 0; x < 16; x++) rgba.set([0xb1, 0x3e, 0x53, 255], (y * W + x) * 4);
const lines = [];
for (let y = 0; y < W; y++) {
  const f = y % 3, row = rgba.subarray(y * W * 4, (y + 1) * W * 4), up = y ? rgba.subarray((y - 1) * W * 4, y * W * 4) : new Uint8Array(W * 4);
  lines.push(f, ...row.map((v, x) => (f === 1 ? v - (x >= 4 ? row[x - 4] : 0) : f === 2 ? v - up[x] : v) & 255));
}
const chunk = (kind, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length); b.write(kind, 4, "latin1"); data.copy(b, 8); return b; };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W); ihdr.writeUInt32BE(W, 4); ihdr[8] = 8; ihdr[9] = 6;
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.from(lines))), chunk("IEND", Buffer.alloc(0))]);
assert.equal(toSprite(decodePng(png)), "....11111111....".repeat(16), "cropped, centered, palette red");
assert.throws(() => decodePng(Buffer.from("GIF89a....")));
assert.deepEqual(toEvents({ hook_event_name: "Stop" }), []);

// Accounts: a folder per account, shared parts linked to main, login kept apart.
const h = mkdtempSync(join(tmpdir(), "acc-"));
mkdirSync(join(h, ".claude/skills/mine"), { recursive: true });
mkdirSync(join(h, ".claude/projects"), { recursive: true });
writeFileSync(join(h, ".claude/settings.json"), "{}");
writeFileSync(join(h, ".claude/.credentials.json"), "secret");
assert.deepEqual(names(h), ["main"], "no accounts folder yet");
assert.equal(current(h), "main");
const acc = create(h);
assert.equal(acc, "acct-2");
assert.equal(create(h), "acct-3");
assert.deepEqual(names(h), ["main", "acct-2", "acct-3"]);
const ad = dirOf(acc, h);
assert.ok(existsSync(join(ad, "skills/mine")), "skills shared");
assert.ok(lstatSync(join(ad, "projects")).isSymbolicLink(), "projects is a junction");
assert.ok(!existsSync(join(ad, "agents")), "missing in main, not linked");
assert.ok(!existsSync(join(ad, ".credentials.json")), "login not shared");
const ino = (p) => statSync(p, { bigint: true }).ino;
assert.equal(ino(join(ad, "settings.json")), ino(join(h, ".claude/settings.json")), "settings hard-linked");
rmSync(join(ad, "settings.json")); writeFileSync(join(ad, "settings.json"), '{"broken":1}'); // Claude rewrote it by rename
link(ad, h);
assert.equal(ino(join(ad, "settings.json")), ino(join(h, ".claude/settings.json")), "relinked, main wins");
const bak = readdirSync(ad).find((f) => /^settings\.json\.\d+\.bak$/.test(f));
assert.ok(bak && readFileSync(join(ad, bak), "utf8") === '{"broken":1}', "the account's own copy is kept as a backup");
// "Can't tell" (timeout, bad output) is not "logged out": no Log in button that would re-login main.
assert.equal(toRow("main", {}, "main").loggedIn, null);
assert.equal(toRow("acct-3", { loggedIn: false }, "main").loggedIn, false);
assert.deepEqual(toRow("acct-3", { loggedIn: true, email: "e", subscriptionType: "max" }, "acct-3", h),
  { name: "acct-3", dir: dirOf("acct-3", h).replaceAll("\\", "/"), email: "e", plan: "max", loggedIn: true, current: true });
use("acct-2", h);
assert.equal(current(h), "acct-2");
assert.throws(() => use("nope", h), /unknown account: nope/);
rmSync(dirOf("acct-2", h), { recursive: true });
assert.ok(existsSync(join(h, ".claude/skills/mine")), "removing an account leaves main alone");
assert.equal(current(h), "main", "current points at a deleted account");
assert.ok(!existsSync(dirOf("acct-2", h)), "not recreated");
assert.equal(envFor("acct-3", h, { A: "1" }).CLAUDE_CONFIG_DIR, dirOf("acct-3", h));
assert.equal("CLAUDE_CONFIG_DIR" in envFor("main", h, { CLAUDE_CONFIG_DIR: "x" }), false);

// Each agent's account: the hook logs its config folder and session; the card matches it to an account.
const ss = (env, id) => toEvents({ hook_event_name: "SessionStart", source: "startup", session_id: id, cwd: home }, 1, env);
assert.deepEqual(ss({ CLAUDE_CONFIG_DIR: "C:\\U\\.claude-accounts\\acct-2" }, "s1").at(-1), { t: 1, e: "account", dir: "C:\\U\\.claude-accounts\\acct-2", session: "s1" });
assert.equal(ss({}, "s2").at(-1).dir, join(homedir(), ".claude"));
const evLines = (...evs) => evs.map((e) => JSON.stringify(e)).join("\n");
assert.deepEqual(fold(evLines(...ss({}, "s1"), ...ss({ CLAUDE_CONFIG_DIR: "D:/x" }, "s3"))).account, { dir: "D:/x", session: "s3" });
assert.equal(fold(log).account, null, "agent from before the update");
assert.ok(sameDir("C:\\Users\\Me\\.claude-accounts\\acct-2\\", "c:/users/me/.claude-accounts/acct-2"));
assert.ok(!sameDir("C:/a/acct-2", "C:/a/acct-3"));
// Continue on…: the old agent is stopped only once another agent's log shows the same session.
const work = { t1: { account: { dir: "a", session: "S" } }, t2: null, t3: { account: { dir: "b", session: "S" } } };
assert.equal(resumedIn(work, "S", "t1"), "t3");
assert.equal(resumedIn(work, "S", "t3"), "t1");
assert.equal(resumedIn({ t1: work.t1, t2: null }, "S", "t1"), null, "not resumed yet");

// Status line: context tokens per terminal, 5-hour / weekly usage per account.
const { snapshot } = await import("../hooks/herdr-status.mjs");
const inp = { session_id: "s1", context_window: { total_input_tokens: 84000, context_window_size: 200000, used_percentage: 42 },
  rate_limits: { five_hour: { used_percentage: 23.5, resets_at: 1738425600 }, seven_day: { used_percentage: 41.2, resets_at: 1738857600 } } };
let sn = snapshot(inp, { HC_TERMINAL_ID: "t9", CLAUDE_CONFIG_DIR: "C:\\U\\.claude-accounts\\acct-2" }, 5);
assert.deepEqual(sn.status, { file: "t9.status.json", data: { t: 5, session: "s1", used: 84000, size: 200000, pct: 42 } });
assert.deepEqual(sn.usage, { file: "usage-acct-2.json", data: { t: 5, five_hour: inp.rate_limits.five_hour, seven_day: inp.rate_limits.seven_day } });
sn = snapshot({ session_id: "s2" }, {}, 5);
assert.equal(sn.status, null, "outside herdr, no context yet");
assert.equal(sn.usage, null, "API-key login: no rate limits");
assert.equal(snapshot(inp, {}, 5).usage.file, "usage-main.json");

// Panel text for tokens and usage windows.
const { tokens, windowText } = await import("../mods/agent-work/fold.js");
assert.equal(tokens(84000), "84k"); assert.equal(tokens(1234567), "1.2M"); assert.equal(tokens(950), "950");
const now = Date.UTC(2026, 11, 9, 8, 0);
assert.equal(windowText(undefined, now), "—");
assert.equal(windowText({ used_percentage: 23.5, resets_at: now / 1000 - 1 }, now), "—", "window already reset");
assert.match(windowText({ used_percentage: 23.5, resets_at: now / 1000 + 3600 }, now), /^24% · resets \d\d:\d\d$/);
assert.match(windowText({ used_percentage: 41.2, resets_at: now / 1000 + 3 * 86400 }, now), /^41% · resets \w+$/);
// Bot task parameters: each {name} once, in order; filled ones replaced, empty ones left visible.
assert.deepEqual(fields("in {Batch} for {Responsible}, again {Batch}"), ["Batch", "Responsible"]);
assert.deepEqual(fields("no params"), []);
assert.equal(fill("in {Batch} for {Responsible}", { Batch: "2026-12", Responsible: "" }), "in 2026-12 for {Responsible}");
console.log("ok");
