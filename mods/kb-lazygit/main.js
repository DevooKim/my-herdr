import { View, div } from "gpui-kit";
import { run, props, closeOverlay } from "herdr";

// Opened by a key with mod.open: does its one action, then closes itself.
export default class Launcher extends View {
  init() {
    const overlay = props()?.overlay;
    if (!overlay) return;
    run("pane.split", { direction: "right", argv: ["lazygit"] });
    closeOverlay(overlay);
  }

  render() {
    return div();
  }
}
