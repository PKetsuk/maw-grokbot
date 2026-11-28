/** maw grokbot open <name> — switch the active conversation by sidebar click. */
import { Cdp } from "../lib/cdp";
import { activeAgentExpr, openExpr } from "../lib/dom";
import type { CommandMeta } from "../lib/command-types";

export const meta: CommandMeta = {
  name: "open",
  help: "open <name>                  switch conversation (prefix match)",
};

export async function run(log: (s: string) => void, args: string[]) {
  const name = args[1];
  if (!name) throw new Error("usage: maw grokbot open <name>");
  const cdp = await Cdp.connect();
  try {
    const res = await cdp.ev<unknown>(openExpr(name));
    const clicked = typeof res === "object" && res !== null && "clicked" in res && res.clicked === true;
    if (!clicked) {
      const known = typeof res === "object" && res !== null && "known" in res ? res.known : undefined;
      const list = Array.isArray(known) ? known.filter((k): k is string => typeof k === "string").join(", ") : "none found";
      throw new Error(`no roster agent matches "${name}" — known: ${list}`);
    }
    await new Promise(r => setTimeout(r, 800));
    const active = await cdp.ev<string | null>(activeAgentExpr);
    log(`opened: ${active ?? "?"}`);
  } finally {
    cdp.close();
  }
}
