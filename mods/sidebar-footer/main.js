// 왼쪽 사이드바 아래의 푸터. 왼쪽 끝에 사이드바 접기 버튼, 오른쪽 끝에 설정 버튼을 둔다.
// 설정 버튼은 위로 여는 메뉴로 앨범 토글, mod 창 열기, 앱 설정을 모아 보여 준다.
// 사이드바가 좁은 rail로 접히면 펼치기 버튼만 남기고, 앨범 블록도 감춘다.

import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex, HoverCard } from "gpui-base";
import { theme, layout, props, run, shared, setShared, checking, openOverlay, closeOverlay, settings } from "herdr";

const BLOCKS = [
  { id: "sidebar-album", name: "Album", icon: "mods/album/album.svg" },
];
// 누르면 mod 창을 여는 버튼. utensils.svg·keyboard.svg는 Lucide 아이콘(ISC)이다.
const OPENERS = [
  { id: "bob-goormee", name: "밥구르미", icon: "mods/sidebar-footer/utensils.svg" },
  { id: "kb", name: "단축키 동작", icon: "mods/kb/keyboard.svg" },
];
const SETTINGS = { id: "settings", name: "설정", icon: "mods/workspace-chrome/settings.svg" };

// 설정 메뉴 크기. 팝업은 위로 열리므로 열기 전에 높이를 알아야 해서 고정값으로 계산한다.
const MENU_WIDTH = 220;
const MENU_PAD = 6;
const MENU_ROW = 30;
const MENU_SEP = 9;
const MENU_GAP = 6; // 메뉴와 푸터 위쪽 경계 사이 간격
const REOPEN_GUARD_MS = 400;

// 푸터 copy와 메뉴 copy는 이 모듈을 함께 쓴다. 설정 버튼을 다시 눌렀을 때 메뉴를 닫는 데 쓴다.
// 버튼 밖을 누른 것으로 보고 Herdr가 메뉴를 먼저 닫을 수 있어, 닫힌 시각도 남겨 같은 누름으로 다시 열리지 않게 한다.
const menuState = { open: null, closedAt: 0 };

// 팝업 테두리 굵기는 지금 layout에서 선택된 pane의 강조 테두리(pane focus) 굵기를 따른다.
function focusWidth() {
  const style = (n) => n && (n.content?.pane ?? (n.children ?? []).map(style).find(Boolean));
  return style(layout())?.focus?.width ?? 2;
}

// 메뉴 항목. hide 목록과 layout에 없는 블록은 뺀다. 마지막 앱 설정 앞에는 구분선을 둔다.
function menuItems(root, hidden) {
  const blocks = BLOCKS.filter((b) => !hidden.has(b.id) && find(root, b.id))
    .map((b) => ({ ...b, on: !find(root, b.id).hidden, action: () => run("layout.toggle", { id: b.id }) }));
  const openers = OPENERS.filter((o) => !hidden.has(o.id)).map((o) => ({ ...o, action: () => run("mod.open", { name: o.id }) }));
  return [...blocks, ...openers];
}
const menuHeight = (n) => MENU_PAD * 2 + (n + 1) * MENU_ROW + (n ? MENU_SEP : 0);

function find(node, id) {
  if (!node) return null;
  if (node.id === id) return node;
  for (const c of node.children ?? []) {
    const f = find(c, id);
    if (f) return f;
  }
  return null;
}

// rail 여부는 플래그가 아니라 사이드바 너비로 정한다. 가장자리를 끌어 좁혀도 rail이 된다.
const narrow = (root) => (find(root, "sidebar")?.size?.px ?? Infinity) < 160;
// space-agents의 RAIL_CELL과 같다. 접히면 그 칸만큼만 남긴다.
const RAIL = 32;
function toggleSidebar() {
  const root = layout();
  const width = find(root, "sidebar")?.size?.px;
  if (!narrow(root)) setShared("sidebar.width", width);
  setShared("sidebar.collapsed", !narrow(root));
  run("layout.resize", { id: "sidebar", px: narrow(root) ? (shared("sidebar.width") ?? 302) : RAIL });
}

// 접히면서 감춘 앨범만 펼칠 때 되살린다. 사용자가 직접 꺼 둔 앨범은 펼쳐도 꺼진 채로 둔다.
// album mod도 이 값을 읽어, 접혀 있는 동안에도 앨범이 왼쪽에 놓여 있다고 본다.
const ALBUM = "sidebar-album";
const ALBUM_FOLDED = "sidebar.album.folded";
function syncAlbum(root, collapsed) {
  if (checking()) return;
  const album = find(root, ALBUM);
  if (!album) return;
  if (collapsed && !album.hidden) {
    setShared(ALBUM_FOLDED, true);
    run("layout.hide", { id: ALBUM });
  } else if (!collapsed && shared(ALBUM_FOLDED)) {
    setShared(ALBUM_FOLDED, false);
    if (album.hidden) run("layout.show", { id: ALBUM });
  }
}

