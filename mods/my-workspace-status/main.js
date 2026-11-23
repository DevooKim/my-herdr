import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { theme, exec, checking } from "herdr";

// macOS가 입력 소스 전환을 mod에 알려주지 않으므로 짧은 간격으로 읽는다.
const INPUT_POLL_MS = 700;

async function readInputSource() {
  const r = await exec("defaults", ["read", "com.apple.HIToolbox", "AppleSelectedInputSources"], { timeout: 2000 }).catch(() => null);
  if (!r || r.code !== 0) return null;
  return /inputmethod\.Korean/.test(r.stdout) ? "한" : "A";
}

export default class WorkspaceStatus extends View {
  init(_props, cx) {
    this.input = null;
    if (checking()) return;
    const poll = (cx) => cx.spawn(async (cx) => {
      const next = await readInputSource();
      if (next !== this.input) { this.input = next; cx.notify(); }
    });
    poll(cx);
    cx.timer.every(INPUT_POLL_MS, poll);
  }

  render() {
    const t = theme();
    return h_flex().size_full().px(14).items_center().bg(t.chrome).border_t(1).border_color(t.border).text_size(11.8)
      .when(Boolean(this.input), el => el.child(div().text_color(t.foreground).child(this.input)));
  }
}
