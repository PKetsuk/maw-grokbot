/** maw grokbot log — query the app's local chat cache directly (no CDP; works with the window closed). */
import type { CommandMeta } from "../lib/command-types";
import { dataDir, entryLine, findChats, loadChats, stamp, type Chat } from "../lib/store";

export const meta: CommandMeta = {
  name: "log",
  help: "log [<agent>] [--limit N] [--grep T] [--jsonl]   chat history straight from disk (no window needed)",
  treeLines: [
    "log                           every conversation: last activity · entries · size · name",
    "log <agent> [--limit N] [--full]   one conversation, oldest → newest (default last 30;\n                              long entries cut at 8 lines unless --full)",
    "log --grep <text> [<agent>]   matching lines across conversations (case-insensitive)",
    "log [<agent>] --jsonl         raw entries, one JSON per line, with agent/agentId added",
    "                              data: GROKBOT_DATA or the app's folder; never prints secret requests",
  ],
};

function opt(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

export async function run(log: (s: string) => void, args: string[]): Promise<void | number> {
  const rest = args.slice(1);
  const valued = new Set(["--limit", "--grep"]);
  const positional = rest.filter((a, i) => !a.startsWith("--") && !valued.has(rest[i - 1] ?? ""));
  const ref = positional.join(" ").trim();
  const jsonl = rest.includes("--jsonl");
  const grep = opt(rest, "--grep");
  const limitRaw = opt(rest, "--limit");
  const limit = limitRaw ? Number(limitRaw) : 30;
  if (!Number.isFinite(limit) || limit < 1) throw new Error("--limit needs a positive number");
  if (rest.includes("--grep") && !grep) throw new Error("--grep needs text");

  const all = loadChats();
  let chats: Chat[] = all;
  if (ref) {
    const found = findChats(all, ref);
    if (!found.length) throw new Error(`no conversation matches "${ref}" — known: ${all.filter(x => x.inRoster).map(x => x.name).join(", ")}`);
    if (found.length > 1) {
      // two agents can share a name: never guess, show them and ask for an id
      log(`"${ref}" matches ${found.length} conversations — pick one by id:`);
      for (const x of found) log(`  ${x.id.slice(0, 8)}  ${x.name.padEnd(28)} ${stamp(x.lastMs)}  ${String(x.entries.length).padStart(4)} entries`);
      log(`use: maw grokbot log ${found[0].id.slice(0, 8)}`);
      return 2;
    }
    chats = found;
  }

  if (jsonl) {
    for (const c of chats) for (const e of c.entries) log(JSON.stringify({ agent: c.name, agentId: c.id, ...e }));
    return;
  }

  if (grep) {
    const g = grep.toLowerCase();
    let n = 0;
    for (const c of chats) {
      for (const e of c.entries) {
        const l = entryLine(e);
        if (!l || !l.text.toLowerCase().includes(g)) continue;
        n++;
        log(`${stamp(l.ms)}  ${c.name}  ${l.who}  ${l.text.replace(/\s*\n\s*/g, " ").slice(0, 200)}`);
      }
    }
    console.error(`${n} match${n === 1 ? "" : "es"} for "${grep}" in ${chats.length} conversation${chats.length === 1 ? "" : "s"}`);
    return n ? undefined : 1;
  }

  if (!ref) {
    log(`${dataDir()}/sand-client-persistence — ${all.length} conversations`);
    for (const c of all) {
      log(`${stamp(c.lastMs)}  ${String(c.entries.length).padStart(4)} entries  ${String(Math.round(c.bytes / 1024)).padStart(4)}K  ${c.id.slice(0, 8)}  ${c.name}`);
    }
    return;
  }

  const c = chats[0];
  const lines = c.entries.map(entryLine).filter((l): l is NonNullable<typeof l> => !!l);
  log(`— ${c.name} (${c.id.slice(0, 8)}) · last ${Math.min(limit, lines.length)} of ${lines.length} · VM store ${c.vmPath ?? "?"} —`);
  const full = rest.includes("--full");
  const pad = "\n" + " ".repeat(24);
  for (const l of lines.slice(-limit)) {
    let body = l.text.split("\n").filter(t => t.trim()).map(t => t.trimEnd());
    if (!full && body.length > 8) body = [...body.slice(0, 8), `… ${body.length - 8} more lines (--full)`];
    log(`${stamp(l.ms)}  ${l.who.padEnd(5)} ${body.join(pad)}`);
  }
}
