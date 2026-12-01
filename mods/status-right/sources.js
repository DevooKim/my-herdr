// 에이전트별 사용량을 읽는다. 이 컴퓨터에 없는 도구는 빠지고,
// 설치는 됐지만 읽지 못한 도구는 note로 이유를 보여 준다.
// provider: { id, name, icon, tint?, plan?, asOf?, rows, stats?, note? }
// row: { key, label, short, used: 퍼센트 | null, resets: ms | null, span: 창 길이 ms | null }
// used가 null이면 리셋 시각이 지난 뒤로 새 보고가 없다는 뜻이다.

import { exec, home, appHome, readTextFile, shared, setShared } from "herdr";

const SLOW_MS = 5 * 60_000; // Anthropic API는 자주 부르면 429를 돌려준다.
const RETRY_MS = 60_000;
const WEEK_MS = 7 * 24 * 3600_000;
const TICKS_PER_USD = 1e10;

const here = () => `${appHome()}/mods/status-right`;
const time = (text) => (text && !Number.isNaN(Date.parse(text)) ? Date.parse(text) : null);
const sec = (s) => (typeof s === "number" ? s * 1000 : null);

async function readJson(path) {
  const text = await readTextFile(path);
  return text ? JSON.parse(text) : null;
}

async function quietly(read) {
  try {
    return await read();
  } catch {
    return null;
  }
}

async function script(name, timeout) {
  const r = await exec("/bin/sh", [`${here()}/${name}`], { timeout });
  const out = r.code === 0 ? r.stdout.trim() : "";
  return out ? JSON.parse(out.split("\n").pop()) : null;
}

// read 결과를 shared에 SLOW_MS 동안 보관한다. 실패하면 마지막 성공값을 유지하고 1분 뒤 다시 시도한다.
// 토큰은 스크립트 밖으로 나오지 않으므로 여기에는 사용량 숫자만 저장된다.
async function kept(key, force, read) {
  const old = shared(key);
  if (!force && old && Date.now() - old.at < SLOW_MS) return old.value;
  const value = await quietly(read);
  if (value !== null) setShared(key, { at: Date.now(), value });
  else setShared(key, { at: Date.now() - SLOW_MS + RETRY_MS, value: old?.value ?? null });
  return value ?? old?.value ?? null;
}

const HOUR = 3600_000;
const SPAN = { short: 5 * HOUR, week: 7 * 24 * HOUR, day: 24 * HOUR };

function row(key, label, short, used, resets, span = null) {
  const live = typeof used === "number" && (resets === null || resets > Date.now());
  return { key, label, short, used: live ? Math.round(used) : null, resets: live ? resets : null, span };
}

// ---- Claude ---------------------------------------------------------------

function claudeApiRows(d) {
  if (Array.isArray(d?.limits)) {
    return d.limits.flatMap((l, i) => {
      if (l.kind === "session") return [row("short", "5시간", "5h", l.percent, time(l.resets_at), SPAN.short)];
      if (l.kind === "weekly_all") return [row("week", "주간", "1w", l.percent, time(l.resets_at), SPAN.week)];
      const model = l.scope?.model?.display_name;
      return model ? [row(`model-${i}`, `${model} 주간`, model, l.percent, time(l.resets_at), SPAN.week)] : [];
    });
  }
  const fields = [["five_hour", "short", "5시간", "5h", SPAN.short], ["seven_day", "week", "주간", "1w", SPAN.week], ["seven_day_opus", "opus", "Opus 주간", "Opus", SPAN.week], ["seven_day_sonnet", "sonnet", "Sonnet 주간", "Sonnet", SPAN.week]];
  return fields.flatMap(([f, key, label, short, span]) => (d?.[f] ? [row(key, label, short, d[f].utilization, time(d[f].resets_at), span)] : []));
}

async function claudeApi() {
  const rows = claudeApiRows(await script("claude-usage.sh", 20_000));
  return rows.length ? rows : null;
}

// statusLine 명령이 입력 JSON을 이 파일에 저장해 두면 API 대신 쓴다.
async function claudeStatusLine() {
  const limits = (await readJson(`${home()}/.claude/.last-statusline.json`))?.rate_limits;
  if (!limits) return null;
  return [
    row("short", "5시간", "5h", limits.five_hour?.used_percentage, sec(limits.five_hour?.resets_at), SPAN.short),
    row("week", "주간", "1w", limits.seven_day?.used_percentage, sec(limits.seven_day?.resets_at), SPAN.week),
  ];
}

