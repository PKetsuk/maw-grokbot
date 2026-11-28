// Drive `relic5 mcp` (stdio JSON-RPC) to list its tools, then call semantic search.
import { spawn } from "node:child_process";

const query = process.argv[2] ?? "maw plugin cli";
const child = spawn("relic5", ["mcp"], { stdio: ["pipe", "pipe", "inherit"] });
let buf = "";
const send = (o) => child.stdin.write(JSON.stringify(o) + "\n");
const pending = new Map(); let id = 0;

const timeout = setTimeout(() => { console.error("TIMEOUT"); child.kill(); process.exit(1); }, 90_000);

child.stdout.on("data", (d) => {
  buf += d.toString();
  let nl;
  while ((nl = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
    if (!line) continue;
    let msg; try { msg = JSON.parse(line); } catch { continue; }
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  }
});
const rpc = (method, params) => new Promise(res => { const i = ++id; pending.set(i, res); send({ jsonrpc: "2.0", id: i, method, params }); });

const init = await rpc("initialize", {
  protocolVersion: "2024-11-05",
  capabilities: {}, clientInfo: { name: "maw-plugin-research", version: "0.1" }
});
console.error("server:", init.result?.serverInfo?.name, init.result?.serverInfo?.version);
send({ jsonrpc: "2.0", method: "notifications/initialized" });

const tools = await rpc("tools/list", {});
for (const t of tools.result.tools)
  console.error(`tool: ${t.name} — ${(t.description || "").split("\n")[0].slice(0, 140)}`);

// pick a semantic-ish search tool
const pick = tools.result.tools.find(t => /semantic/i.test(t.name)) ||
             tools.result.tools.find(t => /search/i.test(t.name));
if (!pick) { console.error("no search tool"); child.kill(); process.exit(1); }
console.error(`calling: ${pick.name} ${JSON.stringify(pick.inputSchema?.properties ?? {})}`);
const args = {}; const props = Object.keys(pick.inputSchema?.properties ?? {});
if (props.includes("query")) args.query = query;
else if (props.includes("q")) args.q = query;
if (props.includes("limit")) args.limit = 12;
const res = await rpc("tools/call", { name: pick.name, arguments: args });
const text = (res.result?.content ?? []).map(c => c.text ?? "").join("\n");
console.log(text.slice(0, 6000));
clearTimeout(timeout); child.kill(); process.exit(0);
