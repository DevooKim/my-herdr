// Workspace spaces: stable color marks, worktrees under their checkout,
// grouped by machine when more than one is known. After a space's name, the repo
// its first terminal is in now, only where unusual: branch, ahead/behind.
// 스페이스마다 접을 수 있고, 펼치면 그 안의 에이전트와 터미널을 파일 트리처럼 보여 준다.
// 탭은 줄로 나누지 않는다. 탭의 첫 pane이 한 줄이 되고, 같은 탭의 나머지 pane은 그 아래 한 단계 들여 둔다.
// Click to switch, right-click for its menu, drag to reorder.
// 머신 선택 칩은 스페이스 목록 바로 위 줄에 새 스페이스 버튼과 나란히 놓인다. rail로 접히면 세로로 쌓인다.
// props.slot이 "top"인 copy는 사이드바 맨 위 줄에 들어가 창 버튼 자리만 비워 둔다.

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle, InputState, Input } from "gpui-base";
import { spaces, machines, panes, run, openOverlay, exec, hc, theme, shared, setShared, watchFolder, window, layout, agents, terminals, setAgentOrder, knownAgents, checking, props } from "herdr";

// Drops what an agent puts before its title: a status glyph or spinner and the separator after it,
// and Codex's blinking "[ ! ] " / "[ . ] " mark. Stops at an opening bracket or quote.
const cleanTitle = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();

function programIcon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// Where a space is now: its first terminal's live folder, else where it was made.
// `ps`: panes(), read once by the caller (each read copies every pane).
function place(s, ps) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}
const rowHeight = ({ tree }) => (tree ? 28 : 30);
const RAIL_CELL = 32;
// 목록에 보여 줄 머신. null은 이 컴퓨터다.
const SELECTED = "machines.selected";
// 이 컴퓨터에 붙인 이름. 칩을 두 번 눌러 바꾸고, 비우면 기본 이름으로 돌아간다.
const LOCAL_NAME = "machines.localName";
const LOCAL_DEFAULT = "This computer";
const localName = () => shared(LOCAL_NAME) || LOCAL_DEFAULT;
// A space's name and its git tail never shrink below this, so a short one ("api")
// stays readable instead of turning into an ellipsis next to a long branch.
const SIDE_MIN = 48;
const railCell = (el) => h_flex().flex_none().justify_center().child(el);
const where = (s, ps) => JSON.stringify([s.machine ?? null, place(s, ps)]);
const base = (path) => path.replace(/\/+$/, "").split("/").pop();
// A repo's name from its git folder: the folder holding .git, a bare repo's own
// name, or the folder holding a hidden bare repo (<project>/.bare).
const repoName = (common) => {
  if (common.endsWith("/.git")) return base(common.slice(0, -5));
  const own = base(common);
  return own === ".bare" ? base(common.slice(0, -own.length - 1)) : own.replace(/\.git$/, "");
};
// Changes made outside Herdr (an editor's save, a commit in another app): looked
// for this often, in repos the list shows, while the window is in front.
const FALLBACK = 60000;
// Places looked at together (two git runs each). All at once, a few hundred spaces
// run out of the app's open files (256 when started from the Dock on macOS) or
// past a machine core's 16 running execs, and those spaces wait for FALLBACK.
const AT_ONCE = 6;

// 접힘 상태: { [id]: true(접힘) | false(펼침) }. 기록이 없는 스페이스는 활성일 때만 펼친다.
const SPACE_FOLD = "space.folded";
const spaceFolded = (w) => (shared(SPACE_FOLD) ?? {})[w.id] ?? !w.active;
function toggleFold(key, id, now) {
  setShared(key, { ...(shared(key) ?? {}), [id]: !now });
}

// 트리 안내선 한 칸. 세로선은 위 단계 줄의 아이콘 가운데를 지나야 한다.
//   첫 칸: 스페이스 색 표시 가운데(줄 왼쪽에서 17~18px) 아래를 지난다. 1px 선의 가운데와 맞도록 색 표시는 홀수 너비로 둔다.
//   다음 칸부터: pane 줄의 아이콘이 칸 끝에서 16px 오른쪽에 있으므로(테두리·여백 포함), 칸 너비를 그만큼 넓혀
//   세로선이 바로 위 pane 아이콘 가운데 아래로 오게 한다.
//   "pipe": 위아래로 이어짐  "tee": 이어지면서 오른쪽으로 갈라짐  "elbow": 여기서 끝나며 오른쪽으로 꺾임  "blank": 빈칸
const GUIDE_FIRST = { w: 14, line: 7 };
const GUIDE_NEXT = { w: 23, line: 16 };
function guide(kind, h, color, { w, line }) {
  const cell = div().relative().w(w).h(h).flex_none();
  if (kind === "blank") return cell;
  const half = Math.floor(h / 2);
  return cell
    .child(div().absolute().left(line).top(0).w(1).h(kind === "elbow" ? half : h).bg(color))
    .when(kind !== "pipe", (el) => el.child(div().absolute().left(line).top(half).w(w - line).h(1).bg(color)));
}

// ancestors: 위 단계마다 세로선이 이어지는지. last: 이 줄이 형제 중 마지막인지.
function guides(ancestors, last, h, color) {
  const size = (i) => (i === 0 ? GUIDE_FIRST : GUIDE_NEXT);
  return h_flex().flex_none().h(h)
    .children(ancestors.map((more, i) => guide(more ? "pipe" : "blank", h, color, size(i))))
    .child(guide(last ? "elbow" : "tee", h, color, size(ancestors.length)));
}

