// Bots: a saved task you start again in a new tab, each with an 8-bit logo. Stored in shared("bots").
import { div, image } from "gpui-kit";
import { v_flex, h_flex, Input, InputState, Textarea, TextareaState } from "gpui-base";
import { shared, setShared, openOverlay, closeOverlay, pickFolder, pickFiles, run, exec, appHome, theme } from "herdr";
import { sprite, PALETTE, SIZE } from "./pixel.js";
import { PRESETS } from "./presets.js";
import { box, part, heading, button, ico } from "./polaris.js";
import { fields, fill } from "./fold.js";

export const bots = () => shared("bots") ?? [];

export function logo(pixels, size) {
  const cell = size / SIZE;
  const rows = (pixels?.length === SIZE * SIZE ? pixels : sprite("")).match(/.{16}/g);
  return v_flex().w(size).h(size).flex_none().children(rows.map((row) =>
    h_flex().h(cell).children([...row].map((ch) => div().w(cell).h(cell).when(ch !== ".", (d) => d.bg(PALETTE[+ch]))))));
}

// A bot's picture: its image (GIF, PNG…) when it has one, else its pixel logo.
export const face = (b, size) => (b?.image ? image(b.image).size(size).rounded(size / 4).flex_none() : logo(b?.pixels, size));

// Claude on the current account (or `--account <name>`), through accounts.mjs.
export const launch = (...args) => ["node", `${appHome()}/mods/agent-work/accounts.mjs`, "run", ...args];

// A new Claude Code agent in its own tab, named after the bot (its card shows the bot's logo).
export function runBot(b, prompt = b.prompt) {
  const task = [prompt, b.skills && `(Use these skills: ${b.skills}.)`].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  run("tab.new", { name: b.name, argv: launch(), ...(b.folder ? { folder: b.folder } : {}), ...(task ? { task } : {}) });
}

// Run asks first: its {parameters}, a review of the task, extra instructions, then Confirm & run.
export function askRun(b) {
  openOverlay({ mod: "agent-work", kind: "dialog", width: 560, height: 380 + 76 * fields(b.prompt).length, props: { run: b.id } });
}

// bot: an id to edit, or null with a draft ({name, prompt, folder, skills}) to make one.
export function editBot(bot, draft = {}) {
  openOverlay({ mod: "agent-work", kind: "dialog", width: 680, height: 660, props: { bot: bot?.id ?? null, draft } });
}

export class BotEditor {
  constructor(p) {
    const b = bots().find((x) => x.id === p.bot) ?? p.draft ?? {};
    this.p = p;
    this.id = p.bot ?? null;
    this.name = InputState.new({ value: b.name ?? "", placeholder: "Bot name" });
    this.prompt = TextareaState.new({ value: b.prompt ?? "", placeholder: "What should it do each time it runs?", rows: 4 });
    this.folder = InputState.new({ value: b.folder ?? "", placeholder: "Empty: the current space's folder" });
    this.skills = InputState.new({ value: b.skills ?? "", placeholder: "Optional, comma separated" });
    this.pixels = b.pixels ?? sprite(b.name || String(Date.now()));
    this.image = b.image ?? null;
    this.ink = "1";
  }

  paint(i, cx) {
    if (this.pixels[i] === this.ink) return;
    this.pixels = this.pixels.slice(0, i) + this.ink + this.pixels.slice(i + 1);
    cx.notify();
  }

