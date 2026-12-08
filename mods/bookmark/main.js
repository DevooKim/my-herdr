// Bookmarked folders in the side panel: click opens a new space there, drag reorders,
// double-click renames, right-click opens the item menu.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { run, theme, shared, setShared, focused, spaces, pickFolder, props, openOverlay, closeOverlay, nextCommand, layout } from "herdr";


// 팝업 테두리 굵기는 지금 layout에서 선택된 pane의 강조 테두리(pane focus) 굵기를 따른다.
function focusWidth() {
  const style = (n) => n && (n.content?.pane ?? (n.children ?? []).map(style).find(Boolean));
  return style(layout())?.focus?.width ?? 2;
}

// 헤더는 my-pane과 같게 테마 background 색의 불투명도만 이 비율로 줄인다.
const HEADER_OPACITY = 0.1;

// "#rrggbb" 또는 "#rrggbbaa"의 알파에 factor를 곱한다. 다른 표기는 그대로 둔다.
function fade(color, factor) {
  const m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(color ?? "");
  if (!m) return color;
  const alpha = Math.round((m[2] ? parseInt(m[2], 16) : 255) * factor);
  return `#${m[1]}${alpha.toString(16).padStart(2, "0")}`;
}

const KEY = "bookmark.items";
// The panel copy watches this to start an inline rename asked for from the menu popup.
const EDIT_KEY = "bookmark.editing";


// machine: null is this computer. space.new from a click otherwise follows the
// focused space's machine, so every bookmark carries its own.
const items = () => {
  const v = shared(KEY);
  return Array.isArray(v) ? v.filter((b) => b && typeof b.path === "string") : [];
};
const save = (list) => setShared(KEY, list);

const keyOf = (b) => `${b.machine ?? ""}:${b.path}`;
const basename = (p) => p.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || p;
const titleOf = (b) => b.name || basename(b.path);

function add(path, machine) {
  if (!path) return;
  const list = items();
  const b = { path, machine: machine ?? null, name: basename(path) };
  if (list.some((x) => keyOf(x) === keyOf(b))) return;
  save([...list, b]);
}

const remove = (key) => save(items().filter((x) => keyOf(x) !== key));

function rename(key, name) {
  save(items().map((x) => (keyOf(x) === key ? { ...x, name: name.trim() || basename(x.path) } : x)));
}

function move(key, to) {
  const list = items();
  const from = list.findIndex((x) => keyOf(x) === key);
  if (from < 0 || to < 0 || to >= list.length || from === to) return;
  const [b] = list.splice(from, 1);
  list.splice(to, 0, b);
  save(list);
}

const open = (b) => run("space.new", { name: titleOf(b), folder: b.path, machine: b.machine ?? "" });

export default class Bookmarks extends View {
  init(_props, cx) {
    if (props()?.menu) return;
    this.fh = cx.focus_handle();
    // pane.go and panel clicks hand this panel the keyboard; its border shows it.
    cx.spawn(async (cx) => {
      for (;;) {
        if (await nextCommand() === "focus") this.focusPanel(cx);
      }
    });
    this.pressed = null;
    this.over = null;
    this.editing = null;
  }

  // ---- item menu popup ----

  menu(t) {
    const p = props();
    const key = p.menu;
    const list = items();
    const i = list.findIndex((x) => keyOf(x) === key);
    const done = () => closeOverlay(p.overlay);
    const entries = [
      ["Open as new space", () => i >= 0 && open(list[i])],
      ["Rename", () => setShared(EDIT_KEY, key)],
      ...(i > 0 ? [["Move up", () => move(key, i - 1)]] : []),
      ...(i >= 0 && i < list.length - 1 ? [["Move down", () => move(key, i + 1)]] : []),
      ["Remove", () => remove(key), true],
    ];
    return v_flex().size_full().p(5).rounded(8).border(focusWidth()).border_color(t.accent).shadow_lg().overflow_hidden().bg(t.popover).text_size(12.8).text_color(t.foreground).children(
      entries.map(([label, action, danger], n) =>
        v_flex()
          .when(Boolean(danger), (el) => el.child(div().mx(7).my(4).h(1).bg(t.border)))
          .child(
            h_flex()
              .id(`bm-menu-${n}`)
              .h(31)
              .px(9)
              .items_center()
              .rounded(6)
              .cursor_pointer()
              .when(Boolean(danger), (el) => el.text_color(t.blocked))
              .hover((s) => s.bg(t.hover))
              .on_click(() => {
                done();
                action();
              })
              .child(label),
          ),
      ),
    );
  }

  // ---- sidebar ----

  startEdit(b, cx) {
    const value = titleOf(b);
    this.editing = keyOf(b);
    this.input = InputState.new({ value });
    this.input.set_selected_range({ start: 0, end: value.length });
    this.inputFocused = false;
    this.input.on("submit", (_e, cx) => this.finishEdit(true, cx));
    this.input.on("focus", () => { this.inputFocused = true; });
    this.input.on("blur", (_e, cx) => { if (this.inputFocused) this.finishEdit(true, cx); });
    cx.notify();
    // The Input element exists only after the next render.
    cx.timer.after(30, () => this.input?.focus());
  }

  finishEdit(commit, cx) {
    if (!this.editing) return;
    const key = this.editing;
    this.editing = null;
    if (commit) rename(key, this.input.value());
    this.input = null;
    cx.notify();
  }

  addFocused() {
    const f = focused();
    if (!f?.cwd) return;
    add(f.cwd, spaces().find((s) => s.id === f.space)?.machine ?? null);
  }

  addPicked(cx) {
    cx.spawn(async () => {
      const dir = await pickFolder({ prompt: "Bookmark a folder" });
      if (dir) add(dir, null);
    });
  }

