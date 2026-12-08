import { View, div, svg, image } from "gpui-kit";
import { h_flex, ScrollHandle, HoverCard } from "gpui-base";
import { spaces, panes, run, openOverlay, theme, window, shared, layout, settings, nextCommand, keys, terminals } from "herdr";

const PANELS = [
  { id: "files", name: "Files", icon: "mods/files/file.svg" },
  { id: "changes", name: "Changes", icon: "mods/changes/changes.svg" },
  { id: "bookmarks", name: "Bookmarks", icon: "mods/bookmark/bookmark.svg" },
  { id: "prs", name: "PRs", icon: "mods/prs/pr.svg" },
  { id: "jk", name: "Jenkins", icon: "mods/status-right/jenkins.png", colored: true },
];

// keys.json의 표기("cmd-alt-o", "ctrl-b o")를 화면 표기로 바꾼다. 마지막 "--"는 "-" 키다.
function keyLabel(binding, mac) {
  const mod = { cmd: mac ? "⌘" : "Ctrl+", ctrl: mac ? "⌃" : "Ctrl+", shift: mac ? "⇧" : "Shift+", alt: mac ? "⌥" : "Alt+", option: mac ? "⌥" : "Alt+" };
  return binding.split(" ").map((chord) => {
    const parts = chord.endsWith("--") ? [...chord.slice(0, -2).split("-"), "-"] : chord.split("-");
    return parts.map((p) => mod[p.toLowerCase()] ?? p.toUpperCase()).join("");
  }).join(" ");
}

// 보이는 layout의 섹션이 global보다 우선한다.
function shortcut(action, mac) {
  const all = keys().filter((k) => k.action === action);
  const b = all.find((k) => k.section === `layout:${shared("layout")}`) ?? all.find((k) => k.section === "global");
  return b ? keyLabel(b.keys, mac) : null;
}

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// Same as the agents mod: drops a status glyph, keeps a leading bracket or quote.
const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();

