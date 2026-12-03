// jk(Jenkins CLI)의 파이프라인 상태를 읽고 그린다.
// 읽은 목록은 shared "jk.builds"에 { pipelines, at }로 둔다. 푸터 칩, 호버 카드, 사이드 패널이 같은 값을 쓴다.

import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { exec, shared, setShared } from "herdr";

// 헤더는 my-pane과 같게 테마 background 색의 불투명도만 이 비율로 줄인다.
const HEADER_OPACITY = 0.1;

// "#rrggbb" 또는 "#rrggbbaa"의 알파에 factor를 곱한다. 다른 표기는 그대로 둔다.
function fade(color, factor) {
  const m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(color ?? "");
  if (!m) return color;
  const alpha = Math.round((m[2] ? parseInt(m[2], 16) : 255) * factor);
  return `#${m[1]}${alpha.toString(16).padStart(2, "0")}`;
}

export const JK_KEY = "jk.builds";
export const JK_IDLE_MS = 60_000;
export const JK_BUSY_MS = 15_000; // 진행 중인 빌드가 있으면 더 자주 읽는다.
const ICONS = "mods/workspace-chrome";
export const JENKINS_ICON = "mods/status-right/jenkins.svg";

// jk의 HTTP 타임아웃이 30초라서 서버에 닿지 않을 때도 그 안에 끝난다.
async function readPipelines() {
  const r = await exec("jk", ["list", "--json"], { timeout: 45_000 }).catch(() => null);
  if (!r?.stdout.trim()) return null;
  return JSON.parse(r.stdout).pipelines ?? null;
}

// 접힌 그룹: { [group]: true }. 기록이 없으면 펼친다.
const FOLD_KEY = "jk.folded";
const folded = (g) => Boolean((shared(FOLD_KEY) ?? {})[g]);
const toggleGroup = (g) => setShared(FOLD_KEY, { ...(shared(FOLD_KEY) ?? {}), [g]: !folded(g) });

export const jkState = () => shared(JK_KEY) ?? { pipelines: null, at: 0 };
export const running = (p) => p.status === "RUNNING";

// 읽기에 실패하면 마지막으로 읽은 목록을 유지한다. 다음에 읽을 시각(ms)을 돌려준다.
export async function refreshJk() {
  const found = await readPipelines().catch(() => null);
  const old = jkState();
  setShared(JK_KEY, { pipelines: found ?? old.pipelines ?? [], at: found ? Date.now() : old.at });
  return Date.now() + (found?.some(running) ? JK_BUSY_MS : JK_IDLE_MS);
}

// 빌드 번호가 있으면 그 빌드 페이지를, 없으면 job 페이지를 브라우저로 연다.
// jk open은 설정의 URL로 주소만 만들어 열기 때문에 Jenkins에 닿지 않아도 된다.
function openInBrowser(p) {
  const n = p.number ? ["-n", String(p.number)] : [];
  exec("jk", ["open", ...n, p.name], { timeout: 10_000 }).catch(() => null);
}

const clickable = (el, t, id, p) => el.id(id).rounded(6).cursor_pointer().hover((s) => s.bg(t.hover)).on_click(() => openInBrowser(p));

