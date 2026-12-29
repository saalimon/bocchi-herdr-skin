// Several Claude logins at once: each extra account is its own config folder (CLAUDE_CONFIG_DIR)
// in ~/.claude-accounts/<name>, sharing skills, plugins, settings and history with ~/.claude
// ("main") through links. Only the login (.credentials.json, .claude.json) is its own.
import { existsSync, linkSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { execFile, spawn } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const DIRS = ["skills", "plugins", "agents", "commands", "hooks", "output-styles", "projects", "plans"];
const FILES = ["settings.json", "CLAUDE.md"];
const root = (home) => join(home, ".claude-accounts");
const num = (n) => +(/^acct-(\d+)$/.exec(n)?.[1] ?? Infinity);

export const dirOf = (name, home = homedir()) => (name === "main" ? join(home, ".claude") : join(root(home), name));

export function names(home = homedir()) {
  let extra = [];
  try { extra = readdirSync(root(home), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch {}
  return ["main", ...extra.sort((a, b) => num(a) - num(b) || a.localeCompare(b))];
}

export function current(home = homedir()) {
  let n = "";
  try { n = readFileSync(join(root(home), "current"), "utf8").trim(); } catch {}
  return names(home).includes(n) ? n : "main";
}

export function use(name, home = homedir()) {
  if (!names(home).includes(name)) throw new Error(`unknown account: ${name}`);
  mkdirSync(root(home), { recursive: true });
  writeFileSync(join(root(home), "current"), name);
}

// Idempotent. Folders: junctions (no admin needed). Files: hard links (file symlinks need admin
// here); a link Claude broke by rewriting the file (/model, /theme…) is replaced by main's file,
// and the account's own copy is kept as <file>.<time>.bak.
// ponytail: main wins; merging account-side setting changes back is by hand from the .bak.
export function link(dir, home = homedir()) {
  const main = dirOf("main", home), ino = (p) => statSync(p, { bigint: true }).ino;
  for (const d of DIRS) {
    if (existsSync(join(main, d)) && !existsSync(join(dir, d))) symlinkSync(join(main, d), join(dir, d), "junction");
  }
  for (const f of FILES) {
    const src = join(main, f), dst = join(dir, f);
    if (!existsSync(src) || (existsSync(dst) && ino(dst) === ino(src))) continue;
    if (existsSync(dst)) renameSync(dst, `${dst}.${Date.now()}.bak`);
    linkSync(src, dst);
  }
}

export function create(home = homedir()) {
  const taken = names(home).map(num).filter(Number.isFinite);
  const name = `acct-${Math.max(1, ...taken) + 1}`;
  mkdirSync(dirOf(name, home), { recursive: true });
  link(dirOf(name, home), home);
  return name;
}

// One `list` row from `claude auth status --json` output. loggedIn null = couldn't tell (timeout,
// bad output): not "logged out", so the panel offers no Log in that would replace a working login.
export const toRow = (name, s, now, home = homedir()) => ({
  name, dir: dirOf(name, home).replaceAll("\\", "/"), email: s.email ?? null, plan: s.subscriptionType ?? null,
  loggedIn: typeof s.loggedIn === "boolean" ? s.loggedIn : null, current: name === now,
});

export function envFor(name, home = homedir(), base = process.env) {
  const env = { ...base };
  if (name === "main") delete env.CLAUDE_CONFIG_DIR;
  else env.CLAUDE_CONFIG_DIR = dirOf(name, home);
  return env;
}

// node accounts.mjs list | add | login <name> | use <name> | run [--account <name>] [claude args…]
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const known = (n) => { if (!names().includes(n)) throw new Error(`unknown account: ${n}`); return n; };
  // claude is a real exe (~/.local/bin/claude.exe): no shell needed.
  const claude = (args, name) => new Promise((done) => {
    const p = spawn("claude", args, { stdio: "inherit", env: envFor(name) });
    p.on("error", (e) => { process.stderr.write(`${e.message}\n`); done(1); });
    p.on("exit", (code) => done(code ?? 1));
  });
  const status = (name) => new Promise((done) =>
    execFile("claude", ["auth", "status", "--json"], { env: envFor(name), timeout: 15000 }, (_e, out) => {
      try { done(JSON.parse(out)); } catch { done({}); }
    }));
  const [cmd, ...rest] = process.argv.slice(2);
  try {
    if (cmd === "list") {
      const now = current();
      const list = await Promise.all(names().map(async (name) => toRow(name, await status(name), now)));
      process.stdout.write(JSON.stringify(list));
    } else if (cmd === "add") {
      const name = create();
      console.log(`New Claude account "${name}". Log in with the account to add:`);
      process.exitCode = await claude(["auth", "login"], name);
    } else if (cmd === "login") {
      const name = known(rest[0]);
      if (name !== "main") link(dirOf(name));
      process.exitCode = await claude(["auth", "login"], name);
    } else if (cmd === "use") {
      use(rest[0]);
    } else if (cmd === "run") {
      let name = current(), args = rest;
      if (args[0] === "--account") { name = known(args[1]); args = args.slice(2); }
      if (name !== "main") link(dirOf(name));
      process.on("SIGINT", () => {}); // Claude handles Ctrl+C itself; don't leave it orphaned.
      process.exitCode = await claude(args, name);
    } else {
      throw new Error("usage: node accounts.mjs list | add | login <name> | use <name> | run [--account <name>] [claude args…]");
    }
  } catch (e) {
    process.stderr.write(`${e.message}\n`);
    process.exit(1);
  }
}
