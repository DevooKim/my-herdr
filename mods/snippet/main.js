// 푸터의 보이지 않는 0px 블록. my-workspace-status의 Snippet 칩이 "snippet.toggle"을 보내면 목록 팝업을 열고 닫는다.
// 팝업이 고른 스니펫은 계속 살아 있는 이 copy가 hc send로 터미널에 보낸다.
// 목록 팝업과 관리 dialog도 같은 mod를 props().view로 나눠 연다.

import { View, div } from "gpui-kit";
import { focused, settings, openOverlay, closeOverlay, shared, setShared, hc, run, notify, checking, props, nextCommand } from "herdr";
import { ListPopup, WIDTH, listHeight, listState } from "./list.js";
import { SettingsDialog, SETTINGS_WIDTH, SETTINGS_HEIGHT } from "./settings.js";
import { OUTBOX, ANCHOR } from "./store.js";

const POPUP_GAP = 6; // 목록 팝업과 푸터 위쪽 경계 사이 간격
const REOPEN_GUARD_MS = 400;

function sendError(r) {
  for (const out of [r.stdout, r.stderr]) {
    try { const m = JSON.parse(out)?.error?.message; if (m) return m; } catch {}
  }
  return (r.stderr || r.stdout).trim() || `code ${r.code}`;
}

export default class Snippet extends View {
  init(_props, cx) {
    const view = props()?.view;
    if (view === "list") this.popup = new ListPopup(cx);
    else if (view === "settings") this.popup = new SettingsDialog(cx);
    if (this.popup || checking()) return;
    cx.spawn(async () => {
      for (;;) {
        const c = await nextCommand();
        if (c === "toggle") this.toggleList();
        else if (c === "open") this.openList(null);
        else if (c === "settings") openOverlay({ mod: "snippet", kind: "dialog", frame: "none", width: SETTINGS_WIDTH, height: SETTINGS_HEIGHT, props: { view: "settings" } });
      }
    });
  }

  close() {
    this.popup?.closed?.();
  }

  deliver(job, cx) {
    // 마지막 줄바꿈까지 보내면 hc send의 Enter와 겹쳐 빈 줄이 한 번 더 들어간다.
    const text = job.text.replace(/\n+$/, "");
    run("pane.focus", { terminal: job.terminal });
    if (!text) return;
    cx.spawn(async () => {
      const r = await hc(["send", job.terminal, text]).catch((e) => ({ code: 1, stdout: "", stderr: String(e.message ?? e) }));
      if (r.code !== 0) notify({ title: "스니펫을 보내지 못했습니다.", body: sendError(r), level: "error" });
    });
  }

  toggleList() {
    if (listState.open) return closeOverlay(listState.open);
    if (Date.now() - listState.closedAt < REOPEN_GUARD_MS) return;
    this.openList(shared(ANCHOR));
  }

  // popup은 포인터에서 아래로 열리고 크기는 zoom만큼 커진다. 그래서 푸터 위쪽 경계 바로 위에 오도록 직접 위치를 준다.
  // 칩에서 열면 칩이 mouse down에서 남긴 위치와 그때 포커스돼 있던 터미널을 쓴다.
  // 팔레트에서 열면 위치 없이 가운데에 열고, 지금 포커스된 터미널로 보낸다.
  openList(p) {
    const z = Number(settings().zoom) || 1;
    const height = listHeight();
    openOverlay({
      mod: "snippet",
      kind: p ? "popup" : "dialog",
      frame: "none",
      width: WIDTH,
      height,
      ...(p ? { at: { x: Math.max(8, p.x - 12), y: Math.max(8, p.top - POPUP_GAP - height * z) } } : {}),
      props: { view: "list", height, terminal: p?.terminal ?? focused()?.terminal ?? null },
    });
  }

  render(cx) {
    if (this.popup) return this.popup.render();
    const job = shared(OUTBOX);
    if (job && !checking()) {
      // 꺼내자마자 비워서 다시 그려지거나 앱을 다시 켰을 때 두 번 보내지 않게 한다.
      setShared(OUTBOX, null);
      this.deliver(job, cx);
    }
    return div();
  }
}