async function claude(force) {
  const base = { id: "claude", name: "Claude", icon: "icons/claude.svg" };
  const rows = (await kept("agent-usage.claude", force, claudeApi)) ?? (await quietly(claudeStatusLine));
  if (rows) return { ...base, rows };
  const installed = await exec("/bin/sh", ["-c", "command -v claude"], { timeout: 5000 }).catch(() => null);
  return installed?.code === 0 ? { ...base, rows: [], note: "사용량을 읽지 못했습니다." } : null;
}

// ---- Codex ----------------------------------------------------------------

function findLimits(node) {
  if (!node || typeof node !== "object") return null;
  if (node.rate_limits && typeof node.rate_limits === "object") return node.rate_limits;
  for (const value of Object.values(node)) {
    const found = findLimits(value);
    if (found) return found;
  }
  return null;
}

// app-server(camelCase)와 세션 로그(snake_case) 둘 다 받는다.
// primary/secondary는 순서가 아니라 창 길이로 5시간·주간을 고른다.
function codexRows(limits) {
  const pick = (w) => (w ? { used: w.usedPercent ?? w.used_percent, minutes: w.windowDurationMins ?? w.window_minutes, resets: w.resetsAt ?? w.resets_at } : null);
  const all = [pick(limits.primary), pick(limits.secondary)].filter(Boolean);
  if (!all.length) return null;
  const shortest = all.find((w) => w.minutes <= 300) ?? all[0];
  const longest = all.find((w) => w.minutes >= 10080) ?? all[1];
  const plan = limits.planType ?? limits.plan_type;
  return {
    plan: typeof plan === "string" ? plan.replace(/^./, (c) => c.toUpperCase()) : null,
    rows: [
      row("short", "5시간", "5h", shortest?.used, sec(shortest?.resets), (shortest?.minutes ?? 300) * 60_000),
      row("week", "주간", "1w", longest?.used, sec(longest?.resets), (longest?.minutes ?? 10080) * 60_000),
    ],
  };
}

async function codexLive() {
  const answer = await script("codex-live.sh", 30_000);
  const limits = answer?.result?.rateLimits;
  return limits ? codexRows(limits) : null;
}

async function codexLog() {
  const entry = await script("codex-limits.sh", 10_000);
  const limits = findLimits(entry);
  const found = limits && codexRows(limits);
  return found ? { ...found, asOf: time(entry.timestamp) } : null;
}

async function codex(force) {
  const base = { id: "codex", name: "Codex", icon: "icons/codex.svg" };
  const live = await kept("agent-usage.codex", force, codexLive);
  if (live) return { ...base, ...live };
  const log = await quietly(codexLog);
  if (log) return { ...base, ...log, note: "마지막 세션 기록입니다. codex login 후 실시간으로 읽습니다." };
  const installed = await quietly(() => readTextFile(`${home()}/.codex/config.toml`));
  return installed ? { ...base, rows: [], note: "사용량을 읽지 못했습니다. Codex 로그인을 확인하세요." } : null;
}

// ---- Antigravity ----------------------------------------------------------

const AGY_BUCKETS = [
  ["gemini-5h", "short", "5시간", "5h", SPAN.short],
  ["gemini-weekly", "week", "주간", "1w", SPAN.week],
  ["3p-5h", "3p-short", "3P 5시간", "3P 5h", SPAN.short],
  ["3p-weekly", "3p-week", "3P 주간", "3P 1w", SPAN.week],
];

function agyRows(quota, savedAt) {
  if (!quota || typeof quota !== "object") return [];
  const resetOf = (b) => time(b.reset_time) ?? (typeof b.reset_in_seconds === "number" && savedAt ? savedAt + b.reset_in_seconds * 1000 : null);
  const rows = [];
  const seen = new Set();
  for (const [id, key, label, short, span] of AGY_BUCKETS) {
    const b = quota[id];
    if (!b || b.disabled || typeof b.remaining_fraction !== "number") continue;
    seen.add(id);
    rows.push(row(key, label, short, (1 - b.remaining_fraction) * 100, resetOf(b), span));
  }
  for (const [id, b] of Object.entries(quota)) {
    if (seen.has(id) || !b || b.disabled || typeof b.remaining_fraction !== "number") continue;
    const span = /5h|short/i.test(id) ? SPAN.short : /week/i.test(id) ? SPAN.week : null;
    rows.push(row(`agy-${id}`, id, id, (1 - b.remaining_fraction) * 100, resetOf(b), span));
  }
  return rows;
}

