// 푸터 버튼을 누르면 뜨는 스니펫 목록. 클릭이나 ↑/↓·Enter로 고른 스니펫을 버튼을 누를 때 포커스된 터미널에 보낸다.

import { div, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { theme, props, closeOverlay, openOverlay, setShared, layout } from "herdr";
import { items, labelOf, OUTBOX } from "./store.js";
import { SETTINGS_WIDTH, SETTINGS_HEIGHT } from "./settings.js";


// 팝업 테두리 굵기는 지금 layout에서 선택된 pane의 강조 테두리(pane focus) 굵기를 따른다.
function focusWidth() {
  const style = (n) => n && (n.content?.pane ?? (n.children ?? []).map(style).find(Boolean));
  return style(layout())?.focus?.width ?? 2;
}

export const WIDTH = 340;
const HEAD_H = 34;
const ROW_H = 44;
const MAX_ROWS = 8;
const PAD = 8;

// 푸터 copy와 팝업 copy는 이 모듈을 함께 쓴다. 푸터가 버튼을 다시 눌렀을 때 팝업을 닫는 데 쓴다.
// 버튼 밖을 누른 것으로 보고 Herdr가 팝업을 먼저 닫을 수 있어, 닫힌 시각도 남겨 같은 누름으로 다시 열리지 않게 한다.
export const listState = { open: null, closedAt: 0 };

export function listHeight() {
  const n = Math.min(MAX_ROWS, Math.max(1, items().length));
  return PAD * 2 + HEAD_H + 4 + n * ROW_H;
}

export class ListPopup {
  constructor(cx) {
    this.terminal = props().terminal ?? null;
    this.height = props().height ?? listHeight();
    listState.open = props().overlay;
    this.at = 0;
    this.scroll = ScrollHandle.new();
    this.handle = cx.focus_handle();
    this.handle.focus();
  }

  close() {
    closeOverlay(props().overlay);
  }

  closed() {
    if (listState.open === props().overlay) listState.open = null;
    listState.closedAt = Date.now();
  }

  send(s) {
    if (!s || !this.terminal) return;
    setShared(OUTBOX, { terminal: this.terminal, text: s.text });
    this.close();
  }

  openSettings() {
    openOverlay({ mod: "snippet", kind: "dialog", frame: "none", width: SETTINGS_WIDTH, height: SETTINGS_HEIGHT, props: { view: "settings" } });
    this.close();
  }

  move(by, n) {
    if (!n) return;
    this.at = (this.at + by + n) % n;
    this.scroll.scroll_to_item(this.at);
  }

  render() {
    const t = theme();
    const list = items();
    this.at = Math.min(this.at, Math.max(0, list.length - 1));
    const canSend = Boolean(this.terminal);

    const head = h_flex().h(HEAD_H).flex_none().px(6).gap(8).items_center()
      .child(div().font_semibold().text_color(t.foreground).child("스니펫"))
      .when(canSend, (el) => el.child(div().flex_none().px(6).h(18).flex().items_center().rounded(5).border_1().border_color(t.border).bg(t.hover).text_size(10.5).text_color(t.foreground).child(this.terminal)))
      .when(!canSend, (el) => el.child(div().truncate().text_size(11).text_color(t.dim).child("포커스된 터미널이 없습니다")))
      .child(div().flex_1())
      .child(h_flex().id("snippet-settings").size(26).flex_none().items_center().justify_center().rounded(6).cursor_pointer()
        .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click(() => this.openSettings())
        .child(svg("mods/snippet/settings.svg").size(15)));

    const row = (s, i) => v_flex().id(`sn-${s.id}`).h(ROW_H).flex_none().px(10).justify_center().rounded(6)
      .when(canSend, (el) => el.cursor_pointer().hover((st) => st.bg(t.hover)).on_click(() => this.send(s)))
      .when(canSend && i === this.at, (el) => el.bg(t.hover))
      .child(div().truncate().text_color(canSend ? t.foreground : t.dim).child(labelOf(s)))
      .child(div().truncate().text_size(11).text_color(t.dim).child(s.text.replace(/\s*\n\s*/g, " ⏎ ")));

    const body = list.length
      ? v_flex().id("snippet-list").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll).children(list.map(row))
      : v_flex().flex_1().px(10).justify_center().text_color(t.dim).child("스니펫이 없습니다. 설정에서 추가하세요.");

    return v_flex().id("snippet-popup").track_focus(this.handle).w_full().h(this.height).p(PAD).gap(4).rounded(8).border(focusWidth()).border_color(t.accent).shadow_lg().overflow_hidden().bg(t.popover).text_size(12.5)
      .on_key_down((e, cx) => {
        if (e.key === "escape") return this.close();
        if (e.key === "down") this.move(1, list.length);
        else if (e.key === "up") this.move(-1, list.length);
        else if (e.key === "enter") return this.send(list[this.at]);
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      .child(head)
      .child(body);
  }
}
