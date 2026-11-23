import { View, div } from "gpui-kit";
import { exec, focused, home, props, closeOverlay } from "herdr";

// Opened by a key with mod.open: does its one action, then closes itself.
export default class Launcher extends View {
  init() {
    const overlay = props()?.overlay;
    if (!overlay) return;
    exec("gh", ["pr", "view", "--web"], { cwd: focused()?.cwd ?? home() }).catch(() => {});
    closeOverlay(overlay);
  }

  render() {
    return div();
  }
}
