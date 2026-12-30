// Agent work: per agent, the skill it's using, its sub-agents, the messages between them and the
// files it edited. Fed by hooks/herdr-work.mjs (Claude Code hooks): ~/.claude/herdr-work/<terminal>.jsonl.
// The focused agent's card opens fully; click a file to review it in an editor pane.
// Look: Shopify Polaris (cards, badges, plain/secondary/primary buttons, progress bars), in theme colors.

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, panes, props, nextCommand, home, appHome, readTextFile, watchFolder, run, exec, hc, theme } from "herdr";
import { fold, sameDir, resumedIn, tokens, windowText } from "./fold.js";
import { bots, logo, face, askRun, editBot, launch, BotEditor, RunDialog } from "./bots.js";
import { ico, spinner, box, part, heading, badge, banner, level, button } from "./polaris.js";

const dir = () => `${home()}/.claude/herdr-work`;
const ACCOUNTS = () => `${appHome()}/mods/agent-work/accounts.mjs`;
// Written by hooks/herdr-status.mjs (the status line): <terminal>.status.json, usage-<account>.json.
const readJson = (f) => readTextFile(`${dir()}/${f}`).then(JSON.parse).catch(() => null);
const base = (f) => f.split(/[\\/]/).pop();
const parent = (f) => f.split(/[\\/]/).slice(-3, -1).join("/");
const TODO = { completed: "circle-check", in_progress: "clock", pending: "square" };
const STATUS = { working: "Working", blocked: "Blocked", done: "Done", idle: "Idle" };