// Both runs, finished: a place isn't done while one of its runs still holds a slot.
async function both(a, b) {
  const done = await Promise.allSettled([a, b]);
  const failed = done.find((d) => d.status === "rejected");
  if (failed) throw failed.reason;
  return done.map((d) => d.value);
}

// What a stored color name looks like on a space mark (the same in every mod
// that draws space marks): one strong color per hue, light and dark alike.
const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };

// A space speaks up only when something in it needs you.
export function glyph(status) {
  return status === "blocked" || status === "done" ? "●" : "·";
}

export function tone(t, status) {
  return t[status] ?? t.unknown;
}

export default class Spaces extends View {
  init(_props, cx) {
    this.top = props()?.slot === "top";
    if (this.top) return;
    this.git = {}; // where() -> { name, branch, ahead, behind, repo, linked }, null: not a repo
    this.checked = {}; // where() -> when it was last looked at
    this.unsure = new Set(); // where()s git couldn't answer for (a machine away)
    this.pending = new Set(); // where()s to look at next
    this.busy = {}; // pane -> an agent working or a program in front of its shell
    this.ready = {}; // machine -> its layout was readable at the last look
    this.at = {}; // space -> its where() at the last look
    this.watching = new Map(); // local repos' pending folder watches
    // Spaces made while this runs wait (at most a moment) for their git, so a
    // worktree appears under its repo instead of jumping there.
    this.shown = new Set(spaces().map((s) => s.id));
    this.born = {};
    this.pressed = null;
    this.over = null;
    this.scroll = ScrollHandle.new(); // the list's position: the active space is brought into view through it
    this.activeAt = -1; // the active space's place among the list's children (headers and rows), -1 when not drawn
    this.machines = [];
    try {
      this.reconnecting = JSON.parse(localStorage.getItem("machines.reconnecting") ?? "{}");
      if (!this.reconnecting || typeof this.reconnecting !== "object" || Array.isArray(this.reconnecting)) this.reconnecting = {};
      for (const state of Object.values(this.reconnecting)) state.busy = false;
    } catch { this.reconnecting = {}; }
    if (!checking()) {
      // 예전에는 고른 머신을 localStorage에 두었다.
      const old = localStorage.getItem("machines.selected");
      if (old !== null) {
        try { setShared(SELECTED, JSON.parse(old)); } catch {}
        localStorage.removeItem("machines.selected");
      }
    }
    this.lastActive = spaces().find((s) => s.active)?.id;
    this.lastSpaces = spaces();
    this.refreshMachines(cx);
    // program.agent turns true only once an agent reports its status; the agent menu's
    // programs (pi, codex, ...) count as agents from the start.
    this.agentKeys = new Set();
    if (!checking()) cx.spawn(async (cx) => {
      try { this.agentKeys = new Set((await knownAgents()).map((a) => a.key)); cx.notify(); } catch {}
    });
    cx.timer.every(15000, cx => this.refreshMachines(cx));
    // Refresh only when the refs could have changed (see `due`).
    cx.timer.every(250, (cx) => this.checkNew(cx));
  }

  checkNew(cx) {
    const now = Date.now();
    const sp = spaces();
    for (const s of sp) if (!this.shown.has(s.id)) this.born[s.id] ??= now;
    const due = this.due(now, sp, panes());
    if (due.size) this.refreshGit(due, cx);
    if (sp.some((s) => !this.shown.has(s.id)) || this.orderingDue(now)) cx.notify();
  }

  // Places whose git could have changed: new ones (a new space, a cd), where a
  // command or an agent's turn just ended (a checkout, a commit, edits), those on
  // a machine that is back, and repos in view whose fallback is due.
  due(now, sp, ps) {
    // Moved there: what it knew of that place may be old.
    const at = {};
    for (const s of sp) at[s.id] = where(s, ps);
    const keys = new Set(Object.values(at).filter((k) => JSON.parse(k)[1]));
    for (const k of Object.keys(this.git)) if (!keys.has(k)) {
      delete this.git[k];
      delete this.checked[k];
      this.unsure.delete(k);
    }
    const repos = new Set(Object.values(this.git).filter(Boolean).map((g) => g.repo));
    for (const [repo, pending] of this.watching) if (!repos.has(JSON.stringify([null, repo]))) {
      this.watching.delete(repo);
      pending.cancel();
    }
    const due = new Set([...keys].filter((k) => !(k in this.git)));
    for (const [id, k] of Object.entries(at)) if (this.at[id] && this.at[id] !== k && keys.has(k)) due.add(k);
    this.at = at;
    const spaceOf = {};
    for (const s of sp) for (const t of s.tabs ?? []) spaceOf[t.id] = s;
    const busy = {};
    for (const p of ps) {
      if (!p.terminal || !spaceOf[p.tab]) continue;
      busy[p.pane] = p.status === "working" || !(p.program?.shell || p.program?.agent);
      if (this.busy[p.pane] && !busy[p.pane]) this.sameRepo(at[spaceOf[p.tab].id], keys).forEach((k) => due.add(k));
    }
    this.busy = busy;
    for (const m of machines()) {
      const ready = m.layout === "ready";
      if (ready && this.ready[m.name] === false) for (const k of keys) if (JSON.parse(k)[0] === m.name) due.add(k);
      this.ready[m.name] = ready;
    }
    if (window().active) {
      for (const k of keys) {
        const asks = this.git[k] || this.unsure.has(k);
        if (asks && JSON.parse(k)[0] === this.selectedMachine() && now - (this.checked[k] ?? 0) > FALLBACK) due.add(k);
      }
    }
    return due;
  }