  headerButton(id, icon, tip, onClick, t) {
    return div()
      .id(id)
      .size(26)
      .flex_none()
      .flex()
      .items_center()
      .justify_center()
      .rounded(6)
      .text_color(t.dim)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => onClick(cx))
      .tooltip(tip)
      .child(svg(`mods/workspace-chrome/${icon}.svg`).size(14));
  }

  tile(t) {
    return h_flex()
      .size(18)
      .flex_none()
      .rounded(5)
      .bg(t.raised)
      .items_center()
      .justify_center()
      .text_color(t.muted)
      .child(svg("mods/workspace-chrome/folder.svg").size(11));
  }

  row(b, i, list, t) {
    const key = keyOf(b);
    const fromIndex = this.pressed === null ? -1 : list.findIndex((x) => keyOf(x) === this.pressed);
    if (this.editing === key && this.input) {
      return h_flex()
        .id(`bm-${i}`)
        .h(32)
        .px(8)
        .gap(9)
        .flex_none()
        .items_center()
        .rounded(8)
        .bg(t.selected)
        .on_key_down((e, cx) => {
          if (e.key === "escape") {
            cx.stop_propagation();
            this.finishEdit(false, cx);
          }
        })
        .child(this.tile(t))
        .child(Input.new(this.input).flex_1().h(24).px(6).rounded(5).border_1().border_color(t.accent).bg(t.background).text_size(13).text_color(t.foreground));
    }
    return h_flex()
      .relative()
      .id(`bm-${i}`)
      .h(32)
      .px(8)
      .gap(9)
      .flex_none()
      .items_center()
      .rounded(8)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .tooltip(b.machine ? `${b.machine}:${b.path}` : b.path)
      .when(this.pressed === key && this.over !== key, (el) => el.opacity(0.5))
      .when(this.pressed !== null && this.over === key && this.pressed !== key, (el) =>
        el.child(
          div()
            .absolute()
            .left(0)
            .right(0)
            .h(2)
            .bg(t.accent)
            .when(fromIndex < i, (line) => line.bottom(0))
            .when(fromIndex > i, (line) => line.top(0)),
        ),
      )
      .on_mouse_down("left", (e, cx) => {
        if (e.click_count >= 2) {
          this.clickSeq = (this.clickSeq ?? 0) + 1;
          this.pressed = null;
          this.over = null;
          this.startEdit(b, cx);
          return;
        }
        this.pressed = key;
        this.over = key;
      })
      .on_mouse_move((_e, cx) => {
        if (this.pressed !== null && this.over !== key) {
          this.over = key;
          cx.notify();
        }
      })
      .on_mouse_up("left", (e, cx) => {
        const from = this.pressed;
        this.pressed = null;
        this.over = null;
        if (from !== null && from !== key) move(from, i);
        else if (from === key && e.click_count < 2) {
          const seq = (this.clickSeq = (this.clickSeq ?? 0) + 1);
          cx.timer.after(250, () => { if (this.clickSeq === seq) open(b); });
        }
        cx.notify();
      })
      .on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        openOverlay({ mod: "bookmark", kind: "popup", frame: "none", width: 190, height: 190, props: { menu: key } });
      })
      .child(this.tile(t))
      .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(titleOf(b)));
  }


  // Mods get no blur event: while this panel holds the keyboard, check until it leaves.
  focusPanel(cx) {
    this.fh.focus();
    cx.notify();
    this.blurWatch ??= cx.timer.every(150, (cx) => {
      if (this.fh.is_focused()) return;
      this.blurWatch.cancel();
      this.blurWatch = null;
      cx.notify();
    });
  }

  render(cx) {
    const t = theme();
    if (props()?.menu) return this.menu(t);
    const asked = shared(EDIT_KEY);
    if (asked) {
      setShared(EDIT_KEY, null);
      cx.timer.after(0, (cx) => {
        const b = items().find((x) => keyOf(x) === asked);
        if (b) this.startEdit(b, cx);
      });
    }
    const list = items();
    return v_flex()
      .id("bookmarks")
      .size_full()
      .min_h(0)
      .rounded(10)
      .overflow_hidden()
      .border_2()
      .border_color(this.fh?.is_focused() ? t.accent : t.border)
      .when(Boolean(this.fh), (el) => el.track_focus(this.fh)
        .on_mouse_down("left", (_e, cx) => { if (!(this.editing)) this.focusPanel(cx); })
        .on_key_down((e, cx) => { if (e.key === "escape") { cx.stop_propagation(); run("pane.go", { direction: "left" }); } }))
      .text_color(t.foreground)
      .text_size(13)
      .child(
        h_flex()
          .h(30)
          .flex_none()
          .bg(fade(t.background, HEADER_OPACITY))
          .pl(14)
          .pr(8)
          .gap(8)
          .items_center()
          .border_b(2)
          .border_color(t.border)
          .child(div().flex_1().font_semibold().child("Bookmarks"))
          .child(this.headerButton("bm-add-cwd", "plus", "Bookmark the focused folder", () => this.addFocused(), t))
          .child(this.headerButton("bm-add-pick", "folder-plus", "Bookmark a folder…", (cx) => this.addPicked(cx), t)),
      )
      .when(list.length === 0, (el) =>
        el.child(div().p(14).text_size(12).text_color(t.dim).child("No bookmarks yet. + adds the focused folder; the folder button picks one.")),
      )
      .child(
        v_flex()
          .id("bm-list")
          .flex_1()
          .min_h(0)
          .p(6)
          .overflow_y_scrollbar()
          .on_mouse_up("left", (_e, cx) => {
            this.pressed = null;
            this.over = null;
            cx.notify();
          })
          .children(list.map((b, i) => this.row(b, i, list, t))),
      );
  }
}
