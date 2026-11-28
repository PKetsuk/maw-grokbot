/** maw grokbot chat <text...> — send, wait for the agent's reply, print it. */
import { Cdp } from "../lib/cdp";
import { activeAgentExpr, readExpr, sendExpr } from "../lib/dom";
import type { CommandMeta } from "../lib/command-types";

export const meta: CommandMeta = {
  name: "chat",
  help: "chat <text...> [--timeout S] send, wait for the reply, print it (default 180s)",
  treeLines: [
    "chat <text...> [--timeout S]   send, wait for the reply, print it",
    "                              reply = first non-you row after the send,",
    "                              printed once its text stops changing",
  ],
};

interface Row { you?: unknown; text?: unknown }
interface SendResult { sent?: unknown; reason?: unknown }

function toRows(v: unknown): { you: boolean; text: string }[] {
  if (!Array.isArray(v)) throw new Error("unexpected transcript payload");
  return v
    .filter((r): r is Row => typeof r === "object" && r !== null && typeof r.text === "string" && (r.text as string).length > 0)
    .map(r => ({ you: r.you === true, text: String(r.text) }));
}

export async function run(log: (s: string) => void, args: string[]) {
  const rest = args.slice(1);
  const drop = new Set<number>();
  rest.forEach((a, i) => {
    if (a === "--timeout" || (i > 0 && rest[i - 1] === "--timeout")) drop.add(i);
  });
  const text = rest.filter((_, i) => !drop.has(i)).join(" ").trim();
  const ti = args.indexOf("--timeout");
  const timeoutMs = (ti >= 0 && args[ti + 1] ? Number(args[ti + 1]) : 180) * 1000;
  if (!text) throw new Error("usage: maw grokbot chat <text...> [--timeout S]");

  const cdp = await Cdp.connect();
  try {
    const agent = await cdp.ev<string | null>(activeAgentExpr);
    const before = toRows(await cdp.ev<unknown>(readExpr)).length;
    const res = await cdp.ev<unknown>(sendExpr(text));
    if (typeof res !== "object" || res === null || (res as SendResult).sent !== true) {
      throw new Error(String((res as SendResult)?.reason ?? "send failed"));
    }
    log(`✓ sent to ${agent ?? "?"}; waiting for reply…`);

    // first non-you row that appears after our send
    const deadline = Date.now() + timeoutMs;
    let replyRow = -1;
    while (Date.now() < deadline) {
      await new Promise(r => setTimeout(r, 2000));
      const rows = toRows(await cdp.ev<unknown>(readExpr));
      for (let i = before; i < rows.length; i++) {
        if (!rows[i].you) { replyRow = i; break; }
      }
      if (replyRow >= 0) break;
    }
    if (replyRow < 0) throw new Error(`no reply within ${timeoutMs / 1000}s — try \`maw grokbot read\` later`);

    // wait until the reply text stabilizes (streaming finished)
    let last = "";
    let stable = 0;
    while (Date.now() < deadline) {
      await new Promise(r => setTimeout(r, 1500));
      const rows = toRows(await cdp.ev<unknown>(readExpr));
      const current = rows[replyRow]?.text ?? "";
      if (current === last && current.length > 0) {
        stable++;
        if (stable >= 2) break;
      } else {
        stable = 0;
        last = current;
      }
    }
    log("");
    log(last.replace(/\n/g, "\n  "));
  } finally {
    cdp.close();
  }
}
