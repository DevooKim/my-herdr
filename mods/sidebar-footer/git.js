// 이 mod가 들어 있는 설정 레포(my-herdr)의 git 상태를 읽고 원격과 동기화한다.

import { exec, appHome } from "herdr";

const STATUS_TIMEOUT_MS = 3000;
const SYNC_TIMEOUT_MS = 60_000;

const git = (cwd, args, timeout) => exec("git", args, { cwd, timeout })
  .catch((e) => ({ code: 1, stdout: "", stderr: String(e.message ?? e) }));

// mod 폴더는 레포를 가리키는 symlink라서, 그 안에서 git을 부르면 레포 루트가 나온다.
// 레포에 연결되지 않은 설치라면 null.
export async function findRepo() {
  const r = await git(`${appHome()}/mods/sidebar-footer`, ["rev-parse", "--show-toplevel"], STATUS_TIMEOUT_MS);
  return r.code === 0 ? r.stdout.trim() || null : null;
}

// 저장소가 아니거나 git이 실패하면 null.
export async function readStatus(cwd) {
  const r = await git(cwd, ["status", "--porcelain=v2", "--branch"], STATUS_TIMEOUT_MS);
  if (r.code !== 0) return null;
  const s = { branch: null, upstream: false, ahead: 0, behind: 0, changed: 0 };
  for (const line of r.stdout.split("\n")) {
    if (line.startsWith("# branch.head ")) s.branch = line.slice(14);
    else if (line.startsWith("# branch.upstream ")) s.upstream = true;
    else if (line.startsWith("# branch.ab ")) {
      const [a, b] = line.slice(12).split(" ");
      s.ahead = Number(a.slice(1)); s.behind = Number(b.slice(1));
    } else if (line && !line.startsWith("#")) s.changed++;
  }
  return s;
}

// fetch → pull --ff-only → push 순서로 돌린다. 갈라진 이력은 merge나 rebase를 대신 고르지 않고 pull에서 멈춘다.
// 커밋하지 않은 변경은 커밋하지 않고 그대로 둔다.
// 반환값의 pulled는 HEAD가 움직였는지다. 움직였으면 reloadRepo로 받아 온 변경을 Herdr에 다시 읽힌다.
export async function sync(cwd) {
  const head = async () => (await git(cwd, ["rev-parse", "HEAD"], STATUS_TIMEOUT_MS)).stdout.trim();
  const before = await head();
  for (const [step, args] of [["fetch", ["fetch", "--prune"]], ["pull", ["pull", "--ff-only"]], ["push", ["push"]]]) {
    const r = await git(cwd, args, SYNC_TIMEOUT_MS);
    if (r.code !== 0) return { error: `${step} 실패\n${(r.stderr || r.stdout).trim() || `code ${r.code}`}` };
  }
  return { pulled: (await head()) !== before };
}

// Herdr는 symlink 너머의 파일 변경을 감지하지 못하므로 레포의 reload.sh로 링크 시각을 갱신한다.
// 이 mod도 다시 읽혀 새로 만들어지므로 마지막에 부른다.
export function reloadRepo(cwd) {
  return exec(`${cwd}/reload.sh`, [], { cwd, timeout: STATUS_TIMEOUT_MS }).catch(() => null);
}
