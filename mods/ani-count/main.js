import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { appHome, readTextFile, theme, watchFolder } from "herdr";

// count-ani.sh 훅이 쓰는 위치와 같아야 한다. 날짜별 파일 한 줄이 "아니" 한 번이다.
const DATA_DIR = "data/ani-count";

// toISOString()은 UTC라 한국 시간 오전 9시에 날짜가 바뀐다. 로컬 날짜로 만든다.
function today() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export default class AniCount extends View {
  init(_props, cx) {
    this.count = 0;
    this.dir = `${appHome()}/${DATA_DIR}`;
    this.reload(cx);
    // 자정이 지나면 새 프롬프트가 없어도 0으로 바뀌어야 한다.
    cx.timer.every(60_000, (cx) => this.reload(cx));
    cx.spawn(async (cx) => {
      for (;;) {
        await watchFolder(this.dir).catch(() => null);
        await this.load();
        cx.notify();
      }
    });
  }

  async load() {
    const text = await readTextFile(`${this.dir}/${today()}.log`).catch(() => null);
    this.count = text ? text.split("\n").filter(Boolean).length : 0;
  }

  reload(cx) {
    cx.spawn(async (cx) => {
      await this.load();
      cx.notify();
    });
  }

  render() {
    const t = theme();
    return h_flex()
      .size_full()
      .px(14)
      .items_center()
      .justify_end()
      .bg(t.chrome)
      .border_t(1)
      .border_color(t.border)
      .text_size(11.8)
      .text_color(t.muted)
      .child(div().child(`오늘의 아니 : ${this.count}`));
  }
}
