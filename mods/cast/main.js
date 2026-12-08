// 스페이스별로 탭을 묶어 보여 주고 골라 이동하는 팝업.
// 스페이스와 탭은 사이드바 목록과 같은 순서로 놓고, 검색해도 순서를 바꾸지 않고 거르기만 한다.
// 검색은 순서대로 글자를 맞추는 퍼지 매칭이고, 한글 초성(ㅇㄷ → 인덱스 DB)도 맞는다.
// 공백으로 나눈 단어는 순서와 관계없이 모두 맞아야 한다.

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { agents, spaces, panes, terminals, focused, run, theme, props, closeOverlay, shared, setShared, layout } from "herdr";


// 팝업 테두리 굵기는 지금 layout에서 선택된 pane의 강조 테두리(pane focus) 굵기를 따른다.
function focusWidth() {
  const style = (n) => n && (n.content?.pane ?? (n.children ?? []).map(style).find(Boolean));
  return style(layout())?.focus?.width ?? 2;
}

const H = { head: 34, tab: 32, pane: 30 };
const LIST_H = 384;
const PAGE = 10;
const WORDS = { blocked: "needs you", done: "finished" };

// space-agents와 같은 색 규칙: shared "space.colors"에 스페이스 id별로 테마 색 이름이나 #rrggbb를 둔다.
// 색이 없는 스페이스는 가장 적게 쓰인 색을 한 번 받는다. 모든 mod가 같은 순서로 정해 서로 어긋나지 않는다.
const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };
const PALETTE = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];

function spaceColors(all) {
  const ids = new Set(all.map((p) => p.id));
  const kept = Object.fromEntries(Object.entries(shared("space.colors") ?? {}).filter(([id]) => ids.has(id)));
  let changed = Object.keys(kept).length !== Object.keys(shared("space.colors") ?? {}).length;
  for (const p of all) {
    if (kept[p.id] || p.name === "~") continue;
    const uses = (c) => Object.values(kept).filter((v) => v === c).length;
    kept[p.id] = PALETTE.reduce((best, c) => (uses(c) < uses(best) ? c : best));
    changed = true;
  }
  if (changed) setShared("space.colors", kept);
  return kept;
}

function fillOf(t, colors, w) {
  if (w.name === "~") return t.dim;
  const c = colors[w.id] ?? PALETTE[0];
  return c.startsWith("#") ? c : (MARK[c] ?? t[c]);
}

