// Gemini CLI의 로그인(~/.gemini/oauth_creds.json)으로 Code Assist의 retrieveUserQuota를 불러 응답을 출력한다.
// 로그인 정보가 없거나 갱신에 실패하면 {"error":"login"}을 출력한다.
// 토큰은 갱신해도 파일에 다시 쓰지 않는다. 파일은 Gemini CLI가 관리한다.
import { readFile, readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

const API = "https://cloudcode-pa.googleapis.com/v1internal";
const login = () => { console.log(JSON.stringify({ error: "login" })); process.exit(0); };

// client id·secret은 레포에 두지 않고 설치된 Gemini CLI 번들에서 찾는다.
async function client(bundle) {
  for (const name of await readdir(bundle)) {
    if (!name.endsWith(".js")) continue;
    const text = await readFile(join(bundle, name), "utf8");
    const id = text.match(/OAUTH_CLIENT_ID = "([^"]+)"/)?.[1];
    const secret = text.match(/OAUTH_CLIENT_SECRET = "([^"]+)"/)?.[1];
    if (id && secret) return { id, secret };
  }
  return null;
}

async function accessToken(bundle) {
  const creds = JSON.parse(await readFile(join(homedir(), ".gemini", "oauth_creds.json"), "utf8").catch(() => "null"));
  if (!creds) process.exit(0);
  if (creds.access_token && creds.expiry_date > Date.now() + 60_000) return creds.access_token;
  const c = creds.refresh_token && await client(bundle);
  if (!c) login();
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({ client_id: c.id, client_secret: c.secret, refresh_token: creds.refresh_token, grant_type: "refresh_token" }),
    signal: AbortSignal.timeout(15_000),
  });
  const token = res.ok ? (await res.json()).access_token : null;
  return token || login();
}

async function call(token, method, body) {
  const res = await fetch(`${API}:${method}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  if (res.status === 401) login();
  if (!res.ok) process.exit(0);
  return res.json();
}

const token = await accessToken(process.argv[2]);
const metadata = { ideType: "IDE_UNSPECIFIED", platform: "PLATFORM_UNSPECIFIED", pluginType: "GEMINI" };
const load = await call(token, "loadCodeAssist", { metadata });
const project = typeof load.cloudaicompanionProject === "string" ? load.cloudaicompanionProject : load.cloudaicompanionProject?.id;
const quota = await call(token, "retrieveUserQuota", { project });
console.log(JSON.stringify({ tier: load.paidTier?.name ?? load.currentTier?.name ?? null, buckets: quota.buckets ?? [] }));
