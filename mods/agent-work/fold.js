// Same folder, whatever the slashes or letter case (Windows paths).
const norm = (p) => String(p ?? "").replaceAll("\\", "/").replace(/\/+$/, "").toLowerCase();
export const sameDir = (a, b) => norm(a) === norm(b);

// The agent (other than `except`) whose log shows `session`, i.e. where a moved conversation resumed.
export const resumedIn = (work, session, except) =>
  Object.keys(work).find((k) => k !== except && work[k]?.account?.session === session) ?? null;

// 950, 84k, 1.2M
export const tokens = (n) => (n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n ?? 0));

// A bot task's parameters: each {name} once, in order. fill() leaves empty ones as {name}, so the review shows them.
const PARAM = /\{([^{}]+)\}/g;
export const fields = (prompt) => [...new Set([...String(prompt ?? "").matchAll(PARAM)].map((m) => m[1]))];
export const fill = (prompt, vals) => String(prompt ?? "").replace(PARAM, (m, k) => vals[k] || m);

// A usage window (status line rate_limits.five_hour / seven_day): "23% · resets 14:30", "41% · resets Mon", or "—".
export function windowText(w, now = Date.now()) {
  if (!w || w.resets_at * 1000 <= now) return "—";
  const at = new Date(w.resets_at * 1000);
  // By hand: the mod runs in QuickJS, whose toLocale* formatting is limited.
  const two = (x) => String(x).padStart(2, "0");
  const when = at - now < 86400000 ? `${two(at.getHours())}:${two(at.getMinutes())}` : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][at.getDay()];
  return `${Math.round(w.used_percentage)}% · resets ${when}`;
}

// Folds one agent's work log (JSON lines from hooks/herdr-work.mjs) into what the panel shows.
export function fold(log) {
  const s = { account: null, prompt: null, skills: [], installed: [], tasks: [], messages: [], files: [], todos: [] };
  // A report arrives as a handback and again as the Agent result: show it once.
  const say = (m) => { if (m.text && !s.messages.some((x) => x.text === m.text)) s.messages.push(m); };
  const finish = (k, ev) => {
    k.status = "done";
    k.result = ev.text || k.result;
    k.end = ev.t;
    say({ t: ev.t, from: k.type, to: k.by ?? "main", text: ev.text });
  };
  for (const line of (log ?? "").split("\n")) {
    let ev;
    try { ev = JSON.parse(line); } catch { continue; }
    const task = (match) => s.tasks.find(match);
    switch (ev.e) {
      case "installed": s.installed = ev.skills ?? []; break;
      case "account": s.account = { dir: ev.dir, session: ev.session }; break;
      case "prompt": s.prompt = ev; break;
      case "skill": if (ev.name) s.skills.push(ev); break;
      case "task":
        s.tasks.push({ ...ev, status: "running" });
        s.messages.push({ t: ev.t, from: ev.by ?? "main", to: ev.type, text: ev.desc });
        break;
      case "task_bg": { const k = task((k) => k.id === ev.id); if (k) k.agent = ev.agent; break; }
      case "task_end": { const k = task((k) => k.id === ev.id); if (k) finish(k, ev); break; }
      case "sub_stop": { const k = task((k) => k.agent && k.agent === ev.agent && k.status === "running"); if (k) finish(k, ev); break; }
      case "msg": s.messages.push(ev); break;
      case "handback": {
        const k = task((k) => k.agent && k.agent === ev.agent);
        if (k) k.result = ev.text;
        say({ t: ev.t, from: k?.type ?? ev.from, to: k?.by ?? "main", text: ev.text });
        break;
      }
      case "edit":
        if (!ev.file) break;
        s.files = s.files.filter((f) => f.file !== ev.file);
        s.files.push(ev);
        break;
      case "todos": s.todos = ev.items ?? []; break;
    }
  }
  return {
    ...s,
    skills: s.skills.slice(-5),
    tasks: s.tasks.slice(-12),
    messages: s.messages.slice(-12),
    files: s.files.slice(-20).reverse(),
  };
}