  // A dropped image becomes the logo (img2sprite.mjs runs in node: mods have no image decoder).
  importImage(path, cx) {
    if (!path) return;
    this.note = "Converting…";
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await exec("node", [`${appHome()}/mods/agent-work/img2sprite.mjs`, path]).catch((e) => ({ code: 1, stdout: "", stderr: String(e) }));
      if (r.code === 0 && r.stdout.length === SIZE * SIZE) { this.pixels = r.stdout; this.note = null; }
      else this.note = `Can't use that image: ${r.stderr.trim().split("\n").pop() || "unknown error"}`;
      cx.notify();
    });
  }

  // Copies a picked or dropped image into ~/.config/herdr-app/bot-images (images load from herdr's folder only).
  // Not under mods/: any file saved there hot-reloads the mod, which would reset this open editor.
  // ponytail: a replaced image's old file stays in bot-images; delete by hand if it matters.
  useImage(path, cx) {
    if (!path) return;
    const name = `bot-images/${Date.now().toString(36)}${/\.[a-z0-9]+$/i.exec(path)?.[0] ?? ""}`;
    const copy = "const f=require('fs'),p=require('path');f.mkdirSync(p.dirname(process.argv[2]),{recursive:true});f.copyFileSync(process.argv[1],process.argv[2])";
    cx.spawn(async (cx) => {
      const r = await exec("node", ["-e", copy, path, `${appHome()}/${name}`]).catch((e) => ({ code: 1, stderr: String(e) }));
      if (r.code === 0) { this.image = name; this.note = null; }
      else this.note = `Can't use that image: ${String(r.stderr).trim().split("\n").pop() || "unknown error"}`;
      cx.notify();
    });
  }

  save() {
    const old = bots().find((x) => x.id === this.id) ?? {};
    const bot = { ...old, id: this.id ?? `b${Date.now().toString(36)}`, name: this.name.value().trim() || "Bot", prompt: this.prompt.value().trim(),
      folder: this.folder.value().trim(), skills: this.skills.value().trim(), pixels: this.pixels, image: this.image };
    const list = bots();
    setShared("bots", list.some((x) => x.id === bot.id) ? list.map((x) => (x.id === bot.id ? bot : x)) : [...list, bot]);
    closeOverlay(this.p.overlay);
  }

  render(_cx) {
    const t = theme(), cell = 14;
    // Polaris text field: label above a bordered input.
    const field = (label, el) => v_flex().gap(4).child(div().text_size(13).font_medium().child(label))
      .child(div().w_full().px(10).py(6).rounded(8).border_1().border_color(t.input).bg(t.background).child(el));
    const label = (text) => div().text_size(13).font_medium().child(text);
    const grid = v_flex().id("grid").flex_none().rounded(4).overflow_hidden().border_1().border_color(t.border).bg(t.raised)
      .on_drop((e, cx) => (/\.gif$/i.test(e.paths?.[0] ?? "") ? this.useImage : this.importImage).call(this, e.paths?.[0], cx))
      .children(Array.from({ length: SIZE }, (_, y) => h_flex().children(Array.from({ length: SIZE }, (_, x) => {
        const i = y * SIZE + x, ch = this.pixels[i];
        return div().id(`px-${i}`).w(cell).h(cell).when(ch !== ".", (d) => d.bg(PALETTE[+ch]))
          .on_mouse_down("left", (_e, cx) => { this.painting = true; this.paint(i, cx); })
          .on_hover((on, cx) => { if (on && this.painting) this.paint(i, cx); });
      }))));
    const inks = [...PALETTE.map((c, k) => [String(k), c]), [".", null]];
    return v_flex().id("bot-editor").size_full().bg(t.popover).text_color(t.foreground).text_size(13)
      .on_mouse_up("left", () => { this.painting = false; })
      .child(h_flex().flex_none().px(20).py(14).border_b(1).border_color(t.border)
        .child(div().font_semibold().text_size(16).child(this.id ? "Edit bot" : "New bot")))
      .child(h_flex().id("bot-body").flex_1().min_h(0).p(20).gap(20).items_start().overflow_y_scrollbar()
        // The logo, as a Polaris card.
        .child(box(t).w(258).p(12).gap(10)
          .child(h_flex().gap(8).items_center().child(face(this, 28)).child(heading("Logo")))
          .child(this.image ? image(this.image).size(226).rounded(8) : grid)
          .child(h_flex().gap(8)
            .child(button(t, "use-image", "Use image…", (cx) => cx.spawn(async (cx) => {
              const [f] = (await pickFiles({ prompt: "Use as the bot's picture (GIF, PNG, JPEG)" })) ?? [];
              this.useImage(f, cx);
            }), "A picture instead of pixels; a GIF plays"))
            .when(Boolean(this.image), (el) => el.child(button(t, "no-image", "Use pixels", (cx) => { this.image = null; cx.notify(); }))))
          .when(!this.image, (el) => el.child(h_flex().gap(4).children(inks.map(([ch, c]) => div().id(`ink-${ch}`).size(22).rounded_full().cursor_pointer().border_2()
            .border_color(this.ink === ch ? t.accent : t.border).flex().items_center().justify_center().text_size(11).text_color(t.dim)
            .when(Boolean(c), (d) => d.bg(c)).when(!c, (d) => d.child("×"))
            .on_click((_e, cx) => { this.ink = ch; cx.notify(); }))))
          .child(h_flex().gap(8)
            .child(button(t, "shuffle", "New sprite", (cx) => { this.pixels = sprite(this.name.value() + Math.random()); cx.notify(); }))
            .child(button(t, "clear", "Clear", (cx) => { this.pixels = ".".repeat(SIZE * SIZE); cx.notify(); })))
          .child(part(t).child(label("Monsters")).child(h_flex().flex_wrap().gap(4).children(Object.entries(PRESETS).map(([name, p]) =>
            div().id(`preset-${name}`).p(2).rounded(8).cursor_pointer().border_1().border_color(this.pixels === p ? t.accent : t.border)
              .hover((s) => s.bg(t.hover)).tooltip(name)
              .on_click((_e, cx) => { this.pixels = p; cx.notify(); })
              .child(logo(p, 28)))))))
          .child(div().text_size(12).text_color(this.note?.startsWith("Can't") ? t.blocked : t.dim)
            .child(this.note ?? (this.image ? "Shown in the bot list and on its agents' cards" : "Pick a monster, paint, or drop a PNG or GIF on the grid"))))
        .child(v_flex().flex_1().min_w(0).gap(16)
          .child(field("Name", Input.new(this.name).w_full()))
          .child(field("Task", Textarea.new(this.prompt).w_full()))
          .child(v_flex().gap(4).child(label("Folder")).child(h_flex().gap(8).items_center()
            .child(div().flex_1().min_w(0).px(10).py(6).rounded(8).border_1().border_color(t.input).bg(t.background).child(Input.new(this.folder).w_full()))
            .child(button(t, "pick", "Pick…", (cx) => cx.spawn(async (cx) => {
              const f = await pickFolder({ prompt: "Use folder" });
              if (f) { this.folder.set_value(f); cx.notify(); }
            })))))
          .child(field("Skills", Input.new(this.skills).w_full()))))
      // Polaris modal footer: destructive on the left, Cancel and the primary action on the right.
      .child(h_flex().flex_none().px(20).py(12).gap(8).border_t(1).border_color(t.border)
        .when(Boolean(this.id), (el) => el.child(button(t, "delete", "Delete", () => {
          setShared("bots", bots().filter((x) => x.id !== this.id));
          closeOverlay(this.p.overlay);
        }, "Delete this bot", "critical")))
        .child(div().flex_1())
        .child(button(t, "cancel", "Cancel", () => closeOverlay(this.p.overlay)))
        .child(button(t, "save", "Save", () => this.save(), null, "primary")));
  }
}