// A tab Herdr named (unnamed, or after its program) follows its agent's live
// title, as the agents list does; a name the person gave stays.
function label(tab, lead) {
  const prog = lead?.program?.name;
  const base = tab.named ? tab.name : prog ?? "Terminal";
  if (!lead?.program?.agent) return base;
  const live = clean(lead.title);
  // clean() would strip a path's leading ~ or /: test the title with only its status glyph gone.
  const path = /^[~/]|^[A-Za-z]:\\/.test((lead.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== lead.terminal && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== lead.program.key;
  return (tab.name === prog || !tab.named) && telling ? live : base;
}

export default class Tabs extends View {
  init(_props, cx) {
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (PANELS.some((p) => p.id === command)) this.togglePanel(command);
        else if (command === "panel-equal") { run("layout.resize", { id: "panel-body", weight: 1 }); run("layout.resize", { id: "panel-bottom", weight: 1 }); }
        cx.notify();
      }
    });
    this.drag = null;
    this.scroll = ScrollHandle.new();
    try { this.panels = JSON.parse(localStorage.getItem("panels") ?? "{}"); } catch { this.panels = {}; }
    if (!this.panels || typeof this.panels !== "object" || Array.isArray(this.panels)) this.panels = {};
    this.swipe = { acc: 0, steps: 0, at: 0, last: 0 };
  }

  togglePanel(id) {
    const root = layout(), panel = find(root, "panel"), body = find(root, "panel-body");
    if (!find(root, id)) return;
    if (panel && !panel.hidden && body?.active === id) run("layout.hide", { id: "panel" });
    else { run("layout.select", { stack: "panel-body", child: id }); run("layout.show", { id: "panel" }); }
  }

  // Shows a panel mod in the lower half of the side panel; again on the shown one hides that half.
  toggleBottom(id) {
    const root = layout(), panel = find(root, "panel"), bottom = find(root, "panel-bottom"), child = `${id}-bottom`;
    if (!bottom || !find(root, child)) return;
    if (panel && !panel.hidden && !bottom.hidden && bottom.active === child) { run("layout.hide", { id: "panel-bottom" }); return; }
    run("layout.select", { stack: "panel-bottom", child });
    run("layout.show", { id: "panel-bottom" });
    run("layout.show", { id: "panel" });
  }

  // One tab per wheel notch. A touchpad or smooth-scrolling mouse sends many
  // small events per gesture: a short swipe or one smoothed notch (about
  // 25 px) switches one tab, a longer swipe keeps going a tab per 60 px, at
  // most one every 100 ms so each shows.
  wheel(e) {
    if (e.delta_lines) {
      if (e.delta_lines.y) run(e.delta_lines.y > 0 ? "tab.prev" : "tab.next");
      return;
    }
    const s = this.swipe, now = Date.now();
    // Phases often arrive only as moves (a macOS touchpad included): a pause
    // or a turn starts a new gesture.
    if (e.touch_phase === "started" || now - s.at > 250 || e.delta.y * s.acc < 0) Object.assign(s, { acc: 0, steps: 0 });
    s.at = now;
    s.acc += e.delta.y;
    const need = s.steps ? 60 : 20;
    if (Math.abs(s.acc) < need || now - s.last < 100) return;
    s.acc -= Math.sign(s.acc) * need;
    s.steps++;
    s.last = now;
    run(e.delta.y > 0 ? "tab.prev" : "tab.next");
  }

  // The side panel is remembered per space: switching shows that space's choice
  // (closed if it never had one), and opening or closing it records it.
  syncPanel(space, panel, body, enabled) {
    if (!space || !panel) return;
    const now = panel.hidden ? null : body?.active ?? null;
    if (space.id !== this.space) {
      const first = this.space === undefined;
      this.space = space.id; this.pending = null;
      if (!(first && !(space.id in this.panels))) {
        const stored = this.panels[space.id] ?? null, want = enabled.includes(stored) ? stored : null;
        if (want !== now) {
          this.pending = { want, until: Date.now() + 1000 };
          if (want) { run("layout.select", { stack: "panel-body", child: want }); run("layout.show", { id: "panel" }); }
          else run("layout.hide", { id: "panel" });
          return;
        }
      }
    }
    // Until the restore lands (or something else won), the old state isn't a choice.
    if (this.pending) {
      if (this.pending.want !== now && Date.now() < this.pending.until) return;
      this.pending = null;
    }
    if (this.panels[space.id] === now) return;
    this.panels[space.id] = now;
    localStorage.setItem("panels", JSON.stringify(this.panels));
  }

  render() {
    const t = theme();
    const space = spaces().find(p => p.active);
    const shown = space?.tabs ?? [];
    const active = shown.findIndex(tab => tab.active);
    const selected = shown[active]?.id;
    if (selected !== this.selected || active !== this.selectedIndex) {
      this.selected = selected;
      this.selectedIndex = active;
      if (active >= 0) this.scroll.scroll_to_item(active);
    }
    const stop = (_e, cx) => cx.stop_propagation();
    const button = (id, label, action) => div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", stop).on_click(action).child(label);
    // 선택된 탭은 사이드바와 같은 배경을 쓴다. 사이드바 위아래 줄을 비워 두는 layout은 목록 블록에만 배경을 준다.
    const sideBg = find(layout(), "sidebar")?.background ?? find(layout(), "sidebar-lists")?.background ?? t.raised;
    // 테두리는 사이드바 구분선보다 밝게 둔다. 구분선 색 그대로면 탭 경계가 거의 보이지 않는다.
    const sideBorder = "#ffffff66";
    // 다른 터미널이 띄운 하위 에이전트에 pane을 준 탭은 이름 앞에 (p)를 붙인다.
    const subs = new Set(terminals().filter(x => x.parent).map(x => x.address));
    const drag = this.drag;
    const fromIndex = drag ? shown.findIndex(tab => tab.id === drag.id) : -1;
    const dragging = Boolean(drag?.active && fromIndex !== -1 && shown.length > 1);
    const dropSlot = dragging && drag.slot !== null && drag.slot !== fromIndex && drag.slot !== fromIndex + 1 ? drag.slot : null;
    const updateDrag = (e, cx, slot) => {
      const d = this.drag;
      if (!d || shown.length <= 1) return;
      let changed = false;
      if (!d.active && Math.hypot(e.position.x - d.startX, e.position.y - d.startY) >= 4) {
        d.active = true;
        changed = true;
      }
      if (d.active && slot !== undefined && d.slot !== slot) {
        d.slot = slot;
        changed = true;
      }
      if (changed) cx.notify();
    };
    const item = (c, i) => {
      const lead = panes().find(p => p.tab === c.id && p.program?.agent) ?? panes().find(p => p.tab === c.id);
      const program = lead?.program;
      const name = label(c, lead);
      const sub = Boolean(lead?.terminal) && subs.has(lead.terminal);
      const isDragged = dragging && drag.id === c.id;
      const dropBefore = dropSlot === i;
      const dropAfter = dropSlot === shown.length && i === shown.length - 1;
      return h_flex().relative().id(`tab-${c.id}`).h(29).px(10).gap(7).rounded(7).items_center().flex_none().text_size(12.8)
        // A rename or status dot on this or an earlier tab can push the active one out.
        .when(i <= active, el => el.on_size_change((_size, cx) => { this.scroll.scroll_to_item(active); cx.notify(); }))
        // 선택된 탭은 왼쪽 사이드바와 같은 배경(layout의 sidebar background)으로 그린다.
        .border(1).border_color(isDragged ? t.accent : c.active ? sideBorder : "#00000000").when(c.active, el => el.bg(sideBg)).text_color(c.active ? t.foreground : t.muted)
        .when(!c.active && !dragging, el => el.hover(s => s.bg(t.hover)))
        .when(isDragged, el => el.opacity(0.45))
        .when(dropBefore || dropAfter, el => el.child(
          div().absolute().top(3).bottom(3).w(2).rounded(1).bg(t.accent)
            .when(dropBefore, line => line.left(0))
            .when(dropAfter, line => line.right(0)),
        ))
        .on_mouse_down("left", (e, cx) => {
          cx.stop_propagation();
          if (e.click_count === 2) {
            this.drag = null;
            run("tab.rename", { id: c.id });
            cx.notify();
            return;
          }
          this.drag = { id: c.id, startX: e.position.x, startY: e.position.y, active: false, slot: null };
        })
        .on_mouse_move((e, cx) => {
          if (!this.drag) return;
          const slot = e.local_position.x < e.bounds.width / 2 ? i : i + 1;
          updateDrag(e, cx, slot);
        })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: c.id, space: space.id } } }); })
        .when(sub, el => el.child(div().flex_none().text_color(t.dim).child("(p)")))
        .when(Boolean(program?.icon), el => el.child(program.tint ? svg(program.icon).size(14).text_color(t.muted) : image(program.icon).size(14)))
        .child(div().max_w(170).truncate().child(c.zoomed ? `${name} Z` : name))
        .when(c.status === "working", el => el.child(svg("mods/my-workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(1200)))
        .when(c.status === "blocked" || c.status === "done", el => el.child(div().size(6).rounded(3).bg(t[c.status])))
        .when(c.active, el => el.child(div().id(`close-${c.id}`).text_color(t.dim).on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); run("tab.close", { id: c.id }); }).child(svg("mods/pane/close.svg").size(12))));
    };
    const root = layout(), sidebar = find(root, "sidebar"), w = window();
    // Old saved rails and a dragged-narrow sidebar can be smaller than the window buttons.
    const lightsPadding = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(10, (root.traffic_lights[0] + 64) / settings().zoom - (sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0))
      : 10;
    const panel = find(root, "panel"), body = find(root, "panel-body");
    const enabled = [...(shared("workspace.panels") ?? ["files", "changes"]), ...(find(root, "bookmarks") ? ["bookmarks"] : []), ...(find(root, "prs") ? ["prs"] : []), ...(find(root, "jk") ? ["jk"] : [])];
    this.syncPanel(space, panel, body, enabled);
    const bottom = find(root, "panel-bottom");
    const mac = w?.platform === "macos";
    const panelButton = ({ id, name, icon, colored }) => {
      const key = shortcut(`bookmark-tabs.${id}`, mac);
      const on = panel && !panel.hidden && body?.active === id;
      const below = panel && !panel.hidden && bottom && !bottom.hidden && bottom.active === `${id}-bottom`;
      // tooltip()은 문자열 하나만 받아 단축키 색을 따로 줄 수 없어 HoverCard로 그린다.
      const tip = h_flex().px(8).py(4).gap(8).items_center().rounded(6).bg(t.popover).border_1().border_color(t.border).text_size(12)
        .child(div().text_color(t.foreground).child(name))
        .when(Boolean(key), el => el.child(div().text_color(t.dim).child(key)));
      const button = h_flex().id(`panel-${id}`).size(26).flex_none().items_center().justify_center().rounded(6)
        .bg(on ? t.selected : t.chrome).text_color(on || below ? t.foreground : t.muted)
        .when(below, el => el.border_b(2).border_color(t.accent))
        .hover(s => s.bg(t.hover)).on_mouse_down("left", stop)
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.toggleBottom(id); })
        .on_click((e) => {
          if (e.modifiers?.shift) this.toggleBottom(id);
          else if (on) run("layout.hide", { id: "panel" });
          else { run("layout.select", { stack: "panel-body", child: id }); run("layout.show", { id: "panel" }); }
        }).child(colored ? image(icon).size(14) : svg(icon).size(14));
      return HoverCard.new(`panel-tip-${id}`).open_delay(500).close_delay(0).trigger(button).content(tip);
    };
    return h_flex().size_full().min_w(0).px(10).pl(lightsPadding).gap(3).items_center().bg(t.chrome)
      .when(dragging, el => el.cursor_grabbing())
      .on_window_mouse_up("left", (_e, cx) => {
        const d = this.drag;
        if (!d) return;
        this.drag = null;
        if (d.active) {
          const tabs = spaces().find(p => p.active)?.tabs ?? [];
          const from = tabs.findIndex(tab => tab.id === d.id);
          if (from !== -1 && d.slot !== null && d.slot !== from && d.slot !== from + 1) {
            const target = d.slot > from ? d.slot - 1 : d.slot;
            run("tab.move", { id: d.id, index: target + 1 });
          }
        } else {
          run("tab.select", { id: d.id });
        }
        cx.notify();
      })
      .on_scroll_wheel(e => this.wheel(e))
      .child(h_flex().id("tab-scroll").flex_1().min_w(0).h_full().items_center().gap(3).overflow_x_scrollbar().track_scroll(this.scroll)
        .on_size_change((_size, cx) => { if (active >= 0) { this.scroll.scroll_to_item(active); cx.notify(); } })
        .on_window_mouse_move((e, cx) => {
          if (!this.drag) return;
          const outY = e.local_position.y < -24 || e.local_position.y > e.bounds.height + 24;
          const slot = outY ? null : e.local_position.x < 0 ? 0 : e.local_position.x > e.bounds.width ? shown.length : undefined;
          updateDrag(e, cx, slot);
        })
        .children(shown.map(item))
        .child(div().flex_1().min_w(0).h_full().on_mouse_move((e, cx) => {
          if (!this.drag) return;
          updateDrag(e, cx, shown.length);
        })))
      .child(button("tab-new", "+", () => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 })))
      .children(PANELS.filter((p) => enabled.includes(p.id)).map(panelButton))
      .when(w?.buttons, el => el.child(button("minimize", w.platform === "windows" ? svg("mods/bookmark-tabs/win-min.svg").size(16) : "−", () => run("window.minimize")))
        .child(button("maximize", w.platform === "windows" ? svg(`mods/bookmark-tabs/${w.maximized ? "win-restore" : "win-max"}.svg`).size(16) : "□", () => run("window.maximize")))
        .child(button("close-window", w.platform === "windows" ? svg("mods/bookmark-tabs/win-close.svg").size(16) : svg("mods/pane/close.svg").size(13), () => run("window.close"))));
  }
}
