// Imports agent chats into T3 using T3's own built-in importer, over the local T3 server.
// T3 limits: only chats changed in the last 30 days, 200 messages each. A chat you continued inside T3
// is skipped (not updated from the terminal). An imported thread you delete comes back; archive it instead.
// Usage: node sync.mjs          (preview only)
//        node sync.mjs --apply  (import)
import { readFileSync, readlinkSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";

const apply = process.argv.includes("--apply");
const home = join(homedir(), ".t3");
// Wait for T3 to be listening (just after a reboot it may still be starting).
async function findServer() {
  const deadline = Date.now() + 120_000;
  for (;;) {
    try {
      const server = JSON.parse(readFileSync(join(home, "userdata", "server-runtime.json"), "utf8"));
      const origin = new URL(server.origin);
      if (!["127.0.0.1", "localhost", "[::1]"].includes(origin.hostname)) throw new Error("T3 is not on a local address");
      // Use the binary of the running server, so the versions always match. Refuse anything else
      // (a stale file could point at a reused process id).
      const t3 = readlinkSync(`/proc/${server.pid}/exe`).replace(/ \(deleted\)$/, "");
      if (!t3.startsWith(join(home, "runtime", "versions") + "/") || !t3.endsWith("/t3")) {
        throw new Error("server-runtime.json does not point at a T3 process");
      }
      await fetch(origin, { signal: AbortSignal.timeout(2_000) });
      return { origin, t3 };
    } catch (error) {
      if (Date.now() > deadline) throw new Error(`T3 is not ready: ${error.message}`);
      await new Promise((ok) => setTimeout(ok, 3_000));
    }
  }
}
const { origin, t3 } = await findServer();
const token = execFileSync(t3, ["auth", "session", "issue", "--scope", "orchestration:read",
  ...(apply ? ["--scope", "orchestration:operate"] : []), "--ttl", "15m", "--label", "chat-sync",
  "--token-only", "--base-dir", home], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

const res = await fetch(new URL("/api/auth/websocket-ticket/rpc", origin), {
  method: "POST", headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) });
if (!res.ok) throw new Error(`T3 refused the login: HTTP ${res.status}`);
const { ticket } = await res.json();

const ws = new WebSocket(`ws://${origin.host}/ws?orchestrationProtocol=2&wsTicket=${encodeURIComponent(ticket)}`);
await new Promise((ok, no) => {
  const timer = setTimeout(() => no(new Error("Timed out connecting to T3")), 10_000);
  ws.onopen = () => { clearTimeout(timer); ok(); };
  ws.onerror = () => no(new Error("Cannot connect to T3"));
});
let seq = 0;
function call(tag, payload) {
  const id = String(++seq);
  return new Promise((ok, no) => {
    const timer = setTimeout(() => no(new Error(`${tag} timed out`)), 600_000);
    ws.onclose = () => no(new Error(`${tag}: connection closed`));
    ws.onmessage = ({ data }) => {
      const f = JSON.parse(String(data));
      if (f._tag === "Defect" || f._tag === "ClientProtocolError") {
        clearTimeout(timer);
        return no(new Error(`${tag}: T3 protocol error ${JSON.stringify(f).slice(0, 500)}`));
      }
      if (f._tag !== "Exit" || f.requestId !== id) return;
      clearTimeout(timer);
      f.exit._tag === "Success" ? ok(f.exit.value) : no(new Error(`${tag} failed: ${JSON.stringify(f.exit).slice(0, 500)}`));
    };
    ws.send(JSON.stringify({ _tag: "Request", id, tag, payload, headers: [] }));
  });
}

const scan = await call("agentSessions.scan", {});
if (scan.truncated) console.log("warning: T3 cut the scan short");
for (const c of scan.candidates) {
  const line = `${c.path} [${c.sources.join(", ")}] ${c.threadCount} sessions`;
  if (!c.projectId) { console.log(`skip (not a T3 project): ${line}`); continue; }
  if (!c.threadCount) continue;
  if (!apply) { console.log(`found: ${line}`); continue; }
  try {
    const r = await call("agentSessions.import", { projectId: c.projectId, expectedWorkspaceRoot: c.path });
    // importedCount counts new threads only; updates to existing threads are not reported by T3.
    console.log(`${line}: ${r.importedCount} new threads, ${r.skippedCount} skipped`);
  } catch (error) {
    console.error(`failed: ${c.path}: ${error.message}`);
    process.exitCode = 1;
  }
}
ws.onclose = null;
ws.close();
