// 단축키로 실행하는 동작 목록(actions.json)과 그 관리 화면.
// layout에 크기 0인 block으로 둔 copy가 keys.json의 "kb.<id>" 키를 받아 실행한다.
// 키 명령은 화면에 떠 있는 copy에만 전달되므로 그 block이 없는 layout에서는 셸·worktree 동작이 실행되지 않는다.
// 오른쪽 pane 동작은 keys.json에 pane.split으로 직접 적으므로 어느 layout에서나 실행된다.
// pane과 팝업은 안의 프로그램이 끝나면 닫힌다. "셸로 남기기"는 명령 뒤에 로그인 셸을 exec로 이어 붙여
// 같은 터미널이 끝나지 않게 한다.
// mod.open으로 열면 overlay copy가 관리 화면을 그린다.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { exec, focused, home, appHome, panes, run, theme, props, openOverlay, closeOverlay, notify, checking, nextCommand, readTextFile, writeTextFile } from "herdr";

const ACTIONS = () => `${appHome()}/mods/kb/actions.json`;
const KEYS_LINK = () => `${appHome()}/keys.json`;

const TYPES = [
  { id: "shell", label: "셸 명령", hint: "포커스된 pane의 폴더에서 화면 없이 zsh로 실행합니다. 실패하면 알림으로 알려 줍니다. 터미널 화면이 필요한 프로그램(jk, lazygit 등)은 오른쪽 pane을 고르세요." },
  { id: "pane", label: "오른쪽 pane", hint: "오른쪽에 pane을 나눠 프로그램을 띄웁니다." },
  { id: "popup", label: "팝업", hint: "포커스된 pane의 폴더에서 화면 가운데 팝업 터미널로 띄웁니다. 터미널이 끝나야 닫힙니다." },
  { id: "worktree", label: "worktree", hint: "Herdr worktree 대화상자를 엽니다." },
];
const WORKTREE = [
  { id: "new", label: "만들기", width: 460, height: 280 },
  { id: "open", label: "열기", width: 560, height: 480 },
  { id: "remove", label: "삭제", width: 460, height: 280 },
];
const ENDINGS = [
  { id: "close", label: "끝나면 닫기" },
  { id: "keep", label: "셸로 남기기" },
];
const SCOPES = [
  { id: "global", label: "모든 layout" },
  { id: "layout:work", label: "work layout" },
];

const cwd = () => focused()?.cwd ?? home();

async function readActions() {
  const text = await readTextFile(ACTIONS());
  try { return { text, list: text ? JSON.parse(text) : [] }; } catch { return { text, list: [] }; }
}

function perform(a) {
  if (a.type === "shell") {
    exec("/bin/zsh", ["-lc", a.command], { cwd: cwd(), timeout: 30000 })
      .then((r) => { if (r.code !== 0) notify({ title: `${a.name} 실패 (${r.code})`, body: (r.stderr || r.stdout).trim().slice(-300), level: "error" }); })
      .catch((e) => notify({ title: `${a.name} 실패`, body: String(e?.message ?? e), level: "error" }));
  }
  else if (a.type === "pane") run("pane.split", { direction: "right", argv: argv(a) });
  else if (a.type === "popup") popup(a);
  else if (a.type === "worktree") {
    const w = WORKTREE.find((x) => x.id === a.command);
    const space = focused()?.space;
    if (!w || !space) return;
    const folder = panes().find((p) => p.focused)?.cwd;
    openOverlay({ mod: "worktree", kind: "dialog", width: w.width, height: w.height, props: { space, folder, action: w.id } });
  }
}

// 닫기 동작은 명령을 공백으로 나눠 그대로 실행한다. 셸을 거치지 않아 pane 헤더에 프로그램 아이콘이 나온다.
function argv(a) {
  return a.keep ? ["/bin/zsh", "-lc", `${a.command}; exec /bin/zsh -l`] : a.command.trim().split(/\s+/);
}

// 팝업 터미널은 pane 없이 herdr-core에 띄운 뒤 overlay로 보여 준다.
// 바깥 클릭으로 닫히면 터미널이 화면 없이 남으므로 modal로 연다.
async function popup(a) {
  const r = await exec("hc", ["run", "--bg", "--json", "--no-parent", "--rm", "--cwd", cwd(), "--", ...(a.keep ? argv(a) : ["/bin/zsh", "-lc", a.command])]).catch((e) => ({ code: -1, stderr: String(e) }));
  const address = r.code === 0 ? JSON.parse(r.stdout).address : null;
  if (!address) { notify({ title: `${a.name} 실패`, body: (r.stderr || r.stdout || "").trim().slice(-300), level: "error" }); return; }
  openOverlay({ layout: { id: "kb-popup", type: "block", content: { terminal: address } }, kind: "dialog", modal: true, width: 0.8, height: 0.8 });
}

// keys.json에 적는 값. 이 값과 같은 항목만 이 화면이 만든 것으로 보고 고치거나 지운다.
function binding(a) {
  if (a.type === "pane") return { command: "pane.split", args: { direction: "right", argv: argv(a) } };
  return `kb.${a.id}`;
}