export function duration(ms) {
  const m = Math.floor(ms / 60_000);
  if (m < 1) return `${Math.max(0, Math.floor(ms / 1000))}s`;
  if (m < 60) return `${m}m`;
  if (m < 24 * 60) return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}m`;
  return `${Math.floor(m / 1440)}d`;
}

// 진행 중인 빌드의 경과 시간은 읽은 뒤로 흐른 시간만큼 늘려서 보여 준다.
const elapsed = (p, at) => (running(p) ? p.elapsedMs + (Date.now() - at) : p.elapsedMs);

function statusIcon(t, p, size = 12) {
  if (running(p)) return svg("mods/my-workspace-chrome/spinner.svg").size(size).flex_none().text_color(t.working).spin(1200);
  if (p.status === "SUCCESS") return svg(`${ICONS}/circle-check.svg`).size(size).flex_none().text_color(t.done);
  if (p.status === "FAILURE" || p.error) return svg(`${ICONS}/x.svg`).size(size).flex_none().text_color(t.blocked);
  return svg(`${ICONS}/clock.svg`).size(size).flex_none().text_color(t.dim);
}

function progress(t, p, at, width) {
  const ratio = p.estimatedMs ? Math.min(0.99, elapsed(p, at) / p.estimatedMs) : null;
  return div().w(width).h(4).flex_none().rounded(2).bg(t.hover)
    .when(ratio !== null, (el) => el.child(div().w(Math.round(width * ratio)).h(4).rounded(2).bg(t.working)));
}

function remaining(p, at) {
  if (!p.estimatedMs) return "";
  const rest = p.estimatedMs - elapsed(p, at);
  return rest > 0 ? `약 ${duration(rest)} 남음` : "예상 시간 초과";
}

// 푸터 칩 안쪽: Jenkins 아이콘과, 진행 중이면 개수와 스피너, 아니면 가장 최근 빌드 하나.
export function jkChipBody(t) {
  const { pipelines } = jkState();
  const all = pipelines ?? [];
  const reached = all.filter((p) => !p.error && p.number);
  const active = reached.filter(running);
  const latest = [...reached].sort((a, b) => b.startedAt - a.startedAt)[0];
  const body = h_flex().gap(5).items_center().child(svg(JENKINS_ICON).size(13).flex_none().text_color(t.muted));
  if (pipelines === null) return body.child(div().text_color(t.dim).child("…"));
  if (!reached.length) return body.child(div().text_color(t.dim).child(all.length ? "연결 안 됨" : "–"));
  if (active.length) {
    return body.child(statusIcon(t, active[0]))
      .child(div().text_color(t.working).child(active.length === 1 ? active[0].name : `${active.length}개 빌드 중`));
  }
  return body.child(statusIcon(t, latest)).child(div().text_color(t.dim).child(latest.name));
}

export const HOVER_WIDTH = 320;

// 호버 카드: 진행 중인 빌드만 보여 준다. 줄을 누르면 그 빌드 페이지가 열린다.
export function jkHover(t) {
  const { pipelines, at } = jkState();
  const active = (pipelines ?? []).filter(running);
  const barW = HOVER_WIDTH - 28;
  return v_flex().w(HOVER_WIDTH).p(14).gap(10).rounded(8).bg(t.popover).border_1().border_color(t.border).text_color(t.foreground)
    .child(h_flex().gap(8).items_center()
      .child(div().flex_1().text_size(12).font_semibold().text_color(t.muted).child("진행 중인 빌드"))
      .when(Boolean(at), (el) => el.child(div().text_size(11.5).text_color(t.dim).child(`${duration(Date.now() - at)} 전 읽음`))))
    .when(!active.length, (el) => el.child(div().text_size(12.5).text_color(t.dim).child(pipelines === null ? "읽는 중…" : "진행 중인 빌드가 없습니다.")))
    .children(active.map((p) => clickable(v_flex().gap(6).p(6).m(-6), t, `jk-hover-${p.name}`, p)
      .child(h_flex().gap(6).items_center().text_size(12.5)
        .child(statusIcon(t, p))
        .child(div().flex_1().truncate().child(p.name))
        .child(div().text_color(t.dim).child(`#${p.number}`))
        .child(div().text_color(t.working).child(duration(elapsed(p, at)))))
      .child(progress(t, p, at, barW))
      .child(div().text_size(11.5).text_color(t.dim).child(remaining(p, at)))));
}

