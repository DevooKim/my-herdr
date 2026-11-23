// 왼쪽 사이드바 아래의 푸터. 왼쪽에 사이드바 블록 토글, 오른쪽에 검색과 사이드바 접기 버튼을 둔다.
// 사이드바가 좁은 rail로 접히면 접기 버튼만 남긴다.

import { View, div, svg } from "gpui-kit";
import { h_flex, HoverCard } from "gpui-base";
import { theme, layout, run, shared, setShared, window } from "herdr";

const SEARCH = { id: "search", name: "Search", icon: "mods/workspace-chrome/search.svg", action: () => run("mod.open", { name: "picker" }) };
const BLOCKS = [
  { id: "sidebar-album", name: "Album", icon: "mods/album/album.svg" },
];
// 누르면 mod 창을 여는 버튼. utensils.svg는 Lucide 아이콘(ISC)이다.
const OPENERS = [
  { id: "bob-goormee", name: "밥구르미", icon: "mods/sidebar-footer/utensils.svg" },
];
const COLLAPSE = { id: "sidebar-toggle", name: "Sidebar", icon: "mods/workspace-chrome/sidebar.svg" };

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

// rail로 접거나, 접기 전 너비로 되돌린다. macOS rail은 신호등 버튼이 들어갈 만큼 넓다.
function toggleSidebar() {
  const root = layout();
  const width = find(root, "sidebar")?.size?.px;
  if (!narrow(root)) setShared("sidebar.width", width);
  // rail을 너비로 판단하기 전에 만든 mod는 이 플래그를 읽는다.
  setShared("sidebar.collapsed", !narrow(root));
  run("layout.resize", { id: "sidebar", px: narrow(root) ? (shared("sidebar.width") ?? 268) : window()?.platform === "macos" ? 76 : 44 });
}

export default class SidebarFooter extends View {
  render() {
    const t = theme();
    const root = layout();
    const button = ({ id, name, icon }, on, action) => {
      const trigger = h_flex().id(`footer-${id}`).size(22).flex_none().items_center().justify_center().rounded(5)
        .bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : t.muted)
        .hover((s) => s.bg(t.hover)).cursor_pointer()
        .on_click(action)
        .child(svg(icon).size(13));
      const tip = div().px(8).py(4).rounded(6).bg(t.popover).border_1().border_color(t.border).text_size(12).text_color(t.foreground).child(name);
      return HoverCard.new(`footer-tip-${id}`).anchor("bottom_center").open_delay(500).close_delay(0).trigger(trigger).content(tip);
    };
    const collapsed = narrow(root);
    const blocks = BLOCKS.filter((b) => find(root, b.id)).map((b) => button(b, !find(root, b.id).hidden, () => run("layout.toggle", { id: b.id })));
    const openers = OPENERS.map((o) => button(o, false, () => run("mod.open", { name: o.id })));
    return h_flex().size_full().px(10).gap(4).items_center().bg(t.chrome).border_t(1).border_color(t.border)
      .when(collapsed, (el) => el.px(0).justify_center())
      .when(!collapsed, (el) => el.children(blocks).children(openers).child(div().flex_1()).child(button(SEARCH, false, SEARCH.action)))
      .child(button(COLLAPSE, false, toggleSidebar));
  }
}
