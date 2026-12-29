// Shopify Polaris look (cards, badges, banners, buttons, progress tones) in herdr's theme colors,
// so light and dark themes both work. Shared by the panel and the bot editor.
import { div, svg } from "gpui-kit";
import { v_flex } from "gpui-base";

export const ico = (name, size, color) => svg(`mods/workspace-chrome/${name}.svg`).size(size).flex_none().text_color(color);
export const spinner = (t, size) => ico("spinner", size, t.working).spin(900);
// Borderless: the edge matches the card, so only the open card's accent edge shows.
export const box = (t) => v_flex().flex_none().p(16).gap(12).rounded(12).border_1().border_color(t.background).bg(t.background).shadow_xs();
// A card section: divider above, then its content.
export const part = (t) => v_flex().gap(8).pt(12).border_t(1).border_color(t.border);
export const heading = (label) => div().flex_1().min_w(0).truncate().text_size(14).font_semibold().child(label);
// Badge: a pill tinted by `tone`, grey without one.
export const badge = (t, label, tone) => div().flex_none().px(8).py(2).rounded_full().text_size(12).font_medium()
  .bg(tone ? `${tone}26` : t.raised).text_color(tone ?? t.muted).child(label);
export const banner = (t, tone, text) => div().px(12).py(8).rounded(8).border_1().border_color(`${tone}66`).bg(`${tone}1a`).text_size(12).child(text);
// Critical near the limit, attention on the way there, plain below.
export const level = (t, p, hi = 90) => (p >= hi ? t.blocked : p >= hi - 20 ? t.working : null);

// Buttons: secondary (outlined, default), primary (solid ink), critical (red outline), plain (link-like).
export function button(t, id, label, onClick, tip, kind = "secondary") {
  const el = div().id(id).h(28).px(kind === "plain" ? 6 : 12).flex().flex_none().items_center().justify_center().rounded(8)
    .text_size(12).font_medium().cursor_pointer()
    .when(Boolean(tip), (e) => e.tooltip(tip))
    .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); }).child(label);
  if (kind === "primary") return el.bg(t.solid).text_color(t.solid_foreground).shadow_xs().hover((s) => s.opacity(0.85));
  if (kind === "plain") return el.text_color(t.accent).hover((s) => s.underline());
  if (kind === "critical") return el.border_1().border_color(`${t.blocked}66`).text_color(t.blocked).hover((s) => s.bg(`${t.blocked}1a`));
  return el.bg(t.background).border_1().border_color(t.input).shadow_xs().hover((s) => s.bg(t.hover));
}
