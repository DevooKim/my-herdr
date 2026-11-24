// 에이전트·스페이스·탭을 한 팝업에서 찾아 이동하는 팔레트.
// 검색은 순서대로 글자를 맞추는 퍼지 매칭이고, 한글 초성(ㅇㄷ → 인덱스 DB)도 맞는다.
// 공백으로 나눈 단어는 순서와 관계없이 모두 맞아야 한다.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { agents, spaces, focused, run, theme, props, closeOverlay, shared, setShared } from "herdr";

const SCOPES = ["all", "agents", "spaces", "tabs"];
const LABEL = { all: "All", agents: "Agents", spaces: "Spaces", tabs: "Tabs" };
const SCOPE_KEY = "cast.scope";
const ROW_H = 32;
const HEAD_H = 26;
const SHOWN = 12;
const LIST_H = SHOWN * ROW_H;
const URGENCY = { blocked: 0, done: 1, working: 2, idle: 3 };
const WORDS = { blocked: "needs you", done: "finished", working: "working", idle: "idle" };

const CHOSUNG = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";

function chosungOf(ch) {
  const c = ch.charCodeAt(0);
  return c >= 0xac00 && c <= 0xd7a3 ? CHOSUNG[Math.floor((c - 0xac00) / 588)] : null;
}

// 검색 글자 q가 본문 글자 t에 맞는지. 초성만 친 글자는 그 초성으로 시작하는 음절에 맞는다.
function same(q, t) {
  return q === t || (CHOSUNG.includes(q) && chosungOf(t) === q);
}

// 한 단어를 text 안에서 순서대로 찾는다. 단어 시작과 연속된 글자에 점수를 더 준다. 못 찾으면 null.
function fuzzyWord(word, text) {
  const t = text.toLowerCase();
  let score = 0;
  let at = 0;
  let streak = 0;
  const hits = [];
  for (const ch of word) {
    let i = at;
    while (i < t.length && !same(ch, t[i])) i++;
    if (i >= t.length) return null;
    const start = i === 0 || /[\s:.\-_/›]/.test(t[i - 1]);
    streak = i === at && hits.length ? streak + 1 : 0;
    score += 1 + (start ? 6 : 0) + streak * 3 - Math.min(i - at, 6) * 0.3;
    hits.push(i);
    at = i + 1;
  }
  return { score, hits };
}

// 모든 단어가 맞아야 한다. 제목에서 맞으면 강조할 위치를 돌려주고, 나머지 글(words)에서만 맞으면 점수를 조금 깎는다.
function match(words, row) {
  if (!words.length) return { score: 0, hits: [] };
  let score = 0;
  const hits = new Set();
  for (const w of words) {
    const inTitle = fuzzyWord(w, row.title);
    if (inTitle) {
      score += inTitle.score;
      inTitle.hits.forEach((i) => hits.add(i));
      continue;
    }
    const inRest = fuzzyWord(w, row.words);
    if (!inRest) return null;
    score += inRest.score - 4;
  }
  return { score: score - row.title.length * 0.02, hits: [...hits] };
}

