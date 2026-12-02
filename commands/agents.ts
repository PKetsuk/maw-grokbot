/** maw grokbot agents — list the sidebar agents. */
import { Cdp } from "../lib/cdp";
import { activeAgentExpr, agentsExpr } from "../lib/dom";
import type { CommandMeta } from "../lib/command-types";
import { entryLine, loadChats, stamp, type Chat } from "../lib/store";

export const meta: CommandMeta = {
  name: "agents",
  help: "agents                       sidebar agents (active marked) · last message · message count",
};

interface AgentRow { name?: unknown; active?: unknown }

// With only the built-in "Grok Bot" agent left the app hides the roster, and activeAgentExpr
// skips headers that read "Grok Bot" on purpose. The header chip at the top still names it.
const defaultChipExpr = `[...document.querySelectorAll("*")].some(e => e.offsetParent && e.children.length === 0 && (e.textContent || "").trim() === "Grok Bot" && e.getBoundingClientRect().top < 90)`;

export async function run(log: (s: string) => void, _args: string[]) {
  const cdp = await Cdp.connect();
  try {
    const rows = await cdp.ev<unknown>(agentsExpr);
    const active = await cdp.ev<string | null>(activeAgentExpr);
    if (!Array.isArray(rows)) throw new Error("unexpected agents payload");
    const names = rows
      .filter((r): r is AgentRow => typeof r === "object" && r !== null && typeof r.name === "string")
      .map(r => r.name as string);
    // the open conversation can be missing from the roster rows (or its row
    // flag wrong); the chat header is the source of truth — prepend it then
    const list = active && !names.includes(active) ? [active, ...names] : names;
    if (!list.length) {
      if (await cdp.ev<boolean>(defaultChipExpr)) { log("● Grok Bot   (built-in agent only; the app hides the sidebar)"); return; }
      throw new Error("no agent rows found — Grok Bot UI changed?");
    }
    // last message + count come from the app's chat files on disk (lib/store); the list still works without them
    let chats: Chat[] = [];
    try { chats = loadChats(); } catch { /* no data folder: names only */ }
    const byName = new Map(chats.filter(c => c.inRoster).map(c => [c.name, c]));
    const w = Math.max(...list.map(n => n.length));
    for (const name of list) {
      const c = byName.get(name);
      const msgs = c ? c.entries.map(entryLine).filter(l => l && (l.who === "you" || l.who === "bot")) : [];
      const tail = c ? `  ${stamp(c.lastMs)}  ${String(msgs.length).padStart(4)} msgs` : "";
      log(`${name === active ? "●" : " "} ${name.padEnd(w)}${tail}`);
    }
  } finally {
    cdp.close();
  }
}
