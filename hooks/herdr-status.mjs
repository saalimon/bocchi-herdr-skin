// Claude Code status line: saves what the herdr agent-work panel shows to ~/.claude/herdr-work/
// (context tokens per terminal, 5-hour and weekly usage per account), then runs the status line
// that was set before (statusline-next.txt, e.g. orca's) with the same input and prints its output.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";

// rate_limits only come with a subscription login, after the session's first reply.
export function snapshot(i, env, t) {
  const c = i.context_window, r = i.rate_limits;
  return {
    status: env.HC_TERMINAL_ID && c
      ? { file: `${env.HC_TERMINAL_ID}.status.json`, data: { t, session: i.session_id, used: c.total_input_tokens, size: c.context_window_size, pct: c.used_percentage } }
      : null,
    usage: r
      ? { file: `usage-${env.CLAUDE_CONFIG_DIR ? basename(env.CLAUDE_CONFIG_DIR) : "main"}.json`, data: { t, five_hour: r.five_hour, seven_day: r.seven_day } }
      : null,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let raw = "";
  for await (const chunk of process.stdin) raw += chunk;
  const dir = join(homedir(), ".claude", "herdr-work");
  try {
    const s = snapshot(JSON.parse(raw), process.env, Date.now());
    mkdirSync(dir, { recursive: true });
    for (const x of [s.status, s.usage]) if (x) writeFileSync(join(dir, x.file), JSON.stringify(x.data));
  } catch {}
  let next = "";
  try { next = readFileSync(join(dir, "statusline-next.txt"), "utf8").trim(); } catch {}
  if (next) process.stdout.write(spawnSync(next, { shell: true, input: raw, encoding: "utf8", timeout: 5000 }).stdout ?? "");
}