  // `key` and the other places in its repo (a commit there moves their ahead/behind).
  sameRepo(key, keys) {
    const repo = this.git[key]?.repo;
    return [key, ...(repo ? [...keys].filter((k) => this.git[k]?.repo === repo) : [])];
  }

  refreshMachines(cx) {
    cx.spawn(async cx => {
      try { const r = await hc(["machine", "ls", "--json"]); if (r.code === 0) this.machines = (JSON.parse(r.stdout).machines ?? []).filter((m) => !m.temporary); } catch {}
      cx.notify();
    });
  }

  rebuilt(machine) {
    return machine?.state === "unreachable" && /^a different core answers there \("[^"]+"\)$/.test(machine.why ?? "");
  }

  reconnect(machine, cx) {
    const name = machine.name;
    if (this.reconnecting[name]?.busy) return;
    const state = this.reconnecting[name] ??= { machine, removed: false };
    state.busy = true;
    state.error = null;
    localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
    cx.notify();
    cx.spawn(async cx => {
      try {
        const ask = async args => {
          const r = await hc([...args, "--json"]);
          if (r.code !== 0) {
            let error;
            try { error = JSON.parse(r.stdout || r.stderr).error?.message; } catch {}
            throw new Error(error || r.stderr || r.stdout || "Couldn't connect.");
          }
        };
        if (!state.removed) {
          await ask(["machine", "rm", name]);
          state.removed = true;
          localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
        }
        const args = ["machine", "add"];
        if (machine.via) args.push("--via", machine.target);
        else args.push(machine.target);
        args.push("--name", name);
        if (machine.session) args.push("--session", machine.session);
        if (machine.temporary) args.push("--temp");
        await ask(args);
        delete this.reconnecting[name];
      } catch (e) {
        state.error = String(e.message ?? e);
        state.busy = false;
      }
      localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
      this.refreshMachines(cx);
      cx.notify();
    });
  }

  // One look at a time, each place once however often it was asked for meanwhile.
  refreshGit(keys, cx) {
    for (const k of keys) this.pending.add(k);
    if (this.refreshing) return;
    this.refreshing = true;
    cx.spawn(async (cx) => {
      while (this.pending.size) {
        const keys = [...this.pending];
        this.pending.clear();
        let next = 0;
        await Promise.all(Array.from({ length: Math.min(AT_ONCE, keys.length) }, async () => {
          while (next < keys.length) await this.check(keys[next++], cx);
        }));
      }
      this.refreshing = false;
      cx.notify();
    });
  }

  // One place's git: branch, ahead/behind, its repo.
  async check(key, cx) {
    const [on, cwd] = JSON.parse(key);
    this.checked[key] = Date.now();
    this.unsure.delete(key);
    try {
      // Ref-only reads avoid scanning the worktree or waking its index watch.
      // Two reads: a folder name may itself contain a newline.
      const [r, common] = await both(
        exec("git", ["rev-parse", "--path-format=absolute", "--show-toplevel"], { cwd, on }),
        exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, on }),
      );
      if (r.code !== 0 || common.code !== 0) {
        // Only git's own "no" is remembered as no repo; anything else is asked again.
        if (!/not a git repository/i.test(r.code !== 0 ? r.stderr : common.stderr)) {
          this.unsure.add(key);
          this.git[key] ??= null;
        } else this.git[key] = null;
        return;
      }
      // The repo's own .git folder names it; a worktree's top differs from it.
      const top = r.stdout.replace(/\n$/, ""), repo = common.stdout.replace(/\n$/, "");
      const [branch, counts] = await both(
        exec("git", ["symbolic-ref", "-q", "HEAD"], { cwd, on }),
        exec("git", ["rev-list", "--left-right", "--count", "HEAD...@{upstream}"], { cwd, on }),
      );
      const name = repoName(repo);
      const [ahead, behind] = counts.code === 0 ? counts.stdout.trim().split(/\s+/).map(Number) : [0, 0];
      const info = { name, branch: branch.code === 0 ? branch.stdout.trim().replace(/^refs\/heads\//, "") : "(detached)", ahead, behind, repo: JSON.stringify([on, repo]), linked: repo !== `${top}/.git` };
      this.git[key] = info;
      if (!on) this.watch(repo, cx);
    } catch {
      // Couldn't ask (the machine is away): keep what it showed, look again later.
      this.git[key] ??= null;
      this.unsure.add(key);
    }
  }

  watch(repo, cx) {
    if (this.watching.has(repo)) return;
    const pending = watchFolder(repo);
    this.watching.set(repo, pending);
    cx.spawn(async (cx) => {
      let current = pending;
      try {
        for (;;) {
          await current;
          if (this.watching.get(repo) !== current) return;
          const mine = JSON.stringify([null, repo]);
          const keys = Object.keys(this.git).filter((k) => this.git[k]?.repo === mine);
          if (!keys.length) break;
          this.refreshGit(keys, cx);
          current = watchFolder(repo);
          this.watching.set(repo, current);
        }
      } catch {}
      if (this.watching.get(repo) === current) this.watching.delete(repo);
    });
  }

  menu(w) {
    // A popup is as tall as its items; height is only the most.
    openOverlay({ mod: "menu", kind: "popup", width: 200, height: 260, props: { tab: "space", target: { id: w.id } } });
  }

  orderingDue(now) {
    return this.ordering && now - this.ordering.at >= 1000
      && this.ordering.machines.every(name => machines().some(m => m.name === name && m.layout === "ready"));
  }