const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);

function describe(value) {
  return typeof value === "string" ? value : value?.command ?? JSON.stringify(value);
}

// keys.json은 레포 파일을 가리키는 symlink다. 링크 자리에 쓰면 링크가 일반 파일로 바뀌므로
// 실제 파일에 쓰고, Herdr가 symlink 너머의 변경을 알아채도록 링크 시각을 갱신한다.
async function keysTarget() {
  const r = await exec("readlink", ["-f", KEYS_LINK()]).catch(() => null);
  const path = r?.code === 0 && r.stdout.trim() ? r.stdout.trim() : KEYS_LINK();
  return { path, linked: path !== KEYS_LINK() };
}

// prev의 키를 지우고 next의 키를 넣는다. 다른 동작이 이미 쓰는 키면 그 동작 이름으로 거부한다.
async function syncKeys(prev, next) {
  const { path, linked } = await keysTarget();
  const text = await readTextFile(path);
  const keys = text ? JSON.parse(text) : {};
  if (prev?.key && same(keys[prev.scope]?.[prev.key], binding(prev))) delete keys[prev.scope][prev.key];
  if (next?.key) {
    const section = (keys[next.scope] ??= {});
    const taken = section[next.key];
    if (taken !== undefined && !same(taken, binding(next))) throw new Error(`${next.key}는 이미 ${describe(taken)}에 쓰이고 있습니다.`);
    section[next.key] = binding(next);
  }
  await writeTextFile(path, JSON.stringify(keys, null, 2) + "\n", text);
  if (linked) await exec("touch", ["-h", KEYS_LINK()]).catch(() => {});
}

function slug(name, taken) {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "action";
  let id = base;
  for (let i = 2; taken.includes(id); i++) id = `${base}-${i}`;
  return id;
}

export default class Kb extends View {
  init(_props, cx) {
    this.overlay = props()?.overlay ?? null;
    this.list = [];
    this.form = null;
    this.error = null;
    if (checking()) return;
    if (!this.overlay) {
      cx.spawn(async () => {
        for (;;) {
          const id = await nextCommand();
          const { list } = await readActions();
          const a = list.find((x) => x.id === id);
          if (a) perform(a);
        }
      });
      return;
    }
    this.load(cx);
  }

  load(cx) {
    cx.spawn(async (cx) => {
      const { list } = await readActions();
      this.list = list;
      cx.notify();
    });
  }

  edit(a, cx) {
    this.error = null;
    this.form = {
      prev: a,
      type: a?.type ?? "shell",
      worktree: a?.type === "worktree" ? a.command : "new",
      scope: a?.scope ?? "global",
      ending: a?.keep ? "keep" : "close",
      name: InputState.new({ value: a?.name ?? "", placeholder: "이름" }),
      command: InputState.new({ value: a && a.type !== "worktree" ? a.command : "", placeholder: "예: lazygit, gh pr view --web" }),
      key: InputState.new({ value: a?.key ?? "", placeholder: "예: ctrl-b alt-g (비우면 키 없이 저장)" }),
    };
    cx.notify();
  }

  // 파일을 다시 읽은 뒤 바꾼다. 다른 PC에서 git pull로 바뀐 내용을 덮어쓰지 않기 위해서다.
  mutate(cx, change) {
    cx.spawn(async (cx) => {
      try {
        const { text, list } = await readActions();
        const next = await change(list);
        await writeTextFile(ACTIONS(), JSON.stringify(next, null, 2) + "\n", text);
        this.list = next;
        this.form = null;
        this.error = null;
      } catch (e) {
        this.error = String(e?.message ?? e);
      }
      cx.notify();
    });
  }

  save(cx) {
    const f = this.form;
    const name = f.name.value().trim();
    const command = f.type === "worktree" ? f.worktree : f.command.value().trim();
    const key = f.key.value().trim().replace(/\s+/g, " ");
    if (!name || !command) { this.error = "이름과 명령을 입력하세요."; cx.notify(); return; }
    this.mutate(cx, async (list) => {
      const prev = f.prev ? list.find((x) => x.id === f.prev.id) : null;
      const a = { id: prev?.id ?? slug(name, list.map((x) => x.id)), name, type: f.type, command, key, scope: f.scope };
      if (f.type === "pane" || f.type === "popup") a.keep = f.ending === "keep";
      await syncKeys(prev, a);
      return prev ? list.map((x) => (x.id === prev.id ? a : x)) : [...list, a];
    });
  }

  remove(a, cx) {
    this.mutate(cx, async (list) => {
      const prev = list.find((x) => x.id === a.id);
      if (prev) await syncKeys(prev, null);
      return list.filter((x) => x.id !== a.id);
    });
  }

  button(t, id, text, action, { on = false, primary = false } = {}) {
    return div().id(id).h(26).px(10).flex().flex_none().items_center().justify_center().rounded(6).cursor_pointer().text_size(12)
      .bg(primary ? t.accent : on ? t.selected : t.chrome).text_color(primary ? t.background : on ? t.foreground : t.muted)
      .border_1().border_color(on || primary ? t.accent : t.border).hover((s) => s.bg(primary ? t.accent : t.hover))
      .on_click((_e, cx) => action(cx)).child(text);
  }

