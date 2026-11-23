import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { theme, exec, checking, panes, spaces } from "herdr";

// macOS가 입력 소스 전환을 mod에 알려주지 않으므로 짧은 간격으로 읽는다.
const INPUT_POLL_MS = 700;
// 파일 수정은 알림이 없어 git 상태도 주기적으로 다시 읽는다.
const GIT_POLL_MS = 3000;

async function readInputSource() {
  const r = await exec("defaults", ["read", "com.apple.HIToolbox", "AppleSelectedInputSources"], { timeout: 2000 }).catch(() => null);
  if (!r || r.code !== 0) return null;
  return /inputmethod\.Korean/.test(r.stdout) ? "한" : "A";
}

// 저장소가 아니거나 git이 실패하면 null.
async function readGit(cwd) {
  const r = await exec("git", ["status", "--porcelain=v2", "--branch"], { cwd, timeout: 3000 }).catch(() => null);
  if (!r || r.code !== 0) return null;
  const git = { branch: null, ahead: 0, behind: 0, changed: 0 };
  for (const line of r.stdout.split("\n")) {
    if (line.startsWith("# branch.head ")) git.branch = line.slice(14);
    else if (line.startsWith("# branch.ab ")) {
      const [a, b] = line.slice(12).split(" ");
      git.ahead = Number(a.slice(1)); git.behind = Number(b.slice(1));
    } else if (line && !line.startsWith("#")) git.changed++;
  }
  return git;
}

export default class WorkspaceStatus extends View {
  init(_props, cx) {
    this.input = null;
    this.cwd = null;
    this.git = null;
    if (checking()) return;
    const pollInput = (cx) => cx.spawn(async (cx) => {
      const next = await readInputSource();
      if (next !== this.input) { this.input = next; cx.notify(); }
    });
    pollInput(cx);
    cx.timer.every(INPUT_POLL_MS, pollInput);
    cx.timer.every(GIT_POLL_MS, (cx) => this.refreshGit(cx));
  }

  // 원격 머신의 space는 이 컴퓨터에서 git을 돌릴 수 없으므로 표시하지 않는다.
  target() {
    if (spaces().find((s) => s.active)?.machine) return null;
    return panes().find((p) => p.focused)?.cwd ?? null;
  }

  refreshGit(cx) {
    const cwd = this.target();
    if (!cwd) {
      if (this.git) { this.git = null; this.cwd = null; cx.notify(); }
      return;
    }
    if (this.pending === cwd) return;
    this.pending = cwd;
    cx.spawn(async (cx) => {
      const git = await readGit(cwd);
      this.pending = null;
      if (cwd !== this.target()) return;
      this.cwd = cwd;
      if (JSON.stringify(git) !== JSON.stringify(this.git)) { this.git = git; cx.notify(); }
    });
  }

  render(cx) {
    const t = theme();
    // 포커스가 다른 폴더로 옮겨 가면 다음 주기를 기다리지 않고 바로 읽는다.
    if (!checking() && this.target() !== this.cwd) this.refreshGit(cx);
    const g = this.cwd ? this.git : null;
    return h_flex().size_full().px(14).gap(14).items_center().bg(t.chrome).border_t(1).border_color(t.border).text_size(11.8)
      .when(Boolean(this.input), el => el.child(div().text_color(t.foreground).child(this.input)))
      .when(Boolean(g?.branch), el => el.child(h_flex().gap(6).items_center().text_color(t.muted)
        .child(svg("mods/workspace-chrome/branch.svg").size(13))
        .child(g.branch)
        .when(g.ahead > 0, el => el.child(div().text_color(t.ansi2).child(`↑${g.ahead}`)))
        .when(g.behind > 0, el => el.child(div().text_color(t.ansi1).child(`↓${g.behind}`)))
        .when(g.changed > 0, el => el.child(div().text_color(t.dim).child(`±${g.changed}`)))));
  }
}
