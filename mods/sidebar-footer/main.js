// 왼쪽 사이드바 아래의 푸터. 왼쪽에 사이드바 블록 토글과 mod 창 버튼, 오른쪽 끝에 접기·설정 버튼을 둔다.
// 사이드바가 좁은 rail로 접히면 접기·설정 버튼만 남긴다.

import { View, div, svg } from "gpui-kit";
import { h_flex, HoverCard } from "gpui-base";
import { theme, layout, props, run, shared, setShared } from "herdr";

const BLOCKS = [
  { id: "sidebar-album", name: "Album", icon: "mods/album/album.svg" },
];
// 누르면 mod 창을 여는 버튼. utensils.svg·keyboard.svg는 Lucide 아이콘(ISC)이다.
const OPENERS = [
  { id: "bob-goormee", name: "밥구르미", icon: "mods/sidebar-footer/utensils.svg" },
  { id: "kb", name: "단축키 동작", icon: "mods/kb/keyboard.svg" },
];
const SETTINGS = { id: "settings", name: "Settings", icon: "mods/workspace-chrome/settings.svg", action: () => run("app.settings") };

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

export default class SidebarFooter extends View {
  render() {
    const t = theme();
    const root = layout();
    const button = ({ id, name, icon }, on, action) => {
      const box = collapsed ? 14 : 22;
      const trigger = h_flex().id(`footer-${id}`).size(box).flex_none().items_center().justify_center().rounded(5)
        .bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : t.muted)
        .hover((s) => s.bg(t.hover)).cursor_pointer()
        .on_click(action)
        .child(svg(icon).size(collapsed ? 11 : 13));
      const tip = div().px(8).py(4).rounded(6).bg(t.popover).border_1().border_color(t.border).text_size(12).text_color(t.foreground).child(name);
      return HoverCard.new(`footer-tip-${id}`).anchor("bottom_center").open_delay(500).close_delay(0).trigger(trigger).content(tip);
    };
    const collapsed = narrow(root);
    const hidden = new Set(props()?.hide ?? []);
    const blocks = BLOCKS.filter((b) => !hidden.has(b.id) && find(root, b.id)).map((b) => button(b, !find(root, b.id).hidden, () => run("layout.toggle", { id: b.id })));
    const openers = OPENERS.filter((o) => !hidden.has(o.id)).map((o) => button(o, false, () => run("mod.open", { name: o.id })));
    return h_flex().size_full().px(collapsed ? 1 : 10).gap(collapsed ? 2 : 4).items_center().bg(t.chrome).border_t(2).border_color(t.border)
      .when(collapsed, (el) => el.px(0).justify_center())
      .when(!collapsed, (el) => el.children(blocks).children(openers).child(div().flex_1()))
      .child(button({ id: "sidebar-fold", name: collapsed ? "사이드바 펼치기" : "사이드바 접기", icon: "mods/workspace-chrome/panel-left.svg" }, false, toggleSidebar))
      .child(button(SETTINGS, false, SETTINGS.action));
  }
}
