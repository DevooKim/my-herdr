// 왼쪽 사이드바 아래의 푸터. 왼쪽에 사이드바 블록 토글과 mod 창 버튼, 그 옆에 설정 레포의 git 칩, 오른쪽 끝에 접기·설정 버튼을 둔다.
// 사이드바가 좁은 rail로 접히면 접기·설정 버튼만 남기고, 앨범 블록도 감춘다.

import { View, div, svg } from "gpui-kit";
import { h_flex, HoverCard } from "gpui-base";
import { theme, layout, props, run, shared, setShared, checking, notify, window } from "herdr";
import { findRepo, readStatus, sync, reloadRepo } from "./git.js";

// 파일 수정은 알림이 없어 git 상태를 주기적으로 다시 읽는다. 원격 상태는 동기화할 때만 fetch한다.
const GIT_POLL_MS = 5000;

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
  init(_props, cx) {
    this.repo = null;
    this.git = null;
    this.syncing = false;
    if (checking()) return;
    cx.spawn(async (cx) => {
      this.repo = await findRepo();
      if (!this.repo) return;
      this.refreshGit(cx);
      // 창이 최소화되거나 가려져 있으면 건너뛰고 다시 보이면 다음 주기에 이어서 읽는다.
      cx.timer.every(GIT_POLL_MS, (cx) => { if (window()?.visible !== false) this.refreshGit(cx); });
    });
  }

  refreshGit(cx) {
    if (!this.repo || this.reading) return;
    this.reading = true;
    cx.spawn(async (cx) => {
      const git = await readStatus(this.repo);
      this.reading = false;
      if (JSON.stringify(git) !== JSON.stringify(this.git)) { this.git = git; cx.notify(); }
    });
  }

  syncRepo(cx) {
    if (!this.repo || this.syncing) return;
    this.syncing = true;
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await sync(this.repo);
      this.syncing = false;
      if (r.error) notify({ title: "설정 레포 동기화 실패", body: r.error, level: "error" });
      else notify({ title: r.pulled ? "설정 레포를 받아 와 다시 읽었습니다." : "설정 레포를 동기화했습니다.", level: "success", timeout: 3000 });
      this.refreshGit(cx);
      cx.notify();
      if (r.pulled) await reloadRepo(this.repo);
    });
  }

  gitChip(t) {
    const g = this.git;
    const tip = div().px(8).py(4).rounded(6).bg(t.popover).border_1().border_color(t.border).text_size(12).text_color(t.foreground)
      .child(this.syncing ? "동기화 중" : g.upstream ? "my-herdr 동기화 (fetch → pull --ff-only → push)" : "my-herdr: upstream이 없어 동기화할 수 없음");
    const trigger = h_flex().id("footer-git").h(22).px(6).gap(5).flex_none().items_center().rounded(5).cursor_pointer()
      .text_size(11.5).text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => this.syncRepo(cx))
      .child(svg("mods/workspace-chrome/branch.svg").size(12))
      .child(g.branch ?? "detached")
      .when(g.ahead > 0, (el) => el.child(div().text_color(t.ansi2).child(`↑${g.ahead}`)))
      .when(g.behind > 0, (el) => el.child(div().text_color(t.ansi1).child(`↓${g.behind}`)))
      .when(g.changed > 0, (el) => el.child(div().text_color(t.dim).child(`±${g.changed}`)))
      .child(this.syncing
        ? svg("mods/workspace-chrome/spinner.svg").size(11).spin(900)
        : svg("mods/sidebar-footer/refresh-cw.svg").size(11));
    return HoverCard.new("footer-tip-git").anchor("bottom_center").open_delay(500).close_delay(0).trigger(trigger).content(tip);
  }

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
    syncAlbum(root, collapsed);
    const hidden = new Set(props()?.hide ?? []);
    const blocks = BLOCKS.filter((b) => !hidden.has(b.id) && find(root, b.id)).map((b) => button(b, !find(root, b.id).hidden, () => run("layout.toggle", { id: b.id })));
    const openers = OPENERS.filter((o) => !hidden.has(o.id)).map((o) => button(o, false, () => run("mod.open", { name: o.id })));
    return h_flex().size_full().px(collapsed ? 1 : 10).gap(collapsed ? 2 : 4).items_center().bg(t.chrome).border_t(2).border_color(t.border)
      .when(collapsed, (el) => el.px(0).justify_center())
      .when(!collapsed, (el) => el.children(blocks).children(openers)
        .when(Boolean(this.git) && !hidden.has("git"), (el) => el.child(this.gitChip(t)))
        .child(div().flex_1()))
      .child(button({ id: "sidebar-fold", name: collapsed ? "사이드바 펼치기" : "사이드바 접기", icon: "mods/workspace-chrome/panel-left.svg" }, false, toggleSidebar))
      .child(button(SETTINGS, false, SETTINGS.action));
  }
}