  iconButton(t, id, icon, action) {
    return div().id(id).p(4).flex_none().rounded(5).text_color(t.dim).cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((e, cx) => { cx.stop_propagation(); action(cx); })
      .child(svg(`mods/workspace-chrome/${icon}.svg`).size(13));
  }

  row(t, a) {
    const type = TYPES.find((x) => x.id === a.type)?.label ?? a.type;
    const command = a.type === "worktree" ? WORKTREE.find((x) => x.id === a.command)?.label ?? a.command : a.command;
    return h_flex().id(`kb-row-${a.id}`).h(36).px(14).gap(10).items_center().border_b(1).border_color(t.border)
      .cursor_pointer().hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => this.edit(a, cx))
      .child(div().w(150).flex_none().truncate().font_medium().text_color(t.foreground).child(a.name))
      .child(div().w(80).flex_none().text_size(11).text_color(t.muted).child(type))
      .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(command))
      .child(div().flex_none().px(6).h(20).flex().items_center().rounded(4).bg(a.key ? t.raised : t.chrome)
        .text_size(11.5).text_color(a.key ? t.foreground : t.dim).child(a.key || "키 없음"))
      .child(div().w(70).flex_none().text_size(11).text_color(t.dim).child(a.scope === "global" ? "" : a.scope.replace("layout:", "")))
      .child(this.iconButton(t, `kb-run-${a.id}`, "terminal", () => { if (this.overlay) closeOverlay(this.overlay); perform(a); }))
      .child(this.iconButton(t, `kb-del-${a.id}`, "x", (cx) => this.remove(a, cx)));
  }

  formView(t) {
    const f = this.form;
    const label = (text) => div().text_size(11.5).text_color(t.muted).child(text);
    const field = (state) => Input.new(state).h(28).px(8).rounded(6).border_1().border_color(t.border).bg(t.background).text_size(12.5).text_color(t.foreground);
    const choose = (prefix, items, current, set) => h_flex().gap(6).children(items.map((x) =>
      this.button(t, `${prefix}-${x.id}`, x.label, (cx) => { set(x.id); cx.notify(); }, { on: current === x.id })));
    return v_flex().id("kb-form").flex_1().min_h(0).p(14).gap(14).overflow_y_scrollbar()
      .child(v_flex().gap(6).child(label("이름")).child(field(f.name)))
      .child(v_flex().gap(6).child(label("종류")).child(choose("kb-type", TYPES, f.type, (v) => { f.type = v; }))
        .child(div().text_size(11).text_color(t.dim).child(TYPES.find((x) => x.id === f.type).hint)))
      .child(v_flex().gap(6).child(label("명령"))
        .child(f.type === "worktree" ? choose("kb-wt", WORKTREE, f.worktree, (v) => { f.worktree = v; }) : field(f.command)))
      .when(f.type === "pane" || f.type === "popup", (el) => el.child(v_flex().gap(6).child(label("명령이 끝나면"))
        .child(choose("kb-end", ENDINGS, f.ending, (v) => { f.ending = v; }))))
      .child(v_flex().gap(6).child(label("단축키")).child(field(f.key)))
      .child(v_flex().gap(6).child(label("키가 동작하는 곳")).child(choose("kb-scope", SCOPES, f.scope, (v) => { f.scope = v; })))
      .when(Boolean(this.error), (el) => el.child(div().text_size(12).text_color(t.ansi1).child(this.error)))
      .child(h_flex().gap(8)
        .child(this.button(t, "kb-save", "저장", (cx) => this.save(cx), { primary: true }))
        .child(this.button(t, "kb-cancel", "취소", (cx) => { this.form = null; this.error = null; cx.notify(); })));
  }

  render() {
    if (!this.overlay) return div();
    const t = theme();
    const header = h_flex().h(30).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
      .child(svg("mods/kb/keyboard.svg").size(14).text_color(t.dim))
      .child(div().flex_1().font_medium().text_color(t.foreground).child(this.form ? (this.form.prev ? "동작 수정" : "동작 추가") : "단축키 동작"))
      .when(!this.form, (el) => el.child(this.iconButton(t, "kb-add", "plus", (cx) => this.edit(null, cx))))
      .child(this.iconButton(t, "kb-close", "x", () => closeOverlay(this.overlay)));
    return v_flex().id("kb").size_full().min_h(0).text_size(12.5).text_color(t.foreground)
      .child(header)
      .when(Boolean(this.form), (el) => el.child(this.formView(t)))
      .when(!this.form, (el) => el
        .when(Boolean(this.error), (el) => el.child(div().px(14).py(6).text_size(12).text_color(t.ansi1).child(this.error)))
        .child(v_flex().id("kb-list").flex_1().min_h(0).overflow_y_scrollbar().children(this.list.map((a) => this.row(t, a)))));
  }
}