function panelRow(t, p, at) {
  const meta = p.error ? "읽지 못함"
    : !p.number ? "빌드 없음"
    : running(p) ? remaining(p, at) || duration(elapsed(p, at))
    : `${duration(Date.now() - p.startedAt)} 전 · ${duration(p.elapsedMs)}`;
  return clickable(v_flex().px(8).py(7).gap(5).rounded(7), t, `jk-row-${p.name}`, p)
    .child(h_flex().gap(7).items_center().text_size(12)
      .child(statusIcon(t, p))
      // 그룹 제목보다 한 단계 약하게 보이도록 살짝 흐리게 둔다.
      .child(div().flex_1().truncate().text_color(t.foreground).opacity(0.9).child(p.name))
      .when(Boolean(p.number), (el) => el.child(div().text_color(t.dim).child(`#${p.number}`))))
    .child(h_flex().pl(19).text_size(11).text_color(running(p) ? t.working : t.muted).child(meta))
    .when(running(p), (el) => el.child(h_flex().pl(19).child(progress(t, p, at, 220))));
}

// 그룹 제목 줄. 누르면 접고 펼친다. 접혀 있으면 개수와, 실패가 있으면 실패 표시를 보여 준다.
function groupHeading(t, g, members) {
  const isFolded = folded(g);
  const failed = members.some((p) => p.status === "FAILURE");
  return h_flex().id(`jk-group-${g}`).h(28).mt(4).px(8).gap(6).items_center().rounded(7).cursor_pointer()
    .text_size(13).font_semibold().text_color(t.foreground).hover((s) => s.bg(t.hover))
    .on_click(() => toggleGroup(g))
    .child(svg(`${ICONS}/chevron-${isFolded ? "right" : "down"}.svg`).size(12).flex_none().text_color(t.muted))
    .child(div().flex_1().min_w(0).truncate().child(g || "기타"))
    .when(isFolded && failed, (el) => el.child(svg(`${ICONS}/x.svg`).size(11).flex_none().text_color(t.blocked)))
    .when(isFolded, (el) => el.child(div().flex_none().font_normal().text_color(t.dim).child(String(members.length))));
}

// 사이드 패널: 진행 중인 빌드를 위에 모으고, 나머지는 그룹별로 보여 준다. 줄을 누르면 그 빌드 페이지가 열린다.
export function jkPanel(t) {
  const { pipelines, at } = jkState();
  const all = pipelines ?? [];
  const active = all.filter(running);
  const rest = all.filter((p) => !running(p));
  const groups = [...new Set(rest.map((p) => p.group || ""))];
  const heading = (text) => div().px(8).pt(10).pb(4).text_size(11).font_semibold().text_color(t.muted).child(text);
  // 틀(둥근 모서리, 배경, 테두리, 헤더)은 다른 패널 mod(Files, Changes 등)와 같게 그린다.
  return v_flex().id("jk-panel").size_full().min_h(0).rounded(10).overflow_hidden().border_2().border_color(t.border)
    .text_color(t.foreground).text_size(13)
    .child(h_flex().h(30).flex_none().bg(fade(t.background, HEADER_OPACITY)).px(14).gap(8).items_center().border_b(2).border_color(t.border)
      .child(div().font_semibold().child("Jenkins"))
      .child(div().flex_1().min_w(0).truncate().text_right().text_size(12).text_color(t.dim).child(at ? `${duration(Date.now() - at)} 전 읽음` : "")))
    .child(v_flex().id("jk-list").flex_1().min_h(0).overflow_y_scrollbar().p(6)
      .when(pipelines === null, (el) => el.child(div().p(8).text_size(12).text_color(t.dim).child("읽는 중…")))
      .when(active.length > 0, (el) => el.child(heading(`진행 중 ${active.length}`)).children(active.map((p) => panelRow(t, p, at))))
      .children(groups.flatMap((g) => {
        const members = rest.filter((p) => (p.group || "") === g);
        return [groupHeading(t, g, members), ...(folded(g) ? [] : members.map((p) => panelRow(t, p, at)))];
      })));
}