// 다른 곳에 있는 idle 탭 이름은 글자색을 조금 흐리게 한다. 테마 글자색이 hex가 아니면 muted로 대신한다.
const idleText = (t) => (/^#[0-9a-f]{6}$/i.test(t.foreground ?? "") ? `${t.foreground}B3` : t.muted);

// 에이전트가 없는 탭도 이름 열이 맞도록 같은 크기의 빈 칸을 둔다.
function agentIcon(t, program) {
  if (!program?.icon) return div().size(14).flex_none();
  return program.tint ? svg(program.icon).size(14).flex_none().text_color(t.muted) : image(program.icon).w(14).h(14).flex_none();
}

// 이름 없는 탭과 패널에 붙일 이름: 패널에 준 이름, 에이전트 패널 이름, 터미널 제목, 프로그램 이름 순.
// 제목 앞에 프로그램이 붙이는 상태 기호(✳ ⠂ 등)는 뗀다.
function paneLabel(p, a) {
  const title = (p.title ?? "").replace(/^[^\p{L}\p{N}~/.]+/u, "").trim();
  return p.name || a?.pane_name || title || p.program?.name || p.mod || "terminal";
}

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

// 모든 단어가 title이나 rest 중 한 곳에서 맞아야 한다. 강조 위치는 title에서 맞은 글자만 돌려준다.
function match(words, title, rest) {
  if (!words.length) return { score: 0, hits: [] };
  let score = 0;
  const hits = new Set();
  for (const w of words) {
    const inTitle = fuzzyWord(w, title);
    if (inTitle) {
      score += inTitle.score;
      inTitle.hits.forEach((i) => hits.add(i));
      continue;
    }
    const inRest = fuzzyWord(w, rest);
    if (!inRest) return null;
    score += inRest.score - 4;
  }
  return { score, hits: [...hits] };
}

const pickable = (r) => r.kind !== "head" || r.pick;

export default class Cast extends View {
  init(_props, cx) {
    if (!props()?.overlay) return;
    this.text = "";
    this.at = null;
    this.scroll = 0;
    this.handle = cx.focus_handle();
    this.input = InputState.new({ placeholder: "Go to a space, tab or agent…" });
    this.input.on("change", (_e, cx) => {
      this.text = this.input.value();
      this.at = 0;
      this.scroll = 0;
      cx.notify();
    });
    this.input.on("submit", (_e, cx) => {
      this.go(this.rows[this.at]);
      cx.notify();
    });
    this.input.focus();
    // 팝업이 뜬 직후에는 포커스가 아직 아래 터미널에 있을 수 있어 한 번 더 잡는다.
    cx.timer.after(600, () => this.input.focus());
  }

  // View.close는 Herdr가 뷰를 내릴 때 부르는 이름이라 쓰지 않는다.
  dismiss() {
    closeOverlay(props().overlay);
  }

  go(r) {
    if (!r) return;
    this.dismiss();
    if (r.kind === "head") run("space.select", { id: r.w.id });
    else if (r.kind === "tab") run("tab.select", { id: r.ctx.id });
    else if (r.kind === "pane") {
      run("tab.select", { id: r.ctx.id });
      run("pane.focus", { pane: r.p.pane });
    }
  }

  // 스페이스마다 머리 줄과 탭 줄을 만든다. 스페이스 이름이 검색어에 맞으면 탭을 모두 보이고,
  // 아니면 맞는 탭만 보인다.
  build(t) {
    const words = this.text.toLowerCase().split(/\s+/).filter(Boolean);
    const all = spaces();
    const colors = spaceColors(all);
    const ags = agents();
    const agentOf = new Map(ags.map((a) => [a.pane, a]));
    const panesOf = new Map();
    for (const p of panes()) {
      if (!panesOf.has(p.tab)) panesOf.set(p.tab, []);
      panesOf.get(p.tab).push(p);
    }
    const live = terminals().filter((x) => x.state === "live");
    const f = focused();
    const here = f?.tab;
    const teamOf = (addrs) => {
      let n = 0;
      const walk = (a) => live.filter((x) => x.parent === a).forEach((k) => (n++, walk(k.address)));
      addrs.forEach(walk);
      return n;
    };

    const out = [];
    // 사이드바는 이 컴퓨터의 스페이스를 먼저, 그다음 원격 머신을 이름순으로 묶어 보인다. 같은 순서를 따른다.
    const machinesInOrder = [null, ...[...new Set(all.map((w) => w.machine).filter(Boolean))].sort()];
    const ordered = machinesInOrder.flatMap((m) => all.filter((w) => (w.machine ?? null) === m));
    for (const w of ordered) {
      const spaceRest = [w.branch, w.machine, w.folder].filter(Boolean).join(" ");
      const sm = match(words, w.name, spaceRest);
      const tabs = [];
      for (const ctx of w.tabs) {
        const mine = ags.filter((a) => a.tab === ctx.id);
        const ps = (panesOf.get(ctx.id) ?? []).map((p) => {
          const a = agentOf.get(p.pane);
          return { kind: "pane", w, ctx, p, a, label: paneLabel(p, a), team: p.terminal ? teamOf([p.terminal]) : 0, here: w.active && ctx.id === here && p.pane === f?.pane };
        });
        const one = ps.length === 1 ? ps[0] : null;
        const label = ctx.named ? ctx.name : one ? one.label : `Tab ${ctx.index}`;
        const progs = mine.map((a) => a.program?.name).filter(Boolean);
        const rest = [w.name, ...progs, ...ps.map((x) => `${x.label} ${x.p.program?.name ?? ""}`)].join(" ");
        const m = sm && words.length ? { score: 0, hits: [] } : match(words, label, rest);
        if (!m) continue;
        tabs.push({ kind: "tab", w, ctx, label, mine, one, team: teamOf(mine.map((a) => a.address)), here: w.active && ctx.id === here, score: m.score, hits: m.hits, ps: one ? [] : ps });
      }
      if (!sm && !tabs.length) continue;
      out.push({ kind: "head", pick: true, w, fill: fillOf(t, colors, w), hits: sm?.hits ?? [] }, ...tabs.flatMap((x) => [x, ...x.ps]));
    }
    return out;
  }

  move(step) {
    const rows = this.rows;
    const n = rows.length;
    if (!n) return;
    let i = this.at;
    for (let k = 0; k < Math.abs(step); k++) {
      let j = i;
      do j = (j + Math.sign(step) + n) % n;
      while (!pickable(rows[j]) && j !== i);
      // 한 줄씩 움직일 때만 끝에서 처음으로 돈다. 쪽 단위 이동은 끝에서 멈춘다.
      if (Math.abs(step) > 1 && (step > 0 ? j < i : j > i)) break;
      i = j;
    }
    this.at = i;
  }

  glyph(t, status) {
    if (status === "working") return svg("mods/my-workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(1200);
    if (status === "blocked" || status === "done") return div().w(12).flex_none().flex().items_center().justify_center().child(div().size(7).rounded(4).bg(t[status]));
    if (status === "idle") return div().w(12).flex_none().text_size(10).text_color(t.muted).child("○");
    return div().w(12).flex_none();
  }

  lit(t, text, hits, el) {
    const on = new Set(hits);
    if (!on.size) return el.child(text);
    const parts = [];
    let buf = "";
    let cur = false;
    text.split("").forEach((ch, i) => {
      const hit = on.has(i);
      if (hit !== cur && buf) {
        parts.push(cur ? div().text_color(t.accent).child(buf) : div().child(buf));
        buf = "";
      }
      cur = hit;
      buf += ch;
    });
    if (buf) parts.push(cur ? div().text_color(t.accent).child(buf) : div().child(buf));
    return el.flex().children(parts);
  }

  row(t, r, i) {
    const on = i === this.at;
    const base = (id) =>
      h_flex().id(id).mx(4).px(10).gap(10).items_center().rounded(7).cursor_pointer()
        .when(on, (el) => el.bg(t.selected ?? t.hover))
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => {
          this.go(r);
          cx.notify();
        });

    if (r.kind === "head") {
      const w = r.w;
      const badge = h_flex().size(18).flex_none().rounded(5).bg(r.fill).items_center().justify_center()
        .text_size(10.5).font_bold().text_color("#ffffff").child([...w.name][0]?.toUpperCase() ?? "?");
      const sub = [w.branch, w.machine].filter(Boolean).join(" · ");
      return base(`cast-space-${w.id}`).pt(6).text_size(12.5)
        .child(badge)
        .child(this.lit(t, w.name, r.hits, div().flex_none().max_w(300).truncate().font_semibold().text_color(t.foreground)))
        .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.muted).child(sub))
        .when(Boolean(WORDS[w.status]), (el) => el.child(div().flex_none().text_size(11).text_color(t[w.status]).child(WORDS[w.status])))
        .child(div().flex_none().text_size(11).text_color(t.muted).child(`${w.tabs.length} tabs`));
    }

    if (r.kind === "pane") {
      const st = r.p.status;
      return base(`cast-pane-${r.p.pane}`).pl(62).text_size(12.5)
        .child(this.glyph(t, st))
        .child(agentIcon(t, r.p.program))
        .child(div().flex_1().min_w(0).truncate()
          .text_color(st === "idle" && !r.here ? idleText(t) : t.foreground)
          .when(r.here, (d) => d.font_semibold())
          .child(r.label))
        .when(Boolean(WORDS[st]), (el) => el.child(div().flex_none().text_size(11).text_color(t[st]).child(WORDS[st])))
        .child(div().flex_none().text_size(11).text_color(t.muted).child((r.p.program?.name ?? r.p.mod ?? "") + (r.team ? `  +${r.team}` : "")));
    }

    const st = r.ctx.status;
    const icon = r.one ? r.one.p.program : r.mine[0]?.program;
    const right = r.one
      ? (r.one.p.program?.name ?? r.one.p.mod ?? "") + (r.team ? `  +${r.team}` : "")
      : `${r.ctx.panes} panes`;
    return base(`cast-tab-${r.ctx.id}`).pl(38).text_size(12.8)
      .child(this.glyph(t, st))
      .child(agentIcon(t, icon))
      .child(this.lit(t, r.label, r.hits, div().flex_1().min_w(0).truncate()
        .text_color(st === "idle" && !r.here ? idleText(t) : t.foreground)
        .when(r.here, (d) => d.font_semibold())))
      .when(Boolean(WORDS[st]), (el) => el.child(div().flex_none().text_size(11).text_color(t[st]).child(WORDS[st])))
      .when(Boolean(right), (el) => el.child(div().flex_none().text_size(11).text_color(t.muted).child(right)));
  }

  // 줄마다 높이가 고정이라 위치를 직접 계산하고, 고른 줄이 보일 만큼만 스크롤한다.
  // 탭 줄을 고르면 그 스페이스 머리 줄도 보이게 한다.
  list(t, rows) {
    const h = (i) => H[rows[i].kind] ?? 32;
    const tops = [];
    let y = 0;
    rows.forEach((_r, i) => {
      tops.push(y);
      y += h(i);
    });
    const fixed = y > LIST_H;
    const maxScroll = Math.max(0, y - LIST_H);
    const sel = rows[this.at];
    if (sel) {
      let from = this.at;
      if (sel.kind === "tab" || sel.kind === "pane") while (from > 0 && rows[from].kind !== "head") from--;
      if (tops[this.at] + h(this.at) - tops[from] > LIST_H) from = this.at;
      if (tops[from] < this.scroll) this.scroll = tops[from];
      if (tops[this.at] + h(this.at) > this.scroll + LIST_H) this.scroll = tops[this.at] + h(this.at) - LIST_H;
    }
    this.scroll = Math.max(0, Math.min(this.scroll, maxScroll));
    const place = (el, i) => (fixed ? el.absolute().left(0).right(0).top(tops[i] - this.scroll).h(h(i)) : el.flex_none().h(h(i)));
    const visible = (i) => !fixed || (tops[i] + h(i) > this.scroll && tops[i] < this.scroll + LIST_H);
    const items = rows.map((r, i) => (visible(i) ? place(this.row(t, r, i), i) : null)).filter(Boolean);
    return div()
      .id("cast-rows")
      .relative()
      .when(fixed, (el) => el.h(LIST_H).overflow_hidden())
      .on_scroll_wheel((e, cx) => {
        this.scroll = Math.max(0, Math.min(this.scroll - e.delta.y, maxScroll));
        // 고른 줄이 휠을 따라가야 다음 그리기에서 스크롤이 되돌아가지 않는다.
        while (this.at < rows.length - 1 && tops[this.at] < this.scroll) this.at++;
        while (this.at > 0 && tops[this.at] + h(this.at) > this.scroll + LIST_H) this.at--;
        cx.notify();
      })
      .children(fixed ? items : [v_flex().children(items)]);
  }

  // 앞뒤 스페이스의 머리 줄로 옮긴다. 탭 줄에서 왼쪽을 누르면 그 탭이 속한 스페이스로 간다.
  // 끝에 닿으면 반대쪽 끝으로 돈다.
  jumpSpace(dir) {
    const heads = this.rows.map((r, i) => (r.kind === "head" ? i : -1)).filter((i) => i >= 0);
    if (!heads.length) return;
    this.at = dir > 0
      ? heads.find((i) => i > this.at) ?? heads[0]
      : heads.findLast((i) => i < this.at) ?? heads[heads.length - 1];
  }

  onKey(e, cx) {
    const k = e.keystroke;
    if (k === "escape") {
      if (this.text) this.input.set_value("");
      else this.dismiss();
    } else if (k === "ctrl-c") this.dismiss();
    else if (k === "down" || k === "ctrl-n" || k === "ctrl-j") this.move(1);
    else if (k === "up" || k === "ctrl-p" || k === "ctrl-k") this.move(-1);
    else if (k === "left" || k === "right") this.jumpSpace(k === "right" ? 1 : -1);
    else if (k === "pagedown") this.move(PAGE);
    else if (k === "pageup") this.move(-PAGE);
    else return;
    cx.stop_propagation();
    cx.notify();
  }

  render() {
    if (!props()?.overlay) return div();
    const t = theme();
    const rows = this.build(t);
    this.rows = rows;
    // 처음 열 때는 지금 있는 탭을 고른다.
    if (this.at === null) {
      const pane = rows.findIndex((r) => r.kind === "pane" && r.here);
      this.at = Math.max(0, pane >= 0 ? pane : rows.findIndex((r) => r.kind === "tab" && r.here));
    }
    this.at = Math.min(this.at, rows.length - 1);
    if (rows[this.at] && !pickable(rows[this.at])) this.move(1);
    return v_flex()
      .id("cast")
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.onKey(e, cx))
      .w_full()
      .min_h(0)
      .p(18)
      .gap(10)
      .bg(t.popover)
      .rounded(14)
      .border(focusWidth())
      .border_color(t.accent)
      .shadow_lg()
      .child(h_flex().items_center()
        .child(div().flex_1().text_size(15).font_semibold().text_color(t.foreground).child("Go to…"))
        .child(div().text_size(11).text_color(t.muted).child("Esc")))
      .child(
        h_flex().h(36).flex_none().px(10).gap(10).items_center().rounded(9).border_1().border_color(t.accent).bg(t.background)
          .child(svg("mods/workspace-chrome/search.svg").size(15).text_color(t.muted))
          .child(Input.new(this.input).flex_1().h_full().text_size(12.8).text_color(t.foreground)),
      )
      .child(rows.length
        ? this.list(t, rows)
        : div().px(16).py(14).text_size(13).text_color(t.muted).child(this.text ? `Nothing matches "${this.text}".` : "Nothing here."))
      .child(h_flex().px(4).gap(16).text_size(11).text_color(t.muted)
        .child(div().flex_1().min_w(0).truncate().child("↵ go   ↑↓ move   ←→ space"))
        .child(div().flex_none().child("Esc clear · close")));
  }
}
