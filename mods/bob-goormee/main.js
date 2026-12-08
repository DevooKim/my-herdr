import { View, div, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { appHome, closeOverlay, exec, props, theme, layout } from "herdr";


// 팝업 테두리 굵기는 지금 layout에서 선택된 pane의 강조 테두리(pane focus) 굵기를 따른다.
function focusWidth() {
  const style = (n) => n && (n.content?.pane ?? (n.children ?? []).map(style).find(Boolean));
  return style(layout())?.focus?.width ?? 2;
}

const MENU_URL = "https://front.cjfreshmeal.co.kr/meal/v1/week-meal?storeIdx=6057&weekType=1";
const LUNCH = "2";
const DAYS = ["mo", "tu", "we", "th", "fr"];
const DAY_LABEL = { mo: "월", tu: "화", we: "수", th: "목", fr: "금" };
const CACHE_KEY = "weeklyMenu";
// image()는 앱 홈(~/.config/herdr-app) 기준 상대 경로만 읽는다.
const IMG_DIR = "data/bob-goormee/img";

function todayIndex() {
  const d = new Date().getDay();
  return d === 0 || d === 6 ? 0 : d - 1;
}

// 메뉴는 매일 오전 6시 이후 한 번 새로 받는다.
function isFresh(fetchedAt) {
  const sixAM = new Date();
  sixAM.setHours(6, 0, 0, 0);
  return new Date(fetchedAt) >= sixAM;
}

function pickLunch(raw) {
  const week = {};
  for (const day of DAYS) {
    week[day] = (raw?.data?.[day]?.[LUNCH] ?? []).map((m) => ({
      name: m.name,
      side: m.side ?? "",
      kcal: Math.round(m.kcal ?? 0),
      corner: m.corner ?? "",
      thumbnailUrl: m.thumbnailUrl ?? "",
      mealDt: m.mealDt ?? "",
    }));
  }
  return week;
}

// 원본은 2000px 이상이라 카드 크기에 맞게 줄여 둔다.
function imageFile(url) {
  return url.split("/").pop().replace(/\.[^.]*$/, "").replace(/[^A-Za-z0-9_-]/g, "_") + ".jpg";
}

export default class BobGoormee extends View {
  init(_props, cx) {
    this.day = todayIndex();
    this.week = null;
    this.error = null;
    this.images = {};
    this.handle = cx.focus_handle();
    this.handle.focus();
    cx.timer.after(300, () => this.handle.focus());
    cx.spawn(async (cx) => {
      await this.load(false);
      cx.notify();
      await this.loadImages(cx);
    });
  }

  async load(force) {
    this.error = null;
    try {
      const cached = JSON.parse(localStorage.getItem(CACHE_KEY) ?? "null");
      if (!force && cached && isFresh(cached.fetchedAt)) {
        this.week = cached.week;
        return;
      }
      const res = await fetch(MENU_URL);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const raw = await res.json();
      if (raw?.status !== "success") throw new Error(`응답 상태: ${raw?.status}`);
      this.week = pickLunch(raw);
      localStorage.setItem(CACHE_KEY, JSON.stringify({ fetchedAt: new Date().toISOString(), week: this.week }));
    } catch (e) {
      this.error = `메뉴를 불러오지 못했습니다: ${e?.message ?? e}`;
    }
  }

  async loadImages(cx) {
    if (!this.week) return;
    const dir = `${appHome()}/${IMG_DIR}`;
    await exec("mkdir", ["-p", dir]);
    const urls = DAYS.flatMap((d) => this.week[d].map((m) => m.thumbnailUrl)).filter(Boolean);
    for (const url of urls) {
      const file = imageFile(url);
      const r = await exec("sh", [
        "-c",
        '[ -s "$1" ] || { curl -sSfL --max-time 15 -o "$1.part" "$2" && sips -s format jpeg -Z 600 "$1.part" --out "$1" >/dev/null && rm -f "$1.part"; }',
        "sh",
        `${dir}/${file}`,
        url,
      ]).catch(() => null);
      if (r && r.code === 0) {
        this.images[url] = `${IMG_DIR}/${file}`;
        cx.notify();
      }
    }
  }

  refresh(cx) {
    cx.spawn(async (cx) => {
      this.week = null;
      cx.notify();
      await this.load(true);
      cx.notify();
      await this.loadImages(cx);
    });
  }

  close() {
    const overlay = props()?.overlay;
    if (overlay) closeOverlay(overlay);
  }

  render(cx) {
    const t = theme();
    const day = DAYS[this.day];
    const menus = this.week?.[day] ?? [];
    const date = menus[0]?.mealDt ? `${menus[0].mealDt.slice(4, 6)}/${menus[0].mealDt.slice(6, 8)}` : "";

    return v_flex()
      .id("bob")
      .track_focus(this.handle)
      .size_full()
      .min_h(0)
      .p(18)
      .gap(14)
      .rounded(12)
      .border(focusWidth())
      .border_color(t.accent)
      .shadow_lg()
      .overflow_hidden()
      .bg(t.popover)
      .text_size(13)
      .text_color(t.foreground)
      .on_key_down((e, cx) => {
        const k = e.key;
        if (k === "escape" || k === "q") return this.close();
        if (k === "left" || k === "h") this.day = (this.day + DAYS.length - 1) % DAYS.length;
        else if (k === "right" || k === "l") this.day = (this.day + 1) % DAYS.length;
        else if (k >= "1" && k <= "5") this.day = Number(k) - 1;
        else if (k === "r") return this.refresh(cx);
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      .child(
        h_flex()
          .items_center()
          .gap(10)
          .child(div().text_size(17).font_semibold().child("🍚 밥구르미"))
          .child(div().text_color(t.dim).child(date ? `${DAY_LABEL[day]}요일 ${date} 점심` : "점심"))
          .child(div().flex_1())
          .child(div().text_size(11).text_color(t.dim).child("←/→ 요일 · r 새로고침 · Esc 닫기")),
      )
      .child(this.dayTabs(t))
      .child(this.body(t, menus));
  }

  dayTabs(t) {
    const today = todayIndex();
    return h_flex().gap(6).children(
      DAYS.map((d, i) => {
        const selected = i === this.day;
        const count = this.week?.[d]?.length ?? 0;
        return h_flex()
          .id(`day-${d}`)
          .px(12)
          .py(5)
          .gap(6)
          .items_center()
          .rounded(8)
          .border_1()
          .border_color(selected ? t.accent : t.border)
          .bg(selected ? t.selected : t.surface)
          .hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => {
            this.day = i;
            cx.notify();
          })
          .child(div().font_semibold().child(`${DAY_LABEL[d]}${i === today ? " · 오늘" : ""}`))
          .when(this.week != null, (el) => el.child(div().text_size(11).text_color(t.dim).child(`${count}`)));
      }),
    );
  }

  body(t, menus) {
    if (this.error) {
      return v_flex().flex_1().items_center().justify_center().gap(8)
        .child(div().text_color(t.blocked).child(this.error))
        .child(div().text_size(11).text_color(t.dim).child("r 키로 다시 시도"));
    }
    if (!this.week) {
      return v_flex().flex_1().items_center().justify_center()
        .child(div().text_color(t.dim).frames(["불러오는 중 ⠋", "불러오는 중 ⠙", "불러오는 중 ⠹", "불러오는 중 ⠸", "불러오는 중 ⠼", "불러오는 중 ⠴", "불러오는 중 ⠦", "불러오는 중 ⠧", "불러오는 중 ⠇", "불러오는 중 ⠏"], 90));
    }
    if (menus.length === 0) {
      return v_flex().flex_1().items_center().justify_center().child(div().text_color(t.dim).child("메뉴 없음"));
    }
    return h_flex()
      .id("menus")
      .flex_1()
      .min_h(0)
      .items_start()
      .flex_wrap()
      .gap(12)
      .overflow_y_scrollbar()
      .children(menus.map((m, i) => this.card(t, m, i)));
  }

  card(t, m, i) {
    const img = this.images[m.thumbnailUrl];
    const sides = m.side.split(",").map((s) => s.trim()).filter(Boolean);
    return v_flex()
      .id(`menu-${i}`)
      .w(300)
      .flex_none()
      .rounded(10)
      .overflow_hidden()
      .border_1()
      .border_color(t.border)
      .bg(t.surface)
      .child(
        img
          ? image(img).w(300).h(200).flex_none()
          : div().w(300).h(200).flex_none().bg(t.raised).flex().items_center().justify_center()
              .child(div().text_color(t.dim).child(m.thumbnailUrl ? "이미지 불러오는 중" : "이미지 없음")),
      )
      .child(
        v_flex().p(12).gap(8)
          .child(
            h_flex().items_center().gap(8)
              .when(Boolean(m.corner), (el) => el.child(div().px(6).py(1).rounded(4).bg(t.accent).text_color(t.accent_foreground).text_size(11).font_semibold().child(m.corner)))
              .child(div().flex_1())
              .child(div().text_size(11).text_color(t.dim).child(`${m.kcal}kcal`)),
          )
          .child(div().text_size(15).font_semibold().child(m.name))
          .child(
            h_flex().flex_wrap().gap(4).children(
              sides.map((s, j) => div().id(`side-${i}-${j}`).px(6).py(2).rounded(4).bg(t.raised).text_size(11).text_color(t.muted).child(s)),
            ),
          ),
      );
  }
}
