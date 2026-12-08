// 스니펫을 추가·수정·삭제하고 순서를 바꾸는 dialog. 이름·내용은 저장 버튼을 눌러야 저장되고, 순서와 삭제는 바로 반영된다.
// 순서는 왼쪽 목록의 줄을 끌어 옮기거나 ↑/↓ 버튼으로 바꾼다.

import { div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextareaState, Textarea } from "gpui-base";
import { theme, props, closeOverlay, settings, layout } from "herdr";
import { items, saveItems, newId, labelOf } from "./store.js";


// 팝업 테두리 굵기는 지금 layout에서 선택된 pane의 강조 테두리(pane focus) 굵기를 따른다.
function focusWidth() {
  const style = (n) => n && (n.content?.pane ?? (n.children ?? []).map(style).find(Boolean));
  return style(layout())?.focus?.width ?? 2;
}

export const SETTINGS_WIDTH = 680;
export const SETTINGS_HEIGHT = 460;
// 내용칸은 높이를 직접 줘야 여러 줄로 그려진다. 머리줄·여백·이름칸·라벨·버튼줄을 뺀 높이다.
const TEXT_H = 250;
const DRAG_START_PX = 4;

// 아직 저장하지 않은 새 스니펫을 고른 상태.
const NEW = "new";

const preview = (s) => s.text.replace(/\s*\n\s*/g, " ⏎ ") || " ";

export class SettingsDialog {
  constructor(_cx) {
    this.selected = items()[0]?.id ?? null;
    this.focus = null;
    // 누른 줄과 놓을 자리: { id, startX, startY, active, slot }. slot은 그 번호의 줄 앞이고, 목록 밖이면 null이다.
    this.drag = null;
    this.name = InputState.new({ placeholder: "스니펫 이름" });
    this.text = TextareaState.new({ placeholder: "터미널에 보낼 텍스트" });
    this.name.on("change", (_e, cx) => cx.notify());
    this.text.on("change", (_e, cx) => cx.notify());
    this.name.on("submit", (_e, cx) => { this.save(); cx.notify(); });
    for (const [key, state] of [["name", this.name], ["text", this.text]]) {
      state.on("focus", (_e, cx) => { this.focus = key; cx.notify(); });
      state.on("blur", (_e, cx) => { if (this.focus === key) this.focus = null; cx.notify(); });
    }
    this.load();
  }

  current() {
    return items().find((s) => s.id === this.selected) ?? null;
  }

  load() {
    const s = this.current();
    this.name.set_value(s?.name ?? "");
    this.text.set_value(s?.text ?? "");
  }

  select(id) {
    this.selected = id;
    this.load();
  }

  // Tab은 다음 칸, Shift-Tab은 이전 칸으로 옮기고 끝에서는 반대쪽 끝으로 돌아간다. 내용 칸에 탭 문자는 넣지 않는다.
  tab(e, cx, from) {
    if (e.key !== "tab") return;
    const order = [["name", this.name], ["text", this.text]];
    const i = order.findIndex(([key]) => key === from);
    const by = e.modifiers?.shift ? -1 : 1;
    order[(i + by + order.length) % order.length][1].focus();
    cx.stop_propagation();
  }

  editing() {
    return this.selected === NEW || Boolean(this.current());
  }

  dirty() {
    const name = this.name.value();
    const text = this.text.value();
    if (this.selected === NEW) return Boolean(name.trim() || text.trim());
    const s = this.current();
    return Boolean(s) && (s.name !== name || s.text !== text);
  }

  canSave() {
    return this.dirty() && Boolean(this.text.value().trim());
  }

  save() {
    if (!this.canSave()) return;
    const draft = { name: this.name.value(), text: this.text.value() };
    if (this.selected === NEW) {
      const s = { id: newId(), ...draft };
      saveItems([...items(), s]);
      this.selected = s.id;
      return;
    }
    saveItems(items().map((s) => (s.id === this.selected ? { ...s, ...draft } : s)));
  }

  add() {
    this.select(NEW);
    this.text.focus();
  }

  remove() {
    if (this.selected === NEW) return this.select(items()[0]?.id ?? null);
    const list = items();
    const i = list.findIndex((s) => s.id === this.selected);
    if (i < 0) return;
    const rest = list.filter((_, j) => j !== i);
    saveItems(rest);
    this.select(rest[Math.min(i, rest.length - 1)]?.id ?? null);
  }