  // Spaces in order, each worktree space moved under its main checkout's.
  ordered() {
    const sp = spaces(), ps = panes();
    const ready = (w) => this.shown.has(w.id) || where(w, ps) in this.git || Date.now() - (this.born[w.id] ??= Date.now()) > 1500;
    for (const w of sp) if (!this.shown.has(w.id) && ready(w)) this.shown.add(w.id);
    const list = sp.map((w, i) => ({ w, i, g: this.git[where(w, ps)] ?? null }));
    const mains = new Set(list.filter((r) => r.g && !r.g.linked).map((r) => r.g.repo));
    const nested = (r) => r.g?.linked && mains.has(r.g.repo);
    const out = [];
    const placed = new Set(); // repos whose worktrees are listed (under the first of its spaces)
    for (const r of list) {
      if (nested(r)) continue;
      out.push({ ...r, tree: null, kids: 0 });
      if (!r.g || r.g.linked || placed.has(r.g.repo)) continue;
      placed.add(r.g.repo);
      const kids = list.filter((k) => nested(k) && k.g.repo === r.g.repo);
      out[out.length - 1].kids = kids.length;
      kids.forEach((k, n) => out.push({ ...k, tree: n === kids.length - 1 ? "└─" : "├─" }));
    }
    // Simulate the batch so later indexes include earlier moves. An attempted
    // write can lose a sync conflict: allow the echo to settle before retrying.
    const order = sp.map(w => w.id);
    const target = out.map(r => r.w.id);
    const key = JSON.stringify([order, target, machines()]);
    if (order.every((id, i) => id === target[i])) {
      this.ordering = null;
    } else if (this.ordering?.key !== key || this.orderingDue(Date.now())) {
      const moved = new Set();
      this.ordering = { key, at: Date.now(), machines: [] };
      for (let i = 0; i < out.length; i++) {
        const from = order.indexOf(out[i].w.id);
        if (from === i) continue;
        run("space.move", { id: out[i].w.id, index: i + 1 });
        moved.add(out[i].w.machine ?? null);
        order.splice(i, 0, order.splice(from, 1)[0]);
      }
      this.ordering.machines = [...moved];
    }
    return out.filter(r => this.shown.has(r.w.id));
  }

  // 이 컴퓨터(null)와 알려진 원격 머신들. 스페이스가 남아 있거나 다시 연결하는 중인 머신도 넣는다.
  machineNames() {
    const remote = new Set([...spaces().map((s) => s.machine).filter(Boolean), ...this.machines.map((m) => m.name), ...Object.keys(this.reconnecting)]);
    return [null, ...[...remote].sort()];
  }

  // 고른 머신이 사라지면 이 컴퓨터로 돌아간다.
  selectedMachine() {
    const selected = shared(SELECTED) ?? null;
    return this.machineNames().includes(selected) ? selected : null;
  }

  select(m) {
    setShared(SELECTED, m);
  }

  machineInfo(m) {
    const repair = this.reconnecting[m];
    const machine = this.machines.find((k) => k.name === m) ?? repair?.machine;
    return {
      repair,
      machine,
      connected: !m || machine?.state === "connected",
      rebuilt: this.rebuilt(machine) || !!repair,
      login: machine?.state === "needs_login" ? `hc machine login ${m}` : null,
    };
  }

  startRename(cx) {
    const value = shared(LOCAL_NAME) ?? "";
    this.input = InputState.new({ value, placeholder: LOCAL_DEFAULT });
    this.input.set_selected_range({ start: 0, end: value.length });
    this.inputFocused = false;
    this.input.on("submit", (_e, cx) => this.finishRename(true, cx));
    this.input.on("focus", () => { this.inputFocused = true; });
    this.input.on("blur", (_e, cx) => { if (this.inputFocused) this.finishRename(true, cx); });
    cx.notify();
    // Input은 다음 render 뒤에야 생긴다.
    cx.timer.after(30, () => this.input?.focus());
  }

  finishRename(commit, cx) {
    if (!this.input) return;
    if (commit) setShared(LOCAL_NAME, this.input.value().trim() || null);
    this.input = null;
    cx.notify();
  }

  // 머신 하나의 칩. `rail`: 사이드바가 rail로 접혀 있다.
  chip(t, m, rail) {
    if (!rail && m === null && this.input) return h_flex().id("machine-rename").flex_1().min_w(0).h(24).items_center()
      .on_key_down((e, cx) => { if (e.key === "escape") { cx.stop_propagation(); this.finishRename(false, cx); } })
      .child(Input.new(this.input).flex_1().min_w(0).h(22).px(6).rounded(5).border_1().border_color(t.accent).bg(t.background).text_size(11.5).text_color(t.foreground));
    const { machine, connected, login } = this.machineInfo(m);
    const on = m === this.selectedMachine();
    const icon = svg(`mods/workspace-chrome/${m ? "server" : "monitor"}.svg`).size(13).flex_none();
    const dot = div().size(6).rounded(3).flex_none().bg(connected ? t.ansi2 : t.dim);
    const state = connected ? "connected" : (machine?.state ?? "asleep").replace(/_/g, " ");
    return h_flex().id(`machine-${m ?? "local"}`).h(24).gap(6).items_center().rounded(6).text_size(11.5)
      .cursor_pointer()
      .text_color(on ? t.foreground : t.muted)
      .when(on, (el) => el.bg(`${t.accent.slice(0, 7)}1a`))
      .when(!on, (el) => el.hover((s) => s.bg(t.hover).text_color(t.foreground)))
      .on_click((e, cx) => {
        if (rail && login && on) { run("app.settings", { section: "machines" }); return; }
        if (!rail && m === null && e.click_count >= 2) { this.startRename(cx); return; }
        this.select(m);
        cx.notify();
      })
      .when(rail, (el) => el.flex_none().w(RAIL_CELL).justify_center()
        .tooltip(login ? `${m} needs a login: run ${login}` : m ? `${m} · ${state}` : localName())
        .child(div().relative().flex_none().child(icon)
          .when(Boolean(m), (el) => el.child(dot.absolute().right(-3).bottom(-2).border_1().border_color(t.chrome)))))
      // 칩들이 줄을 같은 너비로 나눠 채운다. 머신이 많으면 이름이 잘린다.
      .when(!rail, (el) => el.flex_1().min_w(0).justify_center().px(6).child(icon).child(div().min_w(0).truncate().child(m ?? localName()))
        .when(Boolean(m), (el) => el.child(dot)));
  }

