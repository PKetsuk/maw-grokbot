/** maw grokbot agents — list the sidebar agents. */
import { Cdp } from "../lib/cdp";
import { activeAgentExpr, agentsExpr } from "../lib/dom";
import type { CommandMeta } from "../lib/command-types";

export const meta: CommandMeta = {
  name: "agents",
  help: "agents                       sidebar agents (active marked)",
};

interface AgentRow { name?: unknown; active?: unknown }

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
    if (!list.length) throw new Error("no agent rows found — Grok Bot UI changed?");
    for (const name of list) log(`${name === active ? "●" : " "} ${name}`);
  } finally {
    cdp.close();
  }
}
