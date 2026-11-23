import { View, div } from "gpui-kit";
import { focused, panes, openOverlay, props, closeOverlay } from "herdr";

// Opened by a key with mod.open: does its one action, then closes itself.
export default class Launcher extends View {
  init() {
    const overlay = props()?.overlay;
    if (!overlay) return;
    const space = focused()?.space;
    const folder = panes().find((p) => p.focused)?.cwd;
    closeOverlay(overlay);
    if (space) openOverlay({ mod: "worktree", kind: "dialog", width: 460, height: 280, props: { space, folder, action: "remove" } });
  }

  render() {
    return div();
  }
}