  // 스페이스 목록 위에 놓는 것: 접힌 rail에서는 머신 선택 칩들, 펼쳤을 때는 고른 머신에 손볼 것이 있을 때의 안내.
  picker(t, collapsed) {
    const sel = this.selectedMachine();
    if (collapsed) return v_flex().flex_none().border_b(2).border_color(t.border)
      .child(v_flex().flex_none().items_center().gap(2).py(4).children(this.machineNames().map((m) => this.chip(t, m, true))));
    if (!sel) return null;

    const { repair, machine, connected, rebuilt, login } = this.machineInfo(sel);
    const notes = [];
    if (machine?.keeps_running_after_logout === false) notes.push(h_flex().id(`machine-logout-${sel}`).gap(5).items_center()
      .text_color(t.blocked).cursor_pointer().tooltip("Agents stop when you disconnect. Click for the fix.")
      .on_click(() => openOverlay({ mod: "machine-add", kind: "dialog", width: 560 }))
      .child("⚠").child("Agents stop when you disconnect"));
    if (!connected && !rebuilt && !login) notes.push(div().text_color(t.dim).child((machine?.state ?? "asleep").replace(/_/g, " ")));
    if (rebuilt) notes.push(h_flex().gap(5).items_center()
      .child(div().flex_1().min_w(0).truncate().text_color(repair?.error ? t.blocked : t.dim).child(repair?.error || "This machine was rebuilt or replaced."))
      .child(div().id(`machine-connect-${sel}`).flex_none().text_color(t.muted).cursor_pointer()
        .hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => this.reconnect(machine, cx))
        .child(repair?.busy ? "Connecting…" : "Connect")));
    if (login) notes.push(v_flex().gap(3)
      .child(div().text_color(t.blocked).child("needs a login: run"))
      .child(h_flex().gap(5).items_center()
        .child(div().flex_1().min_w(0).truncate().tooltip(login).text_color(t.muted).child(login))
        .child(div().id(`machine-login-copy-${sel}`).flex_none().px(5).py(2).rounded(4)
          .text_color(t.foreground).bg(t.raised).cursor_pointer().hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => { cx.write_to_clipboard(login); this.copiedLogin = login; cx.notify(); })
          .child(this.copiedLogin === login ? "Copied" : "Copy"))));
    if (!notes.length) return null;
    return v_flex().flex_none().px(16).pt(4).gap(4).text_size(11).children(notes);
  }

  // 고른 머신의 스페이스만 그린다.
  grouped(t, collapsed) {
    const rows = this.ordered();
    this.rows = rows;
    const draw = (r) => (collapsed ? this.compact(r, t) : this.withTree(r, t));
    // 목록은 직접 자식 단위로 스크롤하므로, 활성 스페이스가 몇 번째 자식인지 기억한다.
    this.activeAt = -1;
    const m = this.selectedMachine();
    const { rebuilt } = this.machineInfo(m);
    if (rebuilt) return [];
    const mine = rows.filter((r) => (r.w.machine ?? null) === m);
    if (mine.length) {
      this.activeAt = mine.findIndex((r) => r.w.active);
      return mine.map(draw);
    }
    const layout = machines().find((k) => k.name === m)?.layout;
    const loading = layout === "loading" || (!layout && this.machines.some((k) => k.name === m && k.state === "connected"))
      || spaces().some((s) => (s.machine ?? null) === m && !this.shown.has(s.id));
    if (loading) return [h_flex().id(`machine-loading-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).items_center()
      .when(collapsed, (el) => el.justify_center()).text_size(12).text_color(t.dim).child(collapsed ? "…" : "Loading…")];
    const empty = h_flex().id(`machine-new-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().rounded(7)
      .text_size(12).text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click(() => run("space.new", { machine: m ?? "" }))
      .when(collapsed, (el) => el.w(RAIL_CELL).rounded(6).justify_center().tooltip(`New space on ${m ?? localName()}`)
        .child(h_flex().size(18).rounded(5).border_1().border_color(t.dim).items_center().justify_center()
          .child(svg("mods/workspace-chrome/plus.svg").size(10))))
      .when(!collapsed, (el) => el.mt(8).child(svg("mods/workspace-chrome/plus.svg").size(12)).child("New space"));
    return [collapsed ? railCell(empty) : empty];
  }

  // The branch after the name: "spike \u21912 \u21931". It goes when the name already
  // says it (a worktree is named after its branch). When the row is full, it
  // and the name both start from their text's width and give way in proportion.
  gitTail(g, tree, name, t) {
    const raw = g.branch ?? "detached";
    const where = raw.toLowerCase() === name.toLowerCase() ? "" : raw;
    // 자리가 모자라면 스페이스 이름보다 브랜치가 먼저 줄어든다. 브랜치가 최소 너비에 닿은 뒤에야 이름이 줄어든다.
    return h_flex()
      .flex_auto()
      .flex_shrink(100)
      .min_w(where ? SIDE_MIN : 0)
      .gap(5)
      .justify_end()
      .items_center()
      .text_size(11.5)
      .text_color(t.dim)
      .when(Boolean(where), (el) => el.child(div().min_w(0).truncate().child(where)))
      .when(g.ahead > 0, (el) => el.child(div().flex_none().text_color(t.ansi2).child(`\u2191${g.ahead}`)))
      .when(g.behind > 0, (el) => el.child(div().flex_none().text_color(t.ansi1).child(`\u2193${g.behind}`)));
  }

  row({ w, i, g, tree }, t) {
    const on = w.active;
    const fromIndex = this.pressed === null ? -1 : spaces().findIndex(s => s.id === this.pressed);
    const colors = shared("space.colors") ?? {};
    const color = colors[w.id] ?? "ansi6";
    const fill = color.startsWith("#") ? color : (MARK[color] ?? t[color]);
    return v_flex()
      .relative()
      .id(`space-${w.id}`)
      .px(8)
      .h(rowHeight({ tree }))
      .flex_none()
      .justify_center()
      .rounded(8)
      // 선택된 스페이스는 회색 대신 강조색을 옅게(약 10%) 깔아 구분한다.
      .when(on, (el) => el.bg(`${t.accent.slice(0, 7)}1a`))
      .when(!on, (el) => el.hover((s) => s.bg(t.hover)))
      .when(this.pressed === w.id && this.over !== w.id, (el) => el.opacity(0.5))
      .when(this.pressed !== null && this.over === w.id && this.pressed !== w.id, (el) => el.child(
        div().absolute().left(0).right(0).h(2).bg(t.accent)
          .when(fromIndex < i, line => line.bottom(0))
          .when(fromIndex > i, line => line.top(0)),
      ))
      .on_mouse_down("left", () => {
        this.pressed = w.id;
        this.over = w.id;
      })
      .on_mouse_move((_e, cx) => {
        const source = spaces().find(s => s.id === this.pressed);
        const over = source && (source.machine ?? null) === (w.machine ?? null) ? w.id : null;
        if (this.pressed !== null && this.over !== over) {
          this.over = over;
          cx.notify();
        }
      })
      .on_mouse_up("left", (_e, cx) => {
        const from = this.pressed;
        const over = this.over;
        this.pressed = null;
        this.over = null;
        if (from !== null && over === w.id && from !== w.id) {
          const index = spaces().findIndex(s => s.id === w.id);
          if (index !== -1) run("space.move", { id: from, index: index + 1 });
        } else if (from === w.id) {
          toggleFold(SPACE_FOLD, w.id, spaceFolded(w));
          run("space.select", { id: w.id });
        }
        cx.notify();
      })
      .on_mouse_down("right", () => this.menu(w))
      .child(
        h_flex()
          .gap(9)
          .items_center()
          .when(Boolean(tree), el => el.child(guides([], tree === "└─", rowHeight({ tree }), t.dim).ml(2)))
          .when(Boolean(tree), el => el.child(svg("mods/workspace-chrome/branch.svg").size(13).flex_none().text_color(t.dim)))
          .when(!tree, el => el.child(h_flex().w(18).h(18).flex_none().items_center().child(div().ml(4).size(11).rounded(3).bg(fill))))
          .child(div().flex_initial().min_w(SIDE_MIN).truncate().text_color(t.foreground).child(w.name))
          .child(g ? this.gitTail(g, tree, w.name, t) : div().flex_1())
          .when(spaceFolded(w) && Boolean(w.status) && w.status !== "idle", el => el.child(this.agentStatus(t, { status: w.status })))
          .child(this.chevron(`space-fold-${w.id}`, spaceFolded(w), () => toggleFold(SPACE_FOLD, w.id, spaceFolded(w)), t)),
      );
  }

  // 접기 버튼. 행을 누르는 동작(선택·드래그)과 겹치지 않게 누름을 여기서 멈춘다.
  chevron(id, folded, toggle, t) {
    return div().id(id).size(14).flex_none().flex().items_center().justify_center().rounded(3).text_color(t.dim)
      .hover((s) => s.text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); toggle(); cx.notify(); })
      .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11));
  }


  // 스페이스 줄과, 펼쳐져 있으면 그 아래 pane 트리.
  // 정리해 둔(settled) 탭은 사람이 봐야 할 때만 보여 준다.
  // 워크트리 스페이스는 메인 스페이스의 자식이라, 메인의 pane 줄은 뒤에 워크트리가 있으면 마지막이 아니다.
  withTree(r, t) {
    const list = this.agentsBySpace.get(r.w.id) ?? [];
    const tabs = (r.w.tabs ?? []).filter((tab) => !tab.settled || tab.status === "blocked" || tab.status === "done");
    const groups = tabs.map((tab) => list.filter((a) => a.tab === tab.id)).filter((g) => g.length);
    // 워크트리 스페이스의 pane은 메인 스페이스 세로선 한 칸 안쪽에서 시작한다.
    const base = r.tree ? [r.tree === "├─"] : [];
    const more = !r.tree && r.kids > 0;
    const rows = [];
    // 줄마다 그 터미널이 띄운 백그라운드 하위 에이전트를 한 단계 들여 바로 아래에 둔다.
    const kidsOf = (a) => (this.background.get(a.address) ?? []).map((k) => ({ a: k, under: true, kids: kidsOf(k) }));
    const draw = (node, ancestors, last) => {
      rows.push(this.agentRow(node.a, r.w, t, guides(ancestors, last, 26, t.dim), node.under));
      node.kids.forEach((k, i) => draw(k, [...ancestors, !last], i === node.kids.length - 1));
    };
    if (!spaceFolded(r.w)) groups.forEach((group, gi) => {
      const [first, ...rest] = group;
      const kids = [...kidsOf(first), ...rest.map((a) => ({ a, under: true, kids: kidsOf(a) }))];
      draw({ a: first, under: false, kids }, base, gi === groups.length - 1 && !more);
    });
    // 스페이스 사이 간격. 워크트리 스페이스는 메인 스페이스의 가지라 띄우지 않는다.
    return v_flex().flex_none().when(!r.tree, (el) => el.pt(8)).child(this.row(r, t)).children(rows);
  }

  // underTab: 탭의 첫 pane이 아니면 탭 이름 대신 pane 자체의 제목을 쓴다.
  agentLabel(a, space, underTab) {
    if (a.background) return a.name || a.program?.name || a.address;
    const tab = underTab ? null : space.tabs?.find((x) => x.id === a.tab);
    if (a.plain) {
      if (tab?.named && tab.name !== a.program?.name) return tab.name;
      const live = cleanTitle(a.title);
      const path = /^[~/]|^[A-Za-z]:\\/.test(live);
      return (!path && live && live !== a.program?.name && live !== a.address && live) || (a.cwd ? base(a.cwd) : "") || a.program?.name || a.address;
    }
    if (tab?.named && tab.name !== a.program?.name) return tab.name;
    const live = cleanTitle(a.title);
    const path = /^[~/]|^[A-Za-z]:\\/.test((a.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
    if (live && live !== a.address && live !== a.program?.name && !path && !live.includes("@")) return live;
    return tab?.name && !/^\d+$/.test(tab.name) ? tab.name : a.program?.name || a.address;
  }

  agentStatus(t, a) {
    if (a.status === "working") return svg("mods/my-workspace-chrome/spinner.svg").size(12).mx(1).flex_none().text_color(t.working).spin(1200);
    if (a.status === "blocked") return div().flex_none().px(6).h(18).rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).flex().items_center().child("Needs you");
    if (a.status === "idle" || !a.status) return div().size(7).mx(3).flex_none().rounded(4).border(1.5).border_color(t.idle ?? t.dim);
    return div().size(7).mx(3).flex_none().rounded(4).bg(a.status === "done" ? (t.done ?? t.dim) : t.dim + "00");
  }

  // 안내선은 강조 밖에 두고, 오른쪽 내용 칸만 강조한다.
  // 활성 스페이스에서 포커스된 pane 하나만 테두리로 표시한다.
  agentRow(a, space, t, tree, underTab = false) {
    const idle = a.status === "idle" || !a.status;
    const current = space.active && a.focused;
    const body = h_flex()
      .flex_1()
      .min_w(0)
      .h(24)
      .px(6)
      .gap(8)
      .items_center()
      .rounded(6)
      .border_1()
      .border_color(current ? t.accent : "#00000000")
      .when(!current, (el) => el.hover((s) => s.bg(t.hover)))
      .when(a.background || a.sub, (el) => el.child(div().flex_none().text_color(t.dim).child(a.background ? "(b)" : "(p)")))
      .when(Boolean(a.program?.icon), (el) => el.child(programIcon(a.program, 14, t.foreground)))
      .child(div().flex_1().min_w(0).truncate().text_color(idle ? t.muted : t.foreground).child(this.agentLabel(a, space, underTab)))
      .when(Boolean(a.address), (el) => el.child(div().flex_none().px(5).h(16).flex().items_center().rounded(4).border_1().border_color(t.border).bg(t.hover).text_size(10).text_color(t.foreground).child(a.address)))
      .when(!a.plain, (el) => el.child(this.agentStatus(t, a)));
    return h_flex()
      .id(`agent-${a.address}`)
      .h(26)
      // 안내선 세로줄이 스페이스 색 표시 가운데에 오도록 맞춘 여백
      .pl(10)
      .gap(2)
      .flex_none()
      .items_center()
      .text_size(12.5)
      .cursor_pointer()
      .on_click(() => (a.background ? run("terminal.peek", { terminal: a.address }) : run("pane.focus", { pane: a.pane })))
      .child(tree)
      .child(body);
  }

  compact({ w, i }, t) {
    return railCell(h_flex()
      .id(`space-${w.id}`)
      .w(RAIL_CELL)
      .h(26)
      .gap(2)
      .rounded(6)
      .justify_center()
      .items_center()
      .when(w.active, (el) => el.bg(t.selected))
      .when(!w.active, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click(() => run("space.select", { id: w.id }))
      .child(div().text_color(w.active ? t.foreground : t.muted).child(String(i + 1)))
      .child(div().flex_none().text_size(8).text_color(tone(t, w.status)).child(glyph(w.status))));
  }

  render() {
    const t = theme();
    const collapsed = narrow();
    if (this.top) return h_flex().size_full().bg(t.chrome).border_b(2).border_color(t.border);
    const palette = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];
    const sp = spaces();
    const ids = new Set(sp.map(p => p.id));
    const kept = Object.fromEntries(Object.entries(shared("space.colors") ?? {}).filter(([id]) => ids.has(id)));
    let changed = Object.keys(kept).length !== Object.keys(shared("space.colors") ?? {}).length;
    for (const p of sp) {
      if (kept[p.id] || p.name === "~") continue;
      const uses = c => Object.values(kept).filter(v => v === c).length;
      kept[p.id] = palette.reduce((best, c) => uses(c) < uses(best) ? c : best);
      changed = true;
    }
    if (changed) setShared("space.colors", kept);
    // agents() holds only terminals that report a status; an agent program that hasn't
    // reported yet (just started, waiting at a prompt) and every other terminal are
    // listed from their pane instead. Only agents get a status mark and agent.next order.
    this.agentsBySpace = new Map();
    const spaceOfTab = new Map(spaces().flatMap((sp) => (sp.tabs ?? []).map((tab) => [tab.id, sp.id])));
    const reported = new Map(agents().map((a) => [a.pane, a]));
    const all = terminals();
    const ps = panes();
    const cwdOf = new Map(all.map((x) => [x.address, x.cwd]));
    const sub = new Set(all.filter((x) => x.parent).map((x) => x.address));
    for (const pane of ps) {
      if (!pane.terminal) continue;
      const agent = pane.program?.agent || this.agentKeys.has(pane.program?.key);
      const r = reported.get(pane.pane);
      const a = { ...(r ?? { address: pane.terminal, pane: pane.pane, tab: pane.tab, space: spaceOfTab.get(pane.tab), status: null, program: pane.program, title: pane.title, focused: pane.focused }), cwd: pane.cwd ?? cwdOf.get(pane.terminal), plain: !agent, sub: sub.has(pane.terminal) };
      if (!a.space) continue;
      if (!this.agentsBySpace.has(a.space)) this.agentsBySpace.set(a.space, []);
      this.agentsBySpace.get(a.space).push(a);
    }
    // pane 없이 도는 하위 에이전트(백그라운드)를 부모 주소별로 모은다. 부모 줄이 목록에 없으면 보이지 않는다.
    const inPane = new Set(ps.map((p) => p.terminal).filter(Boolean));
    this.background = new Map();
    for (const x of all) {
      if (x.state !== "live" || !x.parent || inPane.has(x.address)) continue;
      if (!this.background.has(x.parent)) this.background.set(x.parent, []);
      const agent = Boolean(x.agent) || x.program?.agent || this.agentKeys.has(x.program?.key);
      this.background.get(x.parent).push({ address: x.address, name: x.name, status: x.status ?? null, program: x.program, cwd: x.cwd, plain: !agent, background: true });
    }
    // 키보드나 다른 mod로 다른 머신의 스페이스로 옮겨 가면 그 머신을 보여 준다.
    // 활성 스페이스가 바뀔 때만 따라가야 사람이 다른 머신을 골라 둘 수 있다.
    // 활성 스페이스를 닫으면 Herdr가 머신을 가리지 않고 다음 스페이스를 고른다. 같은 머신에 남은
    // 스페이스가 있으면 닫힌 자리의 다음(없으면 이전) 스페이스로 옮기고 머신 선택은 그대로 둔다.
    const activeSpace = sp.find((p) => p.active);
    if (activeSpace?.id !== this.lastActive) {
      const before = this.lastSpaces ?? [];
      const at = before.findIndex((p) => p.id === this.lastActive);
      const closed = at !== -1 && !ids.has(this.lastActive) ? before[at] : null;
      const machine = closed?.machine ?? null;
      const stay = (p) => p && ids.has(p.id) && (p.machine ?? null) === machine;
      const next = closed && activeSpace && (activeSpace.machine ?? null) !== machine
        ? (before.slice(at + 1).find(stay) ?? before.slice(0, at).reverse().find(stay))
        : null;
      this.lastActive = activeSpace?.id;
      if (next) run("space.select", { id: next.id });
      else if (activeSpace && (activeSpace.machine ?? null) !== this.selectedMachine()) this.select(activeSpace.machine ?? null);
    }
    this.lastSpaces = sp;
    const list = this.grouped(t, collapsed);
    // agent.next / agent.prev follow the order shown: spaces top to bottom, agents under each.
    if (!collapsed) setAgentOrder((this.rows ?? []).flatMap((r) => (this.agentsBySpace.get(r.w.id) ?? []).filter((a) => !a.plain).map((a) => a.address)));
    // Bring the active space into view when it, or its place in the list, changes; a row already in view stays put.
    const active = sp.find(p => p.active)?.id;
    if (active !== this.revealed || this.activeAt !== this.revealedAt) {
      this.revealed = active;
      this.revealedAt = this.activeAt;
      if (this.activeAt >= 0) this.scroll.scroll_to_item(this.activeAt);
    }
    const picker = this.picker(t, collapsed);
    const add = div().id("space-new").size(20).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_click(() => run("space.new", { machine: this.selectedMachine() ?? "" })).child(svg("mods/workspace-chrome/plus.svg").size(12));
    return v_flex().size_full().min_h(0).bg(t.chrome).text_size(13)
      .when(collapsed, (el) => el.child(picker).child(h_flex().h(22).mt(4).flex_none().justify_center().child(add)))
      .when(!collapsed, (el) => el
        .child(h_flex().flex_none().mt(6).mb(2).pl(8).pr(10).gap(4).items_center().children(this.machineNames().map((m) => this.chip(t, m, false))).child(add))
        .when(Boolean(picker), (el) => el.child(picker)))
      .child(v_flex().flex_1().min_h(0).px(collapsed ? 0 : 8).pb(14).overflow_y_scrollbar().mode("always").track_scroll(this.scroll)
        // A block above (another mod's) growing, or the window resizing, shrinks this list and can push the active space out.
        .on_size_change((_size, cx) => { if (this.activeAt >= 0) { this.scroll.scroll_to_item(this.activeAt); cx.notify(); } })
        .on_mouse_up("left", (_e, cx) => { this.pressed = null; cx.notify(); })
        .children(list));
  }
}