function ago(ms) {
  if (!ms) return null;
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

function agentRows() {
  const here = focused()?.terminal;
  return agents()
    .slice()
    .sort((a, b) => (URGENCY[a.status] ?? 9) - (URGENCY[b.status] ?? 9) || b.seq - a.seq)
    .map((a) => {
      const title = a.pane_name || a.program?.name || a.title || a.address;
      return {
        kind: "agent",
        id: a.address,
        title,
        sub: `${a.space_name} › ${a.tab_name}`,
        status: a.status,
        here: a.address === here,
        words: [a.program?.name, a.app, a.title, a.space_name, a.tab_name].filter(Boolean).join(" "),
      };
    });
}

function spaceRows(all) {
  return all.map((s) => ({
    kind: "space",
    id: s.id,
    title: s.name,
    sub: [s.branch, s.machine].filter(Boolean).join(" · "),
    detail: `${s.tabs.length} tabs`,
    status: s.status,
    here: s.active,
    words: [s.branch, s.machine, s.folder].filter(Boolean).join(" "),
  }));
}

function tabRows(all) {
  const tab = focused()?.tab;
  return all.flatMap((s) =>
    s.tabs.map((c) => ({
      kind: "tab",
      id: c.id,
      title: c.name,
      sub: s.name,
      detail: c.panes > 1 ? `${c.panes} panes` : null,
      status: c.status,
      since: c.changed_at,
      settled: c.settled,
      here: s.active && c.id === tab,
      words: s.name,
    })),
  );
}

export default class Cast extends View {
  init(_props, cx) {
    if (!props()?.overlay) return;
    this.text = "";
    this.at = 0;
    this.scroll = 0;
    this.scope = SCOPES.includes(shared(SCOPE_KEY)) ? shared(SCOPE_KEY) : "all";
    this.handle = cx.focus_handle();
    this.input = InputState.new({ placeholder: "Search agents, spaces and tabs" });
    this.input.on("change", (_e, cx) => {
      this.text = this.input.value();
      this.at = 0;
      this.scroll = 0;
      cx.notify();
    });
    this.input.on("submit", () => this.go(this.rows[this.at]));
    this.input.focus();
    // 팝업이 뜬 직후에는 포커스가 아직 아래 터미널에 있을 수 있어 한 번 더 잡는다.
    cx.timer.after(600, () => this.input.focus());
  }

  // View.close는 Herdr가 뷰를 내릴 때 부르는 이름이라 쓰지 않는다.
  dismiss() {
    closeOverlay(props().overlay);
  }

  go(r) {
    if (!r || r.kind === "head") return;
    this.dismiss();
    if (r.kind === "agent") run("agent.focus", { terminal: r.id });
    else if (r.kind === "space") run("space.select", { id: r.id });
    else if (r.kind === "tab") run("tab.select", { id: r.id });
  }

  setScope(scope) {
    this.scope = scope;
    setShared(SCOPE_KEY, scope);
    this.at = 0;
    this.scroll = 0;
  }

  // 범위에 맞는 섹션을 만들고, 검색어가 있으면 섹션마다 점수순으로 거른다. All에서만 섹션 제목을 붙인다.
  build() {
    const words = this.text.toLowerCase().split(/\s+/).filter(Boolean);
    const all = spaces();
    const sections = [
      ["agents", "Agents", agentRows],
      ["spaces", "Spaces", () => spaceRows(all)],
      ["tabs", "Tabs", () => tabRows(all)],
    ].filter(([key]) => this.scope === "all" || this.scope === key);
    const rows = [];
    for (const [key, title, make] of sections) {
      let items = make()
        .map((r) => {
          const m = match(words, r);
          return m && { ...r, score: m.score, hits: m.hits };
        })
        .filter(Boolean);
      if (words.length) items.sort((a, b) => b.score - a.score);
      if (!items.length) continue;
      if (this.scope === "all") rows.push({ kind: "head", title, count: items.length });
      rows.push(...items);
    }
    return rows;
  }

  move(step) {
    const rows = this.rows;
    let i = this.at;
    for (let n = 0; n < Math.abs(step); n++) {
      let j = i + Math.sign(step);
      while (rows[j]?.kind === "head") j += Math.sign(step);
      if (!rows[j]) break;
      i = j;
    }
    this.at = i;
  }

  edge(last) {
    const rows = this.rows;
    const picks = rows.map((r, i) => (r.kind === "head" ? -1 : i)).filter((i) => i >= 0);
    if (picks.length) this.at = last ? picks[picks.length - 1] : picks[0];
  }

  glyph(t, status) {
    if (status === "working") return svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900);
    if (status === "blocked" || status === "done") return div().w(12).flex_none().flex().items_center().justify_center().child(div().size(7).rounded(4).bg(t[status]));
    if (status === "idle") return div().w(12).flex_none().text_size(10).text_color(t.dim).child("○");
    return div().w(12).flex_none();
  }

  title(t, text, hits, here) {
    const lit = new Set(hits);
    const el = div().flex_none().max_w(280).truncate().text_color(t.foreground).when(here, (e) => e.font_semibold());
    if (!lit.size) return el.child(text);
    const parts = [];
    let buf = "";
    let on = false;
    text.split("").forEach((ch, i) => {
      const hit = lit.has(i);
      if (hit !== on && buf) {
        parts.push(on ? div().text_color(t.accent).child(buf) : div().child(buf));
        buf = "";
      }
      on = hit;
      buf += ch;
    });
    if (buf) parts.push(on ? div().text_color(t.accent).child(buf) : div().child(buf));
    return h_flex().flex_none().max_w(280).overflow_hidden().text_color(t.foreground).when(here, (e) => e.font_semibold()).children(parts);
  }

  row(t, r, i) {
    if (r.kind === "head") {
      return h_flex().px(14).pb(4).gap(6).items_end().text_size(11).font_semibold().text_color(t.dim)
        .child(r.title)
        .child(div().font_normal().child(String(r.count)));
    }
    const kind = r.kind === "agent" ? (r.status ? WORDS[r.status] : null) : r.status === "blocked" || r.status === "done" ? WORDS[r.status] : null;
    const since = r.kind === "tab" && kind ? ago(r.since) : null;
    return h_flex()
      .id(`cast-${i}`)
      .mx(6)
      .px(10)
      .gap(10)
      .items_center()
      .rounded(7)
      .cursor_pointer()
      .text_size(12.8)
      .when(i === this.at, (el) => el.bg(t.selected))
      .hover((s) => s.bg(t.hover))
      .on_click(() => this.go(r))
      .child(this.glyph(t, r.status))
      .child(this.title(t, r.title, r.hits ?? [], r.here))
      .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(r.sub ?? ""))
      .when(r.here, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child("here")))
      .when(Boolean(r.settled), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child("settled")))
      .when(Boolean(kind), (el) => el.child(div().flex_none().text_size(11).text_color(t[r.status] ?? t.dim).child(since ? `${kind} · ${since}` : kind)))
      .when(Boolean(r.detail), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(r.detail)));
  }

  // 줄마다 높이가 고정이라 위치를 직접 계산하고, 고른 줄과 그 위 섹션 제목이 보일 만큼만 스크롤한다.
  list(t, rows) {
    const tops = [];
    let y = 0;
    for (const r of rows) {
      tops.push(y);
      y += r.kind === "head" ? HEAD_H : ROW_H;
    }
    const fixed = y > LIST_H;
    const maxScroll = Math.max(0, y - LIST_H);
    const h = (i) => (rows[i].kind === "head" ? HEAD_H : ROW_H);
    if (rows[this.at]) {
      const from = this.at > 0 && rows[this.at - 1].kind === "head" ? tops[this.at - 1] : tops[this.at];
      if (from < this.scroll) this.scroll = from;
      if (tops[this.at] + ROW_H > this.scroll + LIST_H) this.scroll = tops[this.at] + ROW_H - LIST_H;
    }
    this.scroll = Math.max(0, Math.min(this.scroll, maxScroll));
    const place = (el, i) =>
      fixed ? el.absolute().left(0).right(0).top(tops[i] - this.scroll).h(h(i)) : el.flex_none().h(h(i));
    const visible = (i) => !fixed || (tops[i] + h(i) > this.scroll && tops[i] < this.scroll + LIST_H);
    const items = rows.map((r, i) => (visible(i) ? place(this.row(t, r, i), i) : null)).filter(Boolean);
    return div()
      .id("cast-rows")
      .relative()
      .when(fixed, (el) => el.h(LIST_H).overflow_hidden())
      .on_scroll_wheel((e, cx) => {
        this.scroll = Math.max(0, Math.min(this.scroll - e.delta.y, maxScroll));
        while (this.at < rows.length - 1 && (rows[this.at].kind === "head" || tops[this.at] < this.scroll)) this.at++;
        while (this.at > 0 && (rows[this.at].kind === "head" || tops[this.at] + ROW_H > this.scroll + LIST_H)) this.at--;
        cx.notify();
      })
      .children(fixed ? items : [v_flex().children(items)]);
  }

  scopes(t) {
    return h_flex().gap(6).children(SCOPES.map((s) =>
      h_flex().id(`cast-scope-${s}`).px(8).py(3).rounded(6).cursor_pointer()
        .bg(s === this.scope ? t.raised : "#00000000")
        .hover((st) => st.bg(t.raised))
        .on_click((_e, cx) => {
          this.setScope(s);
          cx.notify();
        })
        .child(div().text_size(11.5).text_color(s === this.scope ? t.accent : t.muted).child(LABEL[s])),
    ));
  }

  onKey(e, cx) {
    const k = e.keystroke;
    if (k === "escape") {
      if (this.text) this.input.set_value("");
      else this.dismiss();
    } else if (k === "ctrl-c") this.dismiss();
    else if (k === "down" || k === "ctrl-n" || k === "ctrl-j") this.move(1);
    else if (k === "up" || k === "ctrl-p" || k === "ctrl-k") this.move(-1);
    else if (k === "pagedown") this.move(SHOWN);
    else if (k === "pageup") this.move(-SHOWN);
    else if (k === "home") this.edge(false);
    else if (k === "end") this.edge(true);
    else if (k === "tab" || k === "shift-tab") {
      const i = SCOPES.indexOf(this.scope);
      this.setScope(SCOPES[(i + (k === "tab" ? 1 : SCOPES.length - 1)) % SCOPES.length]);
    } else return;
    cx.stop_propagation();
    cx.notify();
  }

  render() {
    if (!props()?.overlay) return div();
    const t = theme();
    const rows = this.build();
    this.rows = rows;
    if (rows[this.at]?.kind === "head" || !rows[this.at]) {
      this.at = Math.min(this.at, Math.max(0, rows.length - 1));
      if (rows[this.at]?.kind === "head") this.move(1);
    }
    return v_flex()
      .id("cast")
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.onKey(e, cx))
      .w_full()
      .min_h(0)
      .p(18)
      .gap(10)
      .bg(t.popover)
      .child(
        h_flex().h(36).flex_none().px(10).gap(10).items_center().rounded(9).border_1().border_color(t.accent).bg(t.background)
          .child(svg("mods/workspace-chrome/search.svg").size(15).text_color(t.dim))
          .child(Input.new(this.input).flex_1().h_full().text_size(12.8).text_color(t.foreground))
          .child(div().text_size(11).text_color(t.dim).child("Esc")),
      )
      .child(this.scopes(t))
      .child(rows.length
        ? this.list(t, rows)
        : div().px(16).py(14).text_size(13).text_color(t.dim).child(this.text ? `Nothing matches "${this.text}".` : "Nothing here."))
      .child(h_flex().px(4).gap(16).text_size(11).text_color(t.dim)
        .child(div().flex_1().min_w(0).truncate().child("↵ go   ↑↓ move   ⇥ scope"))
        .child(div().flex_none().child("Esc clear · close")));
  }
}