  move(by) {
    const list = [...items()];
    const i = list.findIndex((s) => s.id === this.selected);
    const j = i + by;
    if (i < 0 || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    saveItems(list);
  }

  drop(d) {
    const list = [...items()];
    const from = list.findIndex((s) => s.id === d.id);
    if (from < 0 || d.slot === null || d.slot === from || d.slot === from + 1) return;
    const [moved] = list.splice(from, 1);
    list.splice(d.slot > from ? d.slot - 1 : d.slot, 0, moved);
    saveItems(list);
  }

  render() {
    const t = theme();
    const list = items();
    const cur = this.editing();
    const dirty = this.dirty();
    const canSave = this.canSave();
    const index = list.findIndex((s) => s.id === this.selected);
    const mono = typeof settings().font_family === "string" ? settings().font_family : null;
    const close = () => closeOverlay(props().overlay);

    const iconButton = (id, content, onClick, enabled = true) =>
      h_flex().id(id).size(28).flex_none().items_center().justify_center().rounded(6)
        .text_color(enabled ? t.muted : t.dim)
        .when(enabled, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => { onClick(); cx.notify(); }))
        .child(content);

    const header = h_flex().h(46).flex_none().pl(16).pr(10).gap(8).items_center().border_b(2).border_color(t.border)
      .child(div().text_size(14).font_semibold().text_color(t.foreground).child("스니펫"))
      .child(div().text_size(12).text_color(t.dim).child(String(list.length)))
      .child(div().flex_1())
      .child(iconButton("set-close", div().text_size(15).child("✕"), close));

    const drag = this.drag;
    const from = drag ? list.findIndex((s) => s.id === drag.id) : -1;
    const dragging = Boolean(drag?.active && from !== -1 && list.length > 1);
    const dropSlot = dragging && drag.slot !== null && drag.slot !== from && drag.slot !== from + 1 ? drag.slot : null;
    // slot이 undefined이면 놓을 자리는 그대로 두고 끌기 시작 여부만 본다.
    const updateDrag = (e, cx, slot) => {
      const d = this.drag;
      if (!d || list.length <= 1) return;
      // 창 밖에서 버튼을 떼면 mouse up이 오지 않는다.
      if (e.pressed_button !== "left") { this.drag = null; return cx.notify(); }
      let changed = false;
      if (!d.active && Math.hypot(e.position.x - d.startX, e.position.y - d.startY) >= DRAG_START_PX) {
        d.active = true;
        changed = true;
      }
      if (d.active && slot !== undefined && d.slot !== slot) {
        d.slot = slot;
        changed = true;
      }
      if (changed) cx.notify();
    };

    const row = (s, i) => {
      const on = s.id === this.selected;
      const title = on && dirty ? `${labelOf(s)} •` : labelOf(s);
      const saved = s.id !== NEW;
      const dropBefore = saved && dropSlot === i;
      const dropAfter = saved && dropSlot === list.length && i === list.length - 1;
      return h_flex().relative().id(`set-${s.id}`).h(48).flex_none().cursor_pointer()
        .when(on, (el) => el.bg(t.selected))
        .when(!on && !dragging, (el) => el.hover((st) => st.bg(t.hover)))
        .when(dragging && drag.id === s.id, (el) => el.opacity(0.45))
        .when(dropBefore || dropAfter, (el) => el.child(
          div().absolute().left(6).right(6).h(2).rounded(1).bg(t.accent)
            .when(dropBefore, (line) => line.top(0))
            .when(dropAfter, (line) => line.bottom(0))))
        .when(saved, (el) => el
          .on_mouse_down("left", (e, cx) => {
            cx.stop_propagation();
            this.drag = { id: s.id, startX: e.position.x, startY: e.position.y, active: false, slot: null };
          })
          .on_mouse_move((e, cx) => {
            if (this.drag) updateDrag(e, cx, e.local_position.y < e.bounds.height / 2 ? i : i + 1);
          }))
        .on_click((_e, cx) => { this.select(s.id); cx.notify(); })
        .child(div().w(3).h_full().flex_none().when(on, (el) => el.bg(t.accent)))
        .child(v_flex().flex_1().min_w(0).pl(11).pr(12).justify_center().gap(2)
          .child(div().truncate().text_color(on ? t.foreground : t.muted).when(on, (d) => d.font_semibold()).child(title))
          .child(div().truncate().text_size(11).text_color(t.dim).when(Boolean(mono), (d) => d.font_family(mono)).child(preview(s))));
    };

    const addRow = h_flex().id("set-add").h(40).flex_none().px(14).gap(8).items_center().cursor_pointer()
      .text_color(t.accent).border_b(1).border_color(t.border).hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => { this.add(); cx.notify(); })
      .child(div().text_size(15).child("+"))
      .child(div().child("새 스니펫"));

