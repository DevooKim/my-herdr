// 푸터의 시스템 CPU·메모리 사용량 칩.

import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { exec, appHome } from "herdr";

const GB = 1024 ** 3;
let state = { cpu: null, used: null, total: null };

export async function refreshSys() {
  const r = await exec("/bin/sh", [`${appHome()}/mods/status-right/sys-stats.sh`], { timeout: 10_000 });
  const [cpu, used, total] = r.stdout.trim().split(/\s+/).map(Number);
  if ([cpu, used, total].every(Number.isFinite) && total > 0) state = { cpu, used, total };
}

const color = (t, pct) => (pct === null ? t.dim : pct >= 90 ? t.blocked : pct >= 70 ? t.working : t.foreground);

export function sysChip(t) {
  const { cpu, used, total } = state;
  const memPct = total ? (used / total) * 100 : null;
  const item = (label, value, pct) => h_flex().gap(4).items_center()
    .child(div().text_color(t.dim).child(label))
    .child(div().text_color(color(t, pct)).child(value));
  return h_flex().flex_none().px(6).gap(12).items_center()
    .child(item("CPU", cpu === null ? "–" : `${cpu}%`, cpu))
    .child(item("MEM", used === null ? "–" : `${(used / GB).toFixed(1)}G`, memPct));
}
