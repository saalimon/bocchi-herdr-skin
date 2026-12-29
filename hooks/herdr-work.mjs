// Claude Code hook: logs what an agent is doing (skills, sub-agents, messages, edits, todos)
// to ~/.claude/herdr-work/<HC_TERMINAL_ID>.jsonl, which the herdr `agent-work` panel reads.
// Outside herdr (no HC_TERMINAL_ID) it does nothing. It never blocks Claude: no output, exit 0.
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const cut = (s, n = 200) => {
  s = typeof s === "string" ? s : s == null ? "" : JSON.stringify(s);
  s = s.replace(/\s+/g, " ").trim();
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
};

// Agent tool_response: { status, agentId, content: [{type:"text", text}] } or a plain string.
const text = (r) =>
  typeof r === "string" ? r : Array.isArray(r) ? r.map(text).join(" ") : r?.text ?? (r?.content != null ? text(r.content) : "");

// The skills a session in `cwd` can use: personal, the project's, and enabled plugins' (as plugin:skill).
export function installedSkills(cwd, home = homedir()) {
  // A skill is a folder (often a symlink) with a SKILL.md.
  // ponytail: claude.ai-synced skills (skills/synced/<uuid>/) are skipped; read their SKILL.md names if wanted.
  const dirs = (p) => { try { return readdirSync(p).filter((n) => !n.startsWith(".") && existsSync(join(p, n, "SKILL.md"))); } catch { return []; } };
  const json = (p) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return {}; } };
  const claude = join(home, ".claude"), project = join(cwd ?? "", ".claude");
  // The project's settings can turn a user plugin off, so they spread last.
  const enabled = { ...json(join(claude, "settings.json")).enabledPlugins, ...json(join(project, "settings.json")).enabledPlugins, ...json(join(project, "settings.local.json")).enabledPlugins };
  const installs = json(join(claude, "plugins", "installed_plugins.json")).plugins ?? {};
  const here = (p) => p && cwd && p.toLowerCase() === cwd.toLowerCase();
  const plugins = Object.entries(enabled).filter(([, on]) => on).flatMap(([id]) => {
    const it = (installs[id] ?? []).filter((x) => x.scope === "user" || here(x.projectPath)).at(-1);
    return it ? dirs(join(it.installPath, "skills")).map((s) => `${id.split("@")[0]}:${s}`) : [];
  });
  return [...new Set([...dirs(join(claude, "skills")), ...(cwd ? dirs(join(project, "skills")) : []), ...plugins])];
}

export function toEvents(i, t = Date.now(), env = process.env) {
  const ti = i.tool_input ?? {}, by = i.agent_type || undefined;
  switch (i.hook_event_name) {
    case "SessionStart":
      // The account it runs on (its config folder) and the session to resume elsewhere.
      return [{ t, e: "installed", skills: installedSkills(i.cwd) },
        { t, e: "account", dir: env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), session: i.session_id }];
    case "UserPromptSubmit": {
      // Injected notices (<agent-message>, <task-notification>) aren't the person's work.
      if ((i.prompt ?? "").startsWith("<")) return [];
      // Kept long: a bot saved from this card reruns it.
      const out = [{ t, e: "prompt", text: cut(i.prompt, 4000) }];
      const slash = /^\/([\w:.-]+)/.exec(i.prompt ?? "");
      if (slash) out.push({ t, e: "skill", name: slash[1] });
      return out;
    }
    case "PreToolUse":
      if (i.tool_name === "Skill") return [{ t, e: "skill", name: ti.skill, by }];
      if (i.tool_name === "Agent" || i.tool_name === "Task")
        return [{ t, e: "task", id: i.tool_use_id, type: ti.subagent_type || "general-purpose", desc: cut(ti.description || ti.prompt, 120), by }];
      // A sub-agent's report back to whoever started it.
      if (i.tool_name === "SubagentHandback") return [{ t, e: "handback", agent: i.agent_id, from: by ?? "agent", text: cut(ti.message) }];
      if (i.tool_name === "SendMessage") return [{ t, e: "msg", from: by ?? "main", to: cut(ti.to, 40), text: cut(ti.message ?? ti.summary) }];
      if (i.tool_name === "TodoWrite") return [{ t, e: "todos", items: (ti.todos ?? []).map((x) => ({ text: cut(x.content, 100), status: x.status })) }];
      return [];
    case "PostToolUse":
      if (i.tool_name === "Agent" || i.tool_name === "Task")
        return i.tool_response?.status === "async_launched"
          ? [{ t, e: "task_bg", id: i.tool_use_id, agent: i.tool_response.agentId }]
          : [{ t, e: "task_end", id: i.tool_use_id, text: cut(text(i.tool_response)) }];
      if (["Edit", "Write", "MultiEdit", "NotebookEdit"].includes(i.tool_name))
        return [{ t, e: "edit", file: ti.file_path ?? ti.notebook_path, by }];
      return [];
    case "SubagentStop":
      return [{ t, e: "sub_stop", agent: i.agent_id, text: cut(i.last_assistant_message) }];
  }
  return [];
}

if (process.env.HC_TERMINAL_ID && process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let raw = "";
  for await (const chunk of process.stdin) raw += chunk;
  try {
    const i = JSON.parse(raw);
    const dir = join(homedir(), ".claude", "herdr-work");
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `${process.env.HC_TERMINAL_ID}.jsonl`);
    // A new conversation in this terminal starts a new log.
    if (i.hook_event_name === "SessionStart" && (i.source === "startup" || i.source === "clear")) writeFileSync(file, "");
    const events = toEvents(i);
    if (events.length) appendFileSync(file, events.map((e) => JSON.stringify(e) + "\n").join(""));
    // ponytail: racy trim (parallel hooks can lose a line while trimming), fine for a status log.
    if (statSync(file).size > 512 * 1024) writeFileSync(file, readFileSync(file, "utf8").split("\n").slice(-1000).join("\n"));
  } catch {}
}
