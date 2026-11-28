/** maw grokbot open <name> — switch the active conversation by roster click. */
import { Cdp } from "../lib/cdp";
import { activeAgentExpr, rowCenterExpr } from "../lib/dom";
import type { CommandMeta } from "../lib/command-types";

export const meta: CommandMeta = {
  name: "open",
  help: "open <name>                  switch conversation (prefix match)",
};

interface RowCenter { found?: unknown; x?: unknown; y?: unknown; known?: unknown }

export async function run(log: (s: string) => void, args: string[]) {
  const name = args[1];
  if (!name) throw new Error("usage: maw grokbot open <name>");
  const cdp = await Cdp.connect();
  try {
    const want = name.toLowerCase();
    // the roster reorders after a switch — re-derive coordinates each attempt
    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await cdp.ev<unknown>(rowCenterExpr(name));
      if (typeof res !== "object" || res === null || !("found" in res) || res.found !== true) {
        const known = typeof res === "object" && res !== null && "known" in res ? res.known : undefined;
        const list = Array.isArray(known) ? known.filter((k): k is string => typeof k === "string").join(", ") : "none found";
        throw new Error(`no roster agent matches "${name}" — known: ${list}`);
      }
      const r = res as RowCenter;
      if (typeof r.x !== "number" || typeof r.y !== "number") throw new Error("row center missing coordinates");
      await cdp.clickAt(r.x, r.y);
      await new Promise(resolve => setTimeout(resolve, 1200));
      const active = await cdp.ev<string | null>(activeAgentExpr);
      if (active && active.toLowerCase().startsWith(want)) {
        log(`opened: ${active}`);
        return;
      }
    }
    throw new Error(`click did not switch to "${name}" — header unchanged`);
  } finally {
    cdp.close();
  }
}
