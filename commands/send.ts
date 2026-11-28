/** maw grokbot send <text...> — compose and send one message in the active chat. */
import { Cdp } from "../lib/cdp";
import { activeAgentExpr, sendExpr } from "../lib/dom";
import type { CommandMeta } from "../lib/command-types";

export const meta: CommandMeta = {
  name: "send",
  help: "send <text...>               send one message to the active agent",
};

interface SendResult { sent?: unknown; reason?: unknown }

export async function run(log: (s: string) => void, args: string[]) {
  const text = args.slice(1).join(" ").trim();
  if (!text) throw new Error("usage: maw grokbot send <text...>");
  const cdp = await Cdp.connect();
  try {
    const agent = await cdp.ev<string | null>(activeAgentExpr);
    const res = await cdp.ev<unknown>(sendExpr(text));
    if (typeof res !== "object" || res === null) throw new Error("unexpected send payload");
    const r = res as SendResult;
    if (r.sent !== true) throw new Error(String(r.reason ?? "send failed"));
    log(`✓ sent to ${agent ?? "?"}: ${text.slice(0, 120)}${text.length > 120 ? "…" : ""}`);
  } finally {
    cdp.close();
  }
}
