/** maw grokbot read [--limit N] — print the active conversation's transcript. */
import { Cdp } from "../lib/cdp";
import { activeAgentExpr, readExpr } from "../lib/dom";
import type { CommandMeta } from "../lib/command-types";

export const meta: CommandMeta = {
  name: "read",
  help: "read [--limit N]             transcript of the active conversation (default 20)",
};

interface Row { you?: unknown; text?: unknown }

export async function run(log: (s: string) => void, args: string[]) {
  const limitIdx = args.indexOf("--limit");
  const limit = limitIdx >= 0 && args[limitIdx + 1] ? Number(args[limitIdx + 1]) : 20;
  if (!Number.isFinite(limit) || limit < 1) throw new Error("--limit needs a positive number");

  const cdp = await Cdp.connect();
  try {
    const agent = await cdp.ev<string | null>(activeAgentExpr);
    const rows = await cdp.ev<unknown>(readExpr);
    if (!Array.isArray(rows)) throw new Error("unexpected transcript payload");
    const msgs = rows
      .filter((r): r is Row => typeof r === "object" && r !== null && typeof r.text === "string" && (r.text as string).length > 0)
      .map(r => ({ you: r.you === true, text: String(r.text).replace(/\s+\n/gs, "\n") }));
    log(`— ${agent ?? "?"} (last ${Math.min(limit, msgs.length)} of ${msgs.length}) —`);
    for (const m of msgs.slice(-limit)) {
      const who = m.you ? "you" : "bot";
      log(`${who.padEnd(3)} ${m.text.replace(/\n/g, "\n    ")}`);
    }
  } finally {
    cdp.close();
  }
}