// What the options add to the task.
const OPTS = {
  recheck: ["Recheck the results before reporting", "Before you report, recheck every result against the source and fix anything wrong."],
  confirm: ["Ask me to confirm before changing anything", "Before you change anything (files, sheets, messages), show me exactly what you will do and wait for my OK."],
};
const month = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };

export class RunDialog {
  constructor(p) {
    this.p = p;
    this.bot = bots().find((x) => x.id === p.run) ?? {};
    const last = this.bot.last ?? {};
    // ponytail: a field named like batch/month starts at this month; the rest at the last run's value.
    this.inputs = fields(this.bot.prompt).map((k) => {
      const s = InputState.new({ value: /batch|month/i.test(k) ? month() : last[k] ?? "", placeholder: k });
      s.on("change", (_e, cx) => cx.notify());
      return [k, s];
    });
    this.opts = { recheck: Boolean(last.recheck), confirm: Boolean(last.confirm) };
  }

  vals() { return Object.fromEntries(this.inputs.map(([k, s]) => [k, s.value().trim()])); }

  task() {
    return [fill(this.bot.prompt, this.vals()), ...Object.keys(OPTS).filter((k) => this.opts[k]).map((k) => OPTS[k][1])].join(" ");
  }

  go() {
    setShared("bots", bots().map((x) => (x.id === this.bot.id ? { ...x, last: { ...this.vals(), ...this.opts } } : x)));
    runBot(this.bot, this.task());
    closeOverlay(this.p.overlay);
  }

  render(_cx) {
    const t = theme();
    const field = ([k, s]) => v_flex().gap(4).child(div().text_size(13).font_medium().child(k))
      .child(div().w_full().px(10).py(6).rounded(8).border_1().border_color(t.input).bg(t.background).child(Input.new(s).w_full()));
    const opt = (k) => h_flex().id(`opt-${k}`).gap(8).items_center().cursor_pointer()
      .on_click((_e, cx) => { this.opts[k] = !this.opts[k]; cx.notify(); })
      .child(ico(this.opts[k] ? "circle-check" : "square", 16, this.opts[k] ? t.accent : t.dim)).child(OPTS[k][0]);
    return v_flex().id("run-bot").size_full().bg(t.popover).text_color(t.foreground).text_size(13)
      .child(h_flex().flex_none().px(20).py(14).gap(10).items_center().border_b(1).border_color(t.border)
        .child(face(this.bot, 28)).child(div().font_semibold().text_size(16).child(`Run ${this.bot.name ?? "bot"}`)))
      .child(v_flex().id("run-body").flex_1().min_h(0).p(20).gap(16).overflow_y_scrollbar()
        .children(this.inputs.map(field))
        .child(v_flex().gap(6).child(div().text_size(13).font_medium().child("Review"))
          .child(div().p(12).rounded(8).border_1().border_color(t.border).bg(t.raised).text_size(12).child(this.task() || "No task yet")))
        .child(v_flex().gap(8).children(Object.keys(OPTS).map(opt))))
      .child(h_flex().flex_none().px(20).py(12).gap(8).border_t(1).border_color(t.border)
        .child(div().flex_1())
        .child(button(t, "cancel", "Cancel", () => closeOverlay(this.p.overlay)))
        .child(button(t, "go", "Confirm & run", () => this.go(), null, "primary")));
  }
}
