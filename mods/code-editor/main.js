// A file an agent edited, open to review and change: pane.split { mod: "code-editor", props: { file } }.
// Diff shows `git diff HEAD` for the file. Save (ctrl-s) refuses if the file changed on disk since
// it was loaded, so it never overwrites the agent's newer work; Reload takes the disk version.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState } from "gpui-base";
import { props, readTextFile, writeTextFile, watchFolder, exec, theme, settings } from "herdr";

const LANG = { ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", toml: "yaml", jsonc: "json", svelte: "html", vue: "html" };
const parent = (f) => f.replace(/[\\/][^\\/]*$/, "");
const base = (f) => f.split(/[\\/]/).pop();

function editor(language, value, readonly) {
  const t = theme();
  return EditorState.new({ language, value, readonly, font_family: settings().font_family, font_size: 12.5,
    syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6 } });
}

export default class CodeEditor extends View {
  init(_props, cx) {
    const p = props();
    this.file = (typeof p === "string" ? JSON.parse(p) : p)?.file;
    this.disk = null; this.dirty = false; this.note = null;
    this.handle = cx.focus_handle();
    if (!this.file) return;
    this.reload(cx);
    cx.spawn(async (cx) => {
      try { for (;;) { await watchFolder(parent(this.file)); this.reload(cx); } } catch {}
    });
  }

  reload(cx, force = false) {
    cx.spawn(async (cx) => {
      const text = await readTextFile(this.file).catch(() => null);
      if (text === this.disk && this.code && !force) return;
      if (this.dirty && !force) { this.note = "Changed on disk since you started editing. Save won't overwrite it; Reload takes the new version."; cx.notify(); return; }
      this.disk = text; this.dirty = false; this.note = text === null ? "Cannot read this file (missing, binary or over 1 MB)" : null;
      if (text !== null && text.includes("\0")) { this.disk = null; this.note = "Binary file"; }
      if (this.disk !== null) {
        if (this.code) this.code.set_value(this.disk);
        else {
          const ext = this.file.includes(".") ? this.file.split(".").pop() : "txt";
          this.code = editor(LANG[ext] ?? ext, this.disk, false);
          this.code.on("change", (_e, cx) => {
            const dirty = this.code.value() !== this.disk;
            if (dirty !== this.dirty) { this.dirty = dirty; cx.notify(); }
          });
        }
      }
      if (this.diffOn) this.showDiff(cx);
      cx.notify();
    });
  }

  save(cx) {
    if (!this.code || !this.dirty) return;
    const text = this.code.value();
    cx.spawn(async (cx) => {
      try { await writeTextFile(this.file, text, this.disk); this.disk = text; this.dirty = false; this.note = null; }
      catch (e) { this.note = `Not saved: the file changed on disk. Reload first. (${e})`; }
      cx.notify();
    });
  }

  showDiff(cx) {
    cx.spawn(async (cx) => {
      const r = await exec("git", ["--no-optional-locks", "diff", "HEAD", "--no-color", "--", base(this.file)], { cwd: parent(this.file) })
        .catch((e) => ({ code: 1, stdout: "", stderr: String(e) }));
      const text = r.code !== 0 ? r.stderr || "git diff failed" : r.stdout || "No changes against HEAD (unchanged, or a new untracked file).";
      if (this.diff) this.diff.set_value(text); else this.diff = editor("diff", text, true);
      cx.notify();
    });
  }

  button(t, id, label, on, onClick) {
    return div().id(id).h(24).px(9).flex().items_center().rounded(6).text_size(12)
      .bg(on ? t.solid : t.raised).text_color(on ? t.solid_foreground : t.foreground)
      .cursor_pointer().hover((s) => s.opacity(0.85))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => onClick(cx))
      .child(label);
  }

  async close() { this.code?.release(); this.diff?.release(); }

  render(cx) {
    const t = theme();
    if (!this.file) return div().p(12).text_color(t.dim).child("No file given (props.file)");
    const view = this.diffOn ? this.diff : this.code;
    return v_flex().id("code-editor").size_full().min_h(0).bg(t.background).text_color(t.foreground).text_size(13)
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.keystroke === "cmd-s" || e.keystroke === "ctrl-s") { cx.stop_propagation(); this.save(cx); }
      })
      .child(h_flex().h(36).flex_none().px(10).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().flex_none().font_semibold().child(base(this.file)))
        .when(this.dirty, (el) => el.child(div().size(7).rounded(4).bg(t.blocked).flex_none()))
        .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(parent(this.file)))
        .child(this.button(t, "diff", "Diff", this.diffOn, (cx) => {
          this.diffOn = !this.diffOn;
          if (this.diffOn) this.showDiff(cx);
          cx.notify();
        }))
        .child(this.button(t, "reload", "Reload", false, (cx) => this.reload(cx, true)))
        .child(this.button(t, "save", "Save", this.dirty, (cx) => this.save(cx))))
      .when(Boolean(this.note), (el) => el.child(div().px(10).py(4).text_size(11.5).bg(t.blocked + "1f").text_color(t.blocked).child(this.note)))
      .child(view ? Editor.new(view).flex_1().min_h(0) : div().p(12).text_color(t.dim).child(this.note ? "" : "Loading…"));
  }
}