    const left = v_flex().w(220).flex_none().h_full().bg(t.surface).border_r(2).border_color(t.border)
      .when(dragging, (el) => el.cursor_grabbing())
      .on_window_mouse_up("left", (_e, cx) => {
        const d = this.drag;
        if (!d) return;
        this.drag = null;
        if (d.active) this.drop(d);
        cx.notify();
      })
      .child(addRow)
      .child(v_flex().id("set-list").flex_1().min_h(0).overflow_y_scrollbar()
        .on_window_mouse_move((e, cx) => {
          if (!this.drag) return;
          const outX = e.local_position.x < -24 || e.local_position.x > e.bounds.width + 24;
          const slot = outX ? null : e.local_position.y < 0 ? 0 : e.local_position.y > e.bounds.height ? list.length : undefined;
          updateDrag(e, cx, slot);
        })
        .when(!list.length, (el) => el.child(div().px(14).py(12).text_color(t.dim).child("아직 스니펫이 없습니다.")))
        .children(list.map(row))
        .when(this.selected === NEW, (el) => el.child(row({ id: NEW, name: "새 스니펫", text: this.text.value() }, list.length)))
        .child(div().flex_1().min_h(0).on_mouse_move((e, cx) => {
          if (this.drag) updateDrag(e, cx, list.length);
        })));

    const field = (key) => (el) => el.rounded(6).border_1().border_color(this.focus === key ? t.accent : t.input).bg(t.background).text_color(t.foreground);
    const label = (text, hint) => h_flex().flex_none().gap(6).items_center()
      .child(div().text_size(11.5).font_semibold().text_color(t.muted).child(text))
      .when(Boolean(hint), (el) => el.child(div().text_size(11).text_color(t.dim).child(hint)));
    const right = cur
      ? v_flex().flex_1().min_w(0).h_full().p(16).gap(6)
        .child(label("이름", "비우면 내용의 첫 줄"))
        .child(div().flex_none().on_key_down((e, cx) => this.tab(e, cx, "name"))
          .child(Input.new(this.name).h(34).px(10).items_center().text_size(13).map(field("name"))))
        .child(div().h(6).flex_none())
        .child(label("내용", "보낼 때 끝에 Enter를 누릅니다"))
        .child(div().flex_none().on_key_down((e, cx) => this.tab(e, cx, "text"))
          .child(Textarea.new(this.text).h(TEXT_H).px(10).py(8).text_size(13).when(Boolean(mono), (el) => el.font_family(mono)).map(field("text"))))
        .child(div().flex_1())
        .child(h_flex().flex_none().gap(2).items_center()
          .child(iconButton("set-up", div().text_size(14).child("↑"), () => this.move(-1), index > 0))
          .child(iconButton("set-down", div().text_size(14).child("↓"), () => this.move(1), index < list.length - 1))
          .child(div().flex_1())
          .when(dirty, (el) => el.child(div().pr(8).text_size(11).text_color(t.dim).child("저장하지 않은 변경")))
          .child(h_flex().id("set-del").h(30).px(12).flex_none().items_center().rounded(6).cursor_pointer()
            .text_color(this.selected === NEW ? t.muted : t.blocked).hover((s) => s.bg(t.hover))
            .on_click((_e, cx) => { this.remove(); cx.notify(); })
            .child(this.selected === NEW ? "취소" : "삭제"))
          .child(h_flex().id("set-save").h(30).px(14).ml(4).flex_none().items_center().rounded(6).font_semibold()
            .when(canSave, (el) => el.cursor_pointer().bg(t.solid).text_color(t.solid_foreground).hover((st) => st.opacity(0.9))
              .on_click((_e, cx) => { this.save(); cx.notify(); }))
            .when(!canSave, (el) => el.bg(t.raised).text_color(t.dim))
            .child("저장")))
      : v_flex().flex_1().h_full().items_center().justify_center().gap(12)
        .child(div().text_color(t.dim).child(list.length ? "왼쪽에서 스니펫을 고르세요." : "자주 보내는 명령이나 프롬프트를 저장해 두세요."))
        .when(!list.length, (el) => el.child(h_flex().id("set-add-empty").h(32).px(14).items_center().rounded(6).cursor_pointer()
          .bg(t.solid).text_color(t.solid_foreground).hover((s) => s.opacity(0.9))
          .on_click((_e, cx) => { this.add(); cx.notify(); })
          .child("+ 새 스니펫")));

    return v_flex().id("snippet-settings").w_full().h(SETTINGS_HEIGHT).rounded(12).border(focusWidth()).border_color(t.accent).shadow_lg().overflow_hidden().bg(t.popover).text_size(12.5)
      .child(header)
      .child(h_flex().flex_1().min_h(0).child(left).child(right));
  }
}