// Antigravity CLI의 /statusline 스크립트(agy-statusline.sh)가 저장한 최신 상태 JSON을 읽는다.
async function antigravity() {
  const base = { id: "antigravity", name: "Antigravity", icon: "icons/antigravity.svg" };
  const snap = await quietly(() => readJson(`${appHome()}/data/agy-statusline.json`));
  if (snap) {
    const savedAt = typeof snap.saved_at === "number" ? snap.saved_at : null;
    const rows = agyRows(snap.quota, savedAt);
    if (rows.length) return { ...base, asOf: savedAt, rows };
  }
  const installed = await exec("/bin/sh", ["-c", "command -v agy"], { timeout: 5000 }).catch(() => null);
  return installed?.code === 0
    ? { ...base, rows: [], note: "agy에서 /statusline 설정 후 사용량이 표시됩니다." }
    : null;
}

// ---- Grok -----------------------------------------------------------------

function compact(n) {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${Math.round(n / 1e3)}K`;
  return String(n);
}

async function grokWeek() {
  const r = await exec("/bin/sh", ["-c", 'find "$HOME/.grok/sessions" -name usage.json -mtime -7 2>/dev/null | head -200'], { timeout: 15_000 });
  const files = r.stdout.split("\n").filter(Boolean);
  const all = await Promise.all(files.map((f) => quietly(() => readJson(f))));
  const recent = all.filter((u) => u?.session && (time(u.updatedAt) ?? 0) > Date.now() - WEEK_MS);
  return recent.reduce((sum, u) => ({
    sessions: sum.sessions + 1,
    tokens: sum.tokens + (u.session.totalTokens ?? 0),
    ticks: sum.ticks + (u.session.costUsdTicks ?? 0),
  }), { sessions: 0, tokens: 0, ticks: 0 });
}

// Grok은 시작할 때와 /usage를 열 때만 요금제 사용량을 로그에 남기므로 그 시점의 스냅샷이다.
async function grokPlan() {
  const r = await exec("/bin/sh", ["-c", 'tail -c 8000000 "$HOME/.grok/logs/unified.jsonl" 2>/dev/null | grep "billing: fetched credits config" | tail -1'], { timeout: 15_000 });
  const line = r.stdout.trim();
  const entry = line ? JSON.parse(line) : null;
  const config = entry?.ctx?.config;
  if (typeof config?.creditUsagePercent !== "number") return null;
  const weekly = /WEEKLY/i.test(config.currentPeriod?.type ?? "");
  return {
    plan: entry.ctx.subscriptionTier ?? null,
    asOf: time(entry.ts),
    rows: [row("period", weekly ? "주간" : "이번 기간", weekly ? "1w" : "기간", config.creditUsagePercent, time(config.currentPeriod?.end), weekly ? SPAN.week : null)],
  };
}

async function grok(force) {
  const installed = await quietly(() => readTextFile(`${home()}/.grok/version.json`));
  if (!installed) return null;
  const plan = await quietly(grokPlan);
  const week = (await kept("agent-usage.grok", force, grokWeek)) ?? { sessions: 0, tokens: 0, ticks: 0 };
  return {
    id: "grok", name: "Grok", icon: "icons/grok.svg", tint: true,
    plan: plan?.plan ?? null, asOf: plan?.asOf ?? null, rows: plan?.rows ?? [],
    stats: [["세션", String(week.sessions)], ["토큰", compact(week.tokens)], ["비용", `$${(week.ticks / TICKS_PER_USD).toFixed(2)}`]],
    note: plan ? "세션·토큰·비용은 최근 7일 합계입니다." : "최근 7일 합계입니다. Grok을 한 번 열면 요금제 사용량이 나옵니다.",
  };
}

export async function readAll(force = false) {
  const found = await Promise.all([quietly(() => claude(force)), quietly(() => codex(force)), quietly(() => antigravity()), quietly(() => grok(force))]);
  return found.filter(Boolean);
}
