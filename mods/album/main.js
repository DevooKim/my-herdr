import { View, div, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { exec, home, appHome, props, theme, run, nextCommand, watchFolder, checking, pickFolder, layout, window, shared, setShared } from "herdr";

// 헤더는 my-pane과 같게 테마 background 색의 불투명도만 이 비율로 줄인다.
const HEADER_OPACITY = 0.1;

// "#rrggbb" 또는 "#rrggbbaa"의 알파에 factor를 곱한다. 다른 표기는 그대로 둔다.
function fade(color, factor) {
  const m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(color ?? "");
  if (!m) return color;
  const alpha = Math.round((m[2] ? parseInt(m[2], 16) : 255) * factor);
  return `#${m[1]}${alpha.toString(16).padStart(2, "0")}`;
}

// props: { slot: 저장 이름, path: 이미지 파일 또는 폴더, order: "random" | "sequential", interval: 초 }
// 패널에서 저장한 설정이 props보다 우선한다.
const IMAGE = /\.(png|jpe?g|gif|webp|bmp|tiff?|svg)$/i;
const DEFAULT_INTERVAL = 30;

const expand = (p) => (p ?? "").trim().replace(/^~(?=$|\/)/, home());
const base = (p) => p.split("/").pop();

// image()는 앱 폴더 아래만 읽고, 큰 원본을 GPU가 크게 축소하면 계단현상이 생긴다.
// 그래서 긴 변이 MAX_EDGE보다 큰 이미지는 sips로 줄인 사본을, 나머지는 원본 링크를 캐시 폴더에 두고 그것을 그린다.
// 캐시 이름은 원본 경로·수정 시각·MAX_EDGE의 해시라서 원본이 바뀌면 새로 만든다.
const CACHE = "data/album-cache";
const MAX_EDGE = 800;
const PREPARE = `
src=$1 dir=$2 max=$3
[ -f "$src" ] || exit 1
mkdir -p "$dir" || exit 1
key=$(printf '%s\\n%s\\n%s' "$src" "$(stat -f %m "$src")" "$max" | md5 -q) || exit 1
for f in "$dir/$key".*; do [ -e "$f" ] && { basename "$f"; exit 0; }; done
ext=$(printf '%s' "\${src##*.}" | tr A-Z a-z)
edge=0
case $ext in
  gif|svg) ;;
  *) edge=$(sips -g pixelWidth -g pixelHeight "$src" 2>/dev/null | awk '/pixel(Width|Height)/ { if ($2 > m) m = $2 } END { print m + 0 }') ;;
esac
if [ "$edge" -gt "$max" ]; then
  case $ext in jpg|jpeg) out=$key.jpg; opts="-s format jpeg -s formatOptions high" ;; *) out=$key.png; opts="-s format png" ;; esac
  sips $opts -Z "$max" "$src" --out "$dir/.$out" >/dev/null || exit 1
  mv "$dir/.$out" "$dir/$out" || exit 1
else
  out=$key.$ext
  ln -sfn "$src" "$dir/$out" || exit 1
fi
echo "$out"
`;

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// 사이드바가 접혀 있는 동안 sidebar-footer가 왼쪽 앨범을 감추고 이 값을 켠다. 펼치면 다시 보인다.
const FOLDED = "sidebar.album.folded";

// Where the album shows, read from the layout: the sidebar block, and the side panel stacks.
function placement() {
  const root = layout();
  const left = find(root, "sidebar-album");
  const panel = find(root, "panel"), top = find(root, "panel-body"), bottom = find(root, "panel-bottom");
  const right = Boolean(panel && !panel.hidden && (top?.active === "album" || (bottom && !bottom.hidden && bottom.active === "album-bottom")));
  const onLeft = Boolean(left && (!left.hidden || shared(FOLDED)));
  return onLeft && right ? "both" : onLeft ? "left" : "right";
}

function place(where) {
  const root = layout();
  if (find(root, "sidebar-album")) {
    if (where === "right") { setShared(FOLDED, false); run("layout.hide", { id: "sidebar-album" }); }
    else if (!shared(FOLDED)) run("layout.show", { id: "sidebar-album" });
  }
  const panel = find(root, "panel"), top = find(root, "panel-body"), bottom = find(root, "panel-bottom");
  if (where === "left") {
    if (top?.active === "album") run("layout.hide", { id: "panel" });
    else if (bottom?.active === "album-bottom") run("layout.hide", { id: "panel-bottom" });
    return;
  }
  const shown = panel && !panel.hidden && (top?.active === "album" || (bottom && !bottom.hidden && bottom.active === "album-bottom"));
  if (!shown) { run("layout.select", { stack: "panel-body", child: "album" }); run("layout.show", { id: "panel" }); }
}

function readSaved(key) {
  try { return JSON.parse(localStorage.getItem(key) ?? "null") ?? {}; } catch { return {}; }
}

export default class Album extends View {
  init(_props, cx) {
    this.list = [];
    this.index = -1;
    this.bag = [];
    // 원본 경로 → 캐시 경로. 만드는 중이면 null, 실패하면 false.
    this.cache = new Map();
    this.error = null;
    this.editing = false;
    this.storeKey = `album:${props()?.slot ?? "default"}`;
    this.saved = readSaved(this.storeKey);
    this.fh = cx.focus_handle();
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (command === "focus") this.focusPanel(cx);
        else if (command === "settings") this.editing ? this.closeSettings(cx) : this.openSettings(cx);
      }
    });
    if (checking()) return;
    this.load(cx);
  }

  config() {
    const p = { ...(props() ?? {}), ...this.saved };
    const seconds = Number(p.interval);
    return {
      path: expand(p.path).replace(/(.)\/+$/, "$1"),
      random: p.order !== "sequential",
      interval: Number.isFinite(seconds) && seconds >= 1 ? seconds : DEFAULT_INTERVAL,
    };
  }

  prepare(file, cx) {
    if (!file || this.cache.has(file)) return;
    const cache = this.cache;
    cache.set(file, null);
    cx.spawn(async (cx) => {
      const r = await exec("sh", ["-c", PREPARE, "album", file, `${appHome()}/${CACHE}`, String(MAX_EDGE)], { timeout: 30000 }).catch(() => null);
      const name = r?.code === 0 ? r.stdout.trim() : "";
      cache.set(file, name ? `${CACHE}/${name}` : false);
      cx.notify();
    });
  }

  // 다음에 보여 줄 이미지. 무작위 순서에서 섞을 목록이 비었으면 아직 정해지지 않았다.
  upcoming() {
    const n = this.list.length;
    if (n < 2) return null;
    if (!this.config().random) return this.list[(this.index + 1) % n];
    return this.bag.length ? this.list[this.bag[this.bag.length - 1]] : null;
  }

  async scan(path) {
    if (IMAGE.test(path)) {
      const r = await exec("test", ["-f", path]).catch(() => null);
      if (!r || r.code !== 0) throw new Error(`No such image: ${path}`);
      return { dir: null, files: [path] };
    }
    const r = await exec("find", [path, "-maxdepth", "1", "-type", "f"], { timeout: 5000 }).catch(() => null);
    if (!r || r.code !== 0) throw new Error(r?.stderr?.trim() || `Cannot read ${path}`);
    const files = r.stdout.split("\n").filter((f) => IMAGE.test(f)).sort((a, b) => a.localeCompare(b));
    return { dir: path, files };
  }

  load(cx) {
    const { path, interval } = this.config();
    this.path = path;
    this.interval = interval;
    this.timer?.cancel();
    this.timer = null;
    if (!path) { this.list = []; this.index = -1; this.error = "Set a folder or image in ⚙"; return; }
    cx.spawn(async (cx) => {
      try {
        const { dir, files } = await this.scan(path);
        if (path !== this.path) return;
        const current = this.list[this.index];
        this.cache = new Map();
        this.list = files;
        this.bag = [];
        this.index = files.indexOf(current);
        this.error = files.length ? null : "No images";
        if (this.index < 0) this.next();
        cx.notify();
        if (dir) this.watch(dir, cx);
      } catch (e) {
        if (path !== this.path) return;
        this.list = [];
        this.index = -1;
        this.error = String(e?.message ?? e);
        cx.notify();
      }
    });
    this.timer = cx.timer.every(interval * 1000, (cx) => {
      if (this.list.length > 1 && !this.editing && window()?.visible !== false) { this.next(); cx.notify(); }
    });
  }

  watch(dir, cx) {
    if (this.watchDir === dir) return;
    this.watchDir = dir;
    cx.spawn(async (cx) => {
      try {
        while (this.watchDir === dir) {
          await watchFolder(dir);
          if (this.watchDir === dir) this.load(cx);
        }
      } catch { if (this.watchDir === dir) this.watchDir = null; }
    });
  }

  // Random order goes through every image once before any repeats.
  next() {
    const n = this.list.length;
    if (!n) { this.index = -1; return; }
    if (!this.config().random) { this.index = (this.index + 1) % n; return; }
    if (!this.bag.length) {
      this.bag = [...Array(n).keys()].filter((i) => n === 1 || i !== this.index);
      for (let i = this.bag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]];
      }
    }
    this.index = this.bag.pop();
  }

  prev() {
    const n = this.list.length;
    if (n) this.index = (this.index - 1 + n) % n;
  }

  // Mods get no blur event: while this panel holds the keyboard, check until it leaves.
  focusPanel(cx) {
    this.fh.focus();
    cx.notify();
    this.blurWatch ??= cx.timer.every(150, (cx) => {
      if (this.fh.is_focused()) return;
      this.blurWatch.cancel();
      this.blurWatch = null;
      cx.notify();
    });
  }

  // ---- settings ----

  openSettings(cx) {
    const c = this.config();
    this.draft = { order: c.random ? "random" : "sequential", place: placement() };
    this.pathInput = InputState.new({ value: c.path, placeholder: "/path/to/folder or image.png" });
    this.intervalInput = InputState.new({ value: String(c.interval), placeholder: String(DEFAULT_INTERVAL) });
    this.pathInput.on("submit", (_e, cx) => this.saveSettings(cx));
    this.intervalInput.on("submit", (_e, cx) => this.saveSettings(cx));
    this.editing = true;
    cx.notify();
  }

  closeSettings(cx) {
    this.editing = false;
    this.pathInput = this.intervalInput = null;
    this.focusPanel(cx);
  }

  saveSettings(cx) {
    const seconds = Math.round(Number(this.intervalInput.value()));
    this.saved = {
      path: this.pathInput.value().trim(),
      order: this.draft.order,
      interval: Number.isFinite(seconds) && seconds >= 1 ? seconds : DEFAULT_INTERVAL,
    };
    try { localStorage.setItem(this.storeKey, JSON.stringify(this.saved)); } catch {}
    this.bag = [];
    const where = this.draft.place;
    this.closeSettings(cx);
    this.load(cx);
    if (where !== placement()) place(where);
  }

  resetSettings(cx) {
    this.saved = {};
    try { localStorage.removeItem(this.storeKey); } catch {}
    this.closeSettings(cx);
    this.load(cx);
  }

  settings(t) {
    const label = (text) => div().text_size(11.5).text_color(t.muted).child(text);
    const field = (state) => Input.new(state).h(28).px(8).rounded(6).border_1().border_color(t.border).bg(t.background).text_size(12.5).text_color(t.foreground);
    const button = (id, text, on, action, primary) => div().id(id).h(28).px(10).flex().items_center().justify_center().rounded(6).cursor_pointer().text_size(12)
      .bg(primary ? t.accent : on ? t.selected : t.chrome).text_color(primary ? t.background : on ? t.foreground : t.muted)
      .border_1().border_color(on || primary ? t.accent : t.border).hover((s) => s.bg(primary ? t.accent : t.hover))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => action(cx)).child(text);
    return v_flex().id("album-settings").flex_1().min_h(0).p(14).gap(14).overflow_y_scrollbar()
      .child(v_flex().gap(6)
        .child(label("Folder or image"))
        .child(h_flex().gap(6).items_center()
          .child(div().flex_1().min_w(0).on_mouse_down("left", (_e, cx) => cx.stop_propagation()).child(field(this.pathInput)))
          .child(button("album-pick", "Choose…", false, (cx) => {
            cx.spawn(async (cx) => {
              const dir = await pickFolder({ prompt: "Use" });
              if (dir && this.pathInput) { this.pathInput.set_value(dir); cx.notify(); }
            });
          }))))
      .child(v_flex().gap(6)
        .child(label("Show in"))
        .child(h_flex().gap(6)
          .child(button("album-right", "Right", this.draft.place === "right", (cx) => { this.draft.place = "right"; cx.notify(); }))
          .child(button("album-left", "Left", this.draft.place === "left", (cx) => { this.draft.place = "left"; cx.notify(); }))
          .child(button("album-both", "Both", this.draft.place === "both", (cx) => { this.draft.place = "both"; cx.notify(); }))))
      .child(v_flex().gap(6)
        .child(label("Order (folders)"))
        .child(h_flex().gap(6)
          .child(button("album-random", "Random", this.draft.order === "random", (cx) => { this.draft.order = "random"; cx.notify(); }))
          .child(button("album-seq", "Sequential", this.draft.order === "sequential", (cx) => { this.draft.order = "sequential"; cx.notify(); }))))
      .child(v_flex().gap(6)
        .child(label("Change every (seconds)"))
        .child(div().w(120).on_mouse_down("left", (_e, cx) => cx.stop_propagation()).child(field(this.intervalInput))))
      .child(h_flex().gap(6).pt(4)
        .child(button("album-save", "Save", false, (cx) => this.saveSettings(cx), true))
        .child(button("album-cancel", "Cancel", false, (cx) => this.closeSettings(cx)))
        .child(div().flex_1())
        .child(button("album-reset", "Reset", false, (cx) => this.resetSettings(cx))));
  }

  render(cx) {
    const t = theme();
    const c = this.config();
    if ((c.path !== this.path || c.interval !== this.interval) && !checking()) this.load(cx);
    const file = this.list[this.index];
    const ready = file ? this.cache.get(file) : undefined;
    if (!checking()) {
      if (file && ready === undefined) this.prepare(file, cx);
      else if (ready) this.prepare(this.upcoming(), cx);
    }
    if (ready) this.lastSrc = ready;
    // 사본을 만드는 동안에는 직전 이미지를 그대로 둔다.
    const src = ready || (ready === null && file ? this.lastSrc : null);
    const message = this.error ?? (ready === false ? `Cannot show ${base(file)}` : "Loading…");
    const step = (move, cx) => { move(); cx.notify(); };
    const caption = this.editing ? "Settings" : file ? `${base(file)}${this.list.length > 1 ? `  ${this.index + 1}/${this.list.length}` : ""}` : "";
    return v_flex().id("album").size_full().min_h(0).rounded(10).overflow_hidden()
      .border_2().border_color(this.fh.is_focused() || this.editing ? t.accent : t.border).track_focus(this.fh)
      .text_color(t.foreground).text_size(13)
      .on_mouse_down("left", (_e, cx) => { if (!this.editing) this.focusPanel(cx); })
      .on_key_down((e, cx) => {
        if (this.editing) {
          if (e.key === "escape") { cx.stop_propagation(); this.closeSettings(cx); }
          return;
        }
        if (e.key === "escape") { cx.stop_propagation(); run("pane.go", { direction: "left" }); }
        else if (e.key === "right" || e.key === "space") { cx.stop_propagation(); step(() => this.next(), cx); }
        else if (e.key === "left") { cx.stop_propagation(); step(() => this.prev(), cx); }
      })
      .child(h_flex().h(30).flex_none().bg(fade(t.background, HEADER_OPACITY)).px(14).gap(8).items_center().border_b(2).border_color(t.border)
        .child(div().font_semibold().child("Album"))
        .child(div().flex_1().min_w(0).truncate().text_right().text_size(12).text_color(t.dim).child(caption))
        .child(div().id("album-gear").size(24).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer()
          .text_color(this.editing ? t.foreground : t.dim).bg(this.editing ? t.selected : t.background).hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => (this.editing ? this.closeSettings(cx) : this.openSettings(cx)))
          .child("⚙")))
      .when(this.editing, (el) => el.child(this.settings(t)))
      .when(!this.editing, (el) => el.child(div().id("album-image").flex_1().min_h(0).p(8).flex().items_center().justify_center().cursor_pointer()
        .on_click((_e, cx) => step(() => this.next(), cx))
        .child(src ? image(src).size_full() : div().text_size(12).text_color(t.dim).child(message))));
  }
}