export default class SidebarFooter extends View {
  init() {
    if (props()?.view === "menu") menuState.open = props().overlay;
  }

  close() {
    if (props()?.view !== "menu") return;
    if (menuState.open === props().overlay) menuState.open = null;
    menuState.closedAt = Date.now();
  }

  toggleMenu() {
    if (this.wasOpen) return closeOverlay(this.wasOpen);
    if (Date.now() - menuState.closedAt < REOPEN_GUARD_MS) return;
    const z = Number(settings().zoom) || 1;
    const p = this.pressed;
    const height = menuHeight(menuItems(layout(), new Set(props()?.hide ?? [])).length);
    openOverlay({
      mod: "sidebar-footer",
      kind: "popup",
      frame: "none",
      width: MENU_WIDTH,
      height,
      // 메뉴 오른쪽 끝을 설정 버튼 오른쪽 끝에 맞춰 푸터 위쪽 경계 바로 위에 연다.
      ...(p ? { at: { x: Math.max(8, p.right - MENU_WIDTH * z), y: Math.max(8, p.top - MENU_GAP - height * z) } } : {}),
      props: { view: "menu", hide: props()?.hide ?? [] },
    });
  }

  renderMenu() {
    const t = theme();
    const items = menuItems(layout(), new Set(props()?.hide ?? []));
    const done = (action) => () => { action(); closeOverlay(props().overlay); };
    const row = ({ id, name, icon, on }, action) => h_flex().id(`menu-${id}`).h(MENU_ROW).flex_none().px(8).gap(9).items_center().rounded(6).cursor_pointer()
      .text_color(t.foreground).hover((s) => s.bg(t.hover))
      .on_click(done(action))
      .child(svg(icon).size(14).flex_none().text_color(t.muted))
      .child(div().flex_1().truncate().child(name))
      .when(on !== undefined, (el) => el.child(svg("mods/workspace-chrome/check.svg").size(13).flex_none().text_color(on ? t.accent : "#00000000")));
    return v_flex().size_full().p(MENU_PAD).rounded(8).border(focusWidth()).border_color(t.accent).shadow_lg().overflow_hidden().bg(t.popover).text_size(12.5)
      .children(items.map((it) => row(it, it.action)))
      .when(items.length > 0, (el) => el.child(div().h(MENU_SEP).flex_none().flex().items_center().child(div().h(1).w_full().bg(t.border))))
      .child(row({ id: "app-settings", name: "앱 설정", icon: SETTINGS.icon }, () => run("app.settings")));
  }

  render() {
    if (props()?.view === "menu") return this.renderMenu();
    const t = theme();
    const root = layout();
    const button = ({ id, name, icon }, on, action, onDown) => {
      const box = 22;
      const trigger = h_flex().id(`footer-${id}`).size(box).flex_none().items_center().justify_center().rounded(5)
        .bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : t.muted)
        .hover((s) => s.bg(t.hover)).cursor_pointer()
        .when(Boolean(onDown), (el) => el.on_mouse_down("left", (e) => onDown(e, box)))
        .on_click(action)
        .child(svg(icon).size(13));
      const tip = div().px(8).py(4).rounded(6).bg(t.popover).border_1().border_color(t.border).text_size(12).text_color(t.foreground).child(name);
      return HoverCard.new(`footer-tip-${id}`).anchor("bottom_center").open_delay(500).close_delay(0).trigger(trigger).content(tip);
    };
    const collapsed = narrow(root);
    syncAlbum(root, collapsed);
    const z = Number(settings().zoom) || 1;
    // 클릭 이벤트에는 위치가 없어 mouse down에서 버튼의 오른쪽 끝과 위쪽 끝을 받아 둔다.
    const pressSettings = (e, box) => {
      this.wasOpen = menuState.open;
      const left = e.position.x - (e.local_position?.x ?? 0);
      this.pressed = { right: left + box * z, top: e.position.y - (e.local_position?.y ?? 0) };
    };
    // rail로 접히면 폭이 좁아 펼치기 버튼 하나만 가운데 둔다.
    return h_flex().size_full().px(collapsed ? 0 : 10).items_center().bg(t.chrome).border_t(2).border_color(t.border)
      .when(collapsed, (el) => el.justify_center())
      .when(!collapsed, (el) => el.justify_between())
      .child(button({ id: "sidebar-fold", name: collapsed ? "사이드바 펼치기" : "사이드바 접기", icon: "mods/workspace-chrome/panel-left.svg" }, false, toggleSidebar))
      .when(!collapsed, (el) => el.child(button(SETTINGS, false, () => this.toggleMenu(), pressSettings)));
  }
}