function ago(t) {
  const m = Math.floor((Date.now() - t) / 60000);
  return m < 1 ? "now" : m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`;
}

function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

export default class AgentWork extends View {
  init(_props, cx) {
    // The same mod is the bot editor dialog (editBot opens it with props.bot).
    if ("bot" in (props() ?? {})) { this.editor = new BotEditor(props()); return; }
    if ("run" in (props() ?? {})) { this.editor = new RunDialog(props()); return; }
    this.work = {};
    this.status = {};
    this.moves = {}; // old terminal → { session, to, since, failed? } while Continue on… waits
    this.showInstalled = new Set();
    this.showFiles = new Set();
    this.openSections = new Set(); // "bots", "accounts": folded until opened
    // Key-bindable (keys.json "alt-1": "agent-work.run-1"): new-bot, save-bot (the open card's agent), run-<n>.
    cx.spawn(async () => {
      for (;;) {
        const c = await nextCommand(), n = /^run-(\d+)$/.exec(c);
        if (c === "new-bot") editBot(null);
        if (c === "save-bot") { const a = agents().find((a) => a.address === this.openAddr); if (a) this.saveAsBot(a, this.work[a.address]); }
        if (n && bots()[n[1] - 1]) askRun(bots()[n[1] - 1]);
      }
    });
    this.accounts = [];
    this.loadAccounts(cx);
    cx.timer.every(60000, (cx) => this.loadAccounts(cx));
    this.load(cx);
    // ponytail: watch for live updates, 5s timer as the fallback (new agents, folder not made yet).
    cx.timer.every(5000, (cx) => this.load(cx));
    cx.spawn(async (cx) => {
      try { for (;;) { await watchFolder(dir()); this.load(cx); } } catch {}
    });
  }

  load(cx) {
    if (this.loading) return;
    this.loading = true;
    cx.spawn(async (cx) => {
      try {
        // Only this computer's agents: the hook writes its log where the agent runs.
        for (const a of agents().filter((a) => !a.address.includes("/"))) {
          const log = await readTextFile(`${dir()}/${a.address}.jsonl`).catch(() => null);
          this.work[a.address] = log ? fold(log) : null;
          this.status[a.address] = await readJson(`${a.address}.status.json`);
        }
        for (const acc of this.accounts) acc.usage = await readJson(`usage-${acc.name}.json`);
        this.checkMoves();
      } finally { this.loading = false; cx.notify(); }
    });
  }

  // Every Claude login (accounts.mjs list): name, dir, email, plan, loggedIn, current.
  loadAccounts(cx) {
    cx.spawn(async (cx) => {
      const r = await exec("node", [ACCOUNTS(), "list"]).catch((e) => ({ code: 1, stdout: "", stderr: String(e) }));
      try { this.accounts = JSON.parse(r.stdout); this.accountsError = null; }
      catch { this.accountsError = r.stderr.trim().split("\n").pop() || "can't list accounts"; }
      for (const acc of this.accounts) acc.usage = await readJson(`usage-${acc.name}.json`);
      cx.notify();
    });
  }

  accountOf(w) {
    return w?.account ? this.accounts.find((acc) => sameDir(acc.dir, w.account.dir)) : null;
  }

  accountList(t) {
    return box(t)
      .child(h_flex().gap(4).items_center()
        .child(div().flex_1().min_w(0).child(this.disclosure(t, "fold-accounts", "Accounts", this.accounts.length, this.openSections, "accounts")))
        .when(this.openSections.has("accounts"), (el) => el
          .child(button(t, "acc-refresh", "Refresh", (cx) => this.loadAccounts(cx), "Check every login again", "plain"))
          .child(button(t, "acc-add", "Add account", () => run("tab.new", { name: "Add Claude account", argv: ["node", ACCOUNTS(), "add"] }),
            "Log in with another Claude account in a new tab", "plain"))))
      .when(this.openSections.has("accounts"), (el) => el.child(v_flex().children(this.accounts.map((acc, i) => this.accountRow(t, acc, i)))))
      .when(Boolean(this.accountsError), (el) => el.child(banner(t, t.blocked, this.accountsError)));
  }

  accountRow(t, acc, i) {
    const who = acc.loggedIn ? acc.email ?? acc.name : acc.name;
    const note = acc.loggedIn ? [acc.name, acc.plan].filter(Boolean).join(" · ")
      : acc.loggedIn === false ? "Not logged in" : "Couldn't check · Refresh to retry";
    return v_flex().id(`acc-${acc.name}`).gap(10).py(10).when(i > 0, (el) => el.border_t(1).border_color(t.border))
      .child(h_flex().gap(12).items_center()
        .child(div().size(28).flex().flex_none().items_center().justify_center().rounded_full().text_size(12).font_semibold()
          .bg(acc.current ? t.accent : t.raised).text_color(acc.current ? t.accent_foreground : t.muted).child(who[0].toUpperCase()))
        .child(v_flex().flex_1().min_w(0)
          .child(div().truncate().font_medium().text_color(acc.loggedIn ? t.foreground : t.muted).child(who))
          .child(div().truncate().text_size(12).text_color(t.dim).child(note)))
        // Never for main: its login is the user's own `claude /login`, not this panel's to replace.
        .child(acc.loggedIn === false && acc.name !== "main"
          ? button(t, `acc-login-${acc.name}`, "Log in", () => run("tab.new", { name: "Log in", argv: ["node", ACCOUNTS(), "login", acc.name] }),
            "Log this account in, in a new tab", "primary")
          : !acc.loggedIn ? div()
          : acc.current ? badge(t, "Current", t.done)
          : button(t, `acc-use-${acc.name}`, "Use", (cx) => cx.spawn(async (cx) => {
              await exec("node", [ACCOUNTS(), "use", acc.name]).catch(() => null);
              this.loadAccounts(cx);
            }), "Start new Claude agents on this account")))
      // Seen by the status line of this account's last session; "—" until its first reply after a reset.
      .when(Boolean(acc.loggedIn), (el) => el.child(h_flex().gap(16).pl(40)
        .child(this.usage(t, "5-hour", acc.usage?.five_hour))
        .child(this.usage(t, "Week", acc.usage?.seven_day))));
  }

  usage(t, label, w) {
    const [value, resets] = windowText(w).split(" · ");
    return this.meter(t, label, value, value === "—" ? 0 : w.used_percentage, 90, resets);
  }

  // Polaris progress bar: label and value above, optional caption below.
  meter(t, label, value, pct, hi, caption) {
    const tone = level(t, pct, hi);
    return v_flex().flex_1().min_w(0).gap(4)
      .child(h_flex().gap(8).text_size(12)
        .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(label))
        .child(div().flex_none().font_medium().text_color(tone ?? t.foreground).child(value)))
      .child(div().h(6).w_full().rounded_full().bg(t.raised)
        .child(div().h(6).w(`${Math.min(100, Math.max(0, pct))}%`).rounded_full().bg(tone ?? t.accent)))
      .when(Boolean(caption), (el) => el.child(div().truncate().text_size(12).text_color(t.dim).child(caption)));
  }

  // Same conversation on another account: a new tab in the same space resumes it there. The old
  // agent is stopped only once the new one's log shows the session (load() checks); if that doesn't
  // happen within 2 minutes the old one keeps running and its card says so.
  moveTo(a, w, acc, cx) {
    run("tab.new", { name: a.tab_name, space: a.space, folder: panes().find((p) => p.pane === a.pane)?.cwd,
      argv: launch("--account", acc.name, "--resume", w.account.session) });
    this.moves[a.address] = { session: w.account.session, to: acc.email ?? acc.name, since: Date.now() };
    cx.notify();
  }

  checkMoves() {
    for (const [old, m] of Object.entries(this.moves)) {
      if (m.failed) continue;
      if (resumedIn(this.work, m.session, old)) { run("terminal.kill", { terminal: old }); delete this.moves[old]; }
      else if (Date.now() - m.since > 120000) m.failed = true;
    }
  }

  section(t, label, rows) {
    if (!rows.length) return null;
    return part(t).child(div().text_size(13).font_semibold().child(label)).children(rows);
  }

  // A section heading that opens and closes the section (Polaris disclosure).
  disclosure(t, id, label, count, set, key) {
    const shown = set.has(key);
    return h_flex().id(id).gap(8).items_center().cursor_pointer()
      .on_click((_e, cx) => { shown ? set.delete(key) : set.add(key); cx.notify(); })
      .child(div().text_size(13).font_semibold().child(label))
      .child(badge(t, String(count)))
      .child(div().flex_1())
      .child(ico(shown ? "chevron-down" : "chevron-right", 14, t.muted));
  }

  statusBadge(t, s) {
    const tone = s === "idle" ? null : t[s] ?? null;
    return h_flex().flex_none().gap(6).items_center().px(8).py(2).rounded_full().text_size(12).font_medium()
      .bg(tone ? `${tone}26` : t.raised).text_color(tone ?? t.muted)
      .child(s === "working" ? spinner(t, 11) : div().size(6).rounded_full().bg(tone ?? t.dim))
      .child(STATUS[s] ?? "Unknown");
  }

  skills(t, w, open) {
    const names = [...new Set((w?.skills ?? []).map((s) => s.name).reverse())];
    if (!names.length) return open ? div().text_size(12).text_color(t.dim).child("No skill in use") : null;
    return h_flex().flex_wrap().gap(6).children(names.slice(0, 4).map((n, i) => badge(t, n, i === 0 ? t.accent : null)));
  }

  task(t, k, open) {
    const running = k.status === "running";
    return v_flex().gap(2)
      .child(h_flex().gap(8).items_center()
        .child(running ? spinner(t, 12) : ico("check", 12, t.done))
        .child(badge(t, k.type))
        .child(div().flex_1().min_w(0).truncate().text_color(running ? t.foreground : t.muted).child(k.desc || "")))
      .when(open && Boolean(k.result), (el) => el.child(div().pl(20).text_size(12).text_color(t.dim).truncate().child(`↳ ${k.result}`)));
  }

  message(t, m) {
    return h_flex().gap(8).items_center().text_size(12)
      .child(div().flex_none().font_medium().child(`${m.from} → ${m.to}`))
      .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(m.text))
      .child(div().flex_none().text_color(t.dim).child(ago(m.t)));
  }

  file(t, a, f) {
    return h_flex().id(`f-${a.address}-${f.file}`).h(28).px(8).gap(8).items_center().rounded(8).cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .tooltip(f.file)
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run("pane.split", { direction: "right", pane: a.pane, mod: "code-editor", props: { file: f.file } });
      })
      .child(ico("file-text", 14, t.muted))
      .child(div().flex_none().font_medium().child(base(f.file)))
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(parent(f.file)))
      .when(Boolean(f.by), (el) => el.child(div().flex_none().text_size(12).text_color(t.dim).child(f.by)));
  }

  installed(t, a, w) {
    if (!w.installed.length) return null;
    const used = new Set(w.skills.map((s) => s.name));
    return part(t).child(this.disclosure(t, `inst-${a.address}`, "Installed skills", w.installed.length, this.showInstalled, a.address))
      .when(this.showInstalled.has(a.address), (el) => el.child(h_flex().flex_wrap().gap(6)
        .children(w.installed.map((n) => badge(t, n, used.has(n) ? t.accent : null)))));
  }

  // A bot from this agent's latest prompt, folder and skills, to finish in the editor.
  saveAsBot(a, w) {
    const prompt = w?.prompt?.text ?? "";
    editBot(null, {
      name: prompt.replace(/^\/\S+\s*/, "").split(/\s+/).slice(0, 4).join(" ") || a.space_name,
      prompt,
      folder: panes().find((p) => p.pane === a.pane)?.cwd ?? "",
      skills: [...new Set((w?.skills ?? []).map((s) => s.name))].filter((n) => !prompt.startsWith(`/${n}`)).join(", "),
    });
  }

  // An agent's picture: its bot's, the idle or done GIF (named by the set of agents in that state so they
  // play in step), else its program's icon.
  pic(t, a, size) {
    const bot = bots().find((b) => b.name === a.tab_name);
    if (bot) return face(bot, Math.min(size, 24));
    const gif = { idle: "my-icons/idle.gif", done: "my-icons/done.gif" }[a.status];
    if (!gif) return icon(a.program, size, t.foreground);
    const set = agents().filter((x) => x.status === a.status).map((x) => x.address).sort().join(",");
    return image(gif).id(`${a.status}-${set}-${a.address}`).size(size).flex_none();
  }

  // Every agent but the focused one, one line each: status and context; a click focuses it.
  others(t, list) {
    return box(t).gap(2).child(div().pb(4).text_size(13).font_semibold().text_color(t.muted).child("Others"))
      .children(list.map((a) => {
        const pct = this.status[a.address]?.pct, named = !/^\d+$/.test(a.tab_name ?? "");
        return h_flex().id(`other-${a.address}`).gap(8).px(6).py(4).items_center().rounded(8).cursor_pointer()
          .hover((s) => s.bg(t.hover)).on_click(() => run("pane.focus", { pane: a.pane }))
          .child(this.pic(t, a, 22))
          .child(div().flex_1().min_w(0).truncate().child(named ? a.tab_name : a.space_name))
          .when(pct != null, (el) => el.child(div().text_size(12).text_color(level(t, pct, 80) ?? t.dim).child(`${pct}%`)))
          .child(div().size(7).flex_none().rounded_full().bg(t[a.status] ?? t.dim));
      }));
  }

  card(t, a) {
    const w = this.work[a.address];
    const open = a.address === this.openAddr;
    const tasks = (w?.tasks ?? []).filter((k) => open || k.status === "running");
    const bot = bots().find((b) => b.name === a.tab_name);
    const pic = this.pic(t, a, 40);
    const acc = this.accountOf(w), st = this.status[a.address], named = !/^\d+$/.test(a.tab_name ?? "");
    // The open card shows context as a bar; closed ones as a badge.
    const ctx = st?.pct != null && !open;
    // Not while it's working (stopping it would cut the turn short) or while a move is pending.
    const move = this.moves[a.address];
    const others = w?.account?.session && a.status !== "working" && !move ? this.accounts.filter((x) => x.loggedIn && x !== acc) : [];
    return box(t).id(`card-${a.address}`).border_color(open ? t.accent : t.border)
      .child(h_flex().id(`head-${a.address}`).gap(12).items_center().cursor_pointer()
        .on_click(() => run("pane.focus", { pane: a.pane }))
        // A bot with a picture shows it wide, as in the Bots list; others get the 32 px tile.
        .when(Boolean(bot?.image), (el) => el.child(image(bot.image).w(96).h(66).rounded(8).flex_none()))
        .when(Boolean(pic) && !bot?.image, (el) => el.child(div().size(44).flex().flex_none().items_center().justify_center().rounded(10).bg(t.raised).child(pic)))
        .child(v_flex().flex_1().min_w(0)
          // An automatic tab number says nothing: then the space is the title.
          .child(div().truncate().text_size(14).font_semibold().child(named ? a.tab_name : a.space_name))
          .when(named, (v) => v.child(div().truncate().text_size(12).text_color(t.muted).child(a.space_name))))
        .child(this.statusBadge(t, a.status)))
      .when(Boolean(acc) || ctx, (el) => el.child(h_flex().flex_wrap().gap(6)
        .when(Boolean(acc), (r) => r.child(div().id(`acc-of-${a.address}`).max_w(220).tooltip(`Account: ${acc.email ?? acc.name}`)
          .child(badge(t, acc.email ?? acc.name).truncate())))
        .when(ctx, (r) => r.child(div().id(`ctx-${a.address}`).tooltip(`Context ${tokens(st.used)} tokens · ${st.pct}% toward auto-compact`)
          .child(badge(t, `${st.pct}% context`, level(t, st.pct, 80)))))))
      .when(Boolean(w?.prompt), (el) => el.child(div().text_color(t.muted).when(!open, (d) => d.truncate()).child(w.prompt.text)))
      .when(!w && open, (el) => el.child(banner(t, t.accent, "Nothing logged yet: the herdr-work hook reports Claude Code agents started after it was installed.")))
      .when(Boolean(w), (el) => el
        .children([
          this.skills(t, w, open),
          open && st?.pct != null
            // Claude's % counts toward auto-compact (not the whole window), so the two aren't shown as a ratio.
            ? this.meter(t, `Context · ${tokens(st.used)} tokens`, `${st.pct}%`, st.pct, 80, "toward auto-compact") : null,
          open ? this.installed(t, a, w) : null,
          this.section(t, open ? "Sub-agents" : "Working on", tasks.map((k) => this.task(t, k, open))),
          open ? this.section(t, "Todos", w.todos.map((x) => h_flex().gap(8).items_center()
            .child(ico(TODO[x.status] ?? "square", 14, x.status === "completed" ? t.done : x.status === "in_progress" ? t.working : t.dim))
            .child(div().flex_1().min_w(0).truncate().text_color(x.status === "completed" ? t.dim : t.foreground).child(x.text)))) : null,
          open ? this.section(t, "Messages", w.messages.map((m) => this.message(t, m))) : null,
          open ? this.files(t, a, w) : null,
        ].filter(Boolean))
        // Polaris card footer: actions right-aligned, one primary.
        .when(open, (el) => el.child(h_flex().flex_wrap().justify_end().gap(8).pt(12).border_t(1).border_color(t.border)
          .children(others.map((x) => button(t, `move-${a.address}-${x.name}`, `Continue on ${x.email ?? x.name}`, (cx) => this.moveTo(a, w, x, cx),
            "Resume this conversation on that account in a new tab; this one stops once it has resumed there")))
          .when(Boolean(w.prompt), (r) => r.child(button(t, `bot-${a.address}`, "Save as bot", () => this.saveAsBot(a, w), "Rerun this task later from the Bots list")))
          .child(button(t, `handoff-${a.address}`, "Handoff", () => hc(["send", a.address, "/handoff"]).catch(() => null),
            "Send /handoff: the agent writes a handoff document for a fresh session", "primary"))))
        .when(Boolean(move), (el) => el.child(banner(t, move.failed ? t.blocked : t.accent, move.failed
          ? `Didn't see it resume on ${move.to} within 2 minutes, so this agent is still running. Check the new tab.`
          : `Moving to ${move.to}… this agent stops once the conversation has resumed there.`))));
  }

  // Collapsed by default: a long list of files pushed everything else off the card.
  files(t, a, w) {
    if (!w.files.length) return null;
    return part(t).child(this.disclosure(t, `files-${a.address}`, "Files changed", w.files.length, this.showFiles, a.address))
      .when(this.showFiles.has(a.address), (el) => el
        .child(v_flex().gap(2).children(w.files.map((f) => this.file(t, a, f))))
        .child(h_flex().child(button(t, `diff-${a.address}`, "Review all changes", () => {
          run("pane.focus", { pane: a.pane });
          run("layout.show", { id: "panel" });
          run("layout.select", { stack: "panel-body", child: "changes" });
        }, "Open the git diff in the Changes panel", "plain"))));
  }

  botList(t) {
    const list = bots();
    return box(t)
      .child(h_flex().gap(4).items_center()
        .child(div().flex_1().min_w(0).child(this.disclosure(t, "fold-bots", "Bots", list.length, this.openSections, "bots")))
        .when(this.openSections.has("bots"), (el) => el.child(button(t, "bot-new", "New bot", () => editBot(null), "A saved task you can rerun", "plain"))))
      .children((this.openSections.has("bots") ? list : []).map((b) => h_flex().id(`bot-${b.id}`).gap(12).px(8).py(6).items_center().rounded(8).cursor_pointer()
        .hover((s) => s.bg(t.hover)).tooltip(b.prompt || "No task yet").on_click(() => editBot(b))
        // A picture shows wide (~3:2, gpui-kit has no object-fit, so others stretch); pixel logos stay 28.
        .child(b.image ? image(b.image).w(96).h(66).rounded(8).flex_none() : face(b, 28))
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(div().truncate().font_medium().child(b.name))
          .child(div().truncate().text_size(12).text_color(t.dim).child((b.prompt || "No task yet").split("\n")[0]))
          // Beside a wide picture, Run goes under the name so the name keeps its room.
          .when(Boolean(b.image), (el) => el.child(h_flex().pt(4).child(this.runButton(t, b)))))
        .when(!b.image, (el) => el.child(this.runButton(t, b)))))
      .when(!list.length && this.openSections.has("bots"), (el) => el.child(div().text_size(12).text_color(t.dim).child("No bots yet. Use “Save as bot” on an agent's card, or New bot.")));
  }

  runButton(t, b) { return button(t, `run-${b.id}`, "Run", () => askRun(b), "Fill in its parameters, review, then run"); }

  render(cx) {
    if (this.editor) return this.editor.render(cx);
    const t = theme();
    const list = agents().filter((a) => !a.address.includes("/"));
    // The focused agent's card is the open one, and stays open while you review its files elsewhere.
    this.openAddr = list.find((a) => a.focused)?.address ?? this.openAddr;
    list.sort((x, y) => Number(y.address === this.openAddr) - Number(x.address === this.openAddr));
    const usage = this.accounts.find((acc) => acc.current)?.usage?.five_hour;
    const fiveHour = windowText(usage), pct = usage?.used_percentage ?? 0;
    return v_flex().id("agent-work").size_full().min_h(0).rounded(12).overflow_hidden().bg(t.canvas)
      .text_color(t.foreground).text_size(13)
      .child(h_flex().h(52).flex_none().px(16).gap(8).items_center().bg(t.surface).border_b(1).border_color(t.border)
        .child(div().text_size(15).font_semibold().child("Agent work"))
        .child(badge(t, `${list.length} agent${list.length === 1 ? "" : "s"}`))
        .child(div().flex_1())
        .when(fiveHour !== "—", (el) => el.child(div().id("aw-5h").tooltip(`Current account's 5-hour usage · ${fiveHour}`)
          .child(badge(t, `5h ${Math.round(pct)}%`, level(t, pct))))))
      .child(v_flex().id("aw-list").flex_1().min_h(0).p(12).gap(12).overflow_y_scrollbar()
        .when(list.length > 0, (el) => el.child(this.card(t, list[0])))
        .when(list.length > 1, (el) => el.child(this.others(t, list.slice(1))))
        .child(this.botList(t))
        .child(this.accountList(t))
        .when(!list.length, (el) => el.child(h_flex().justify_center().py(24).text_color(t.dim).child("No agents running."))));
  }
}
