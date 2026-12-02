/** maw grokbot chat <text...> — send, wait for the agent's reply, print it. */
import { Cdp } from "../lib/cdp";
import { activeAgentExpr, readExpr, sendExpr } from "../lib/dom";
import type { CommandMeta } from "../lib/command-types";
import { DEFAULT_TIMEOUT_S, ReplyWatch, WAIT_STEP_S, busyExpr, stageLine, unansweredBefore, type ReplyRow } from "../lib/reply";

export const meta: CommandMeta = {
  name: "chat",
  help: "chat <text...> [--timeout S] [--to NAME] send, wait for the reply, print it (default 180s)",
  treeLines: [
    "chat <text...> [--timeout S]   send, wait for the reply, print it",
    "                              stderr: sent ✓ (row N) · waiting Ns… every 15s · reply ✓ in Ns,",
    "                              or STALLED: no reply in Ns (last row: …) with exit code 2",
    "                              --to NAME: refuse to send unless NAME's conversation is open (exit 3)",
    "                              window switched mid-wait: SWITCHED … with exit code 3, nothing printed",
  ],
};

interface Row { you?: unknown; text?: unknown }
interface SendResult { sent?: unknown; reason?: unknown }

const POLL_MS = 1500;

function toRows(v: unknown): ReplyRow[] {
  if (!Array.isArray(v)) throw new Error("unexpected transcript payload");
  return v
    .filter((r): r is Row => typeof r === "object" && r !== null && typeof r.text === "string" && (r.text as string).length > 0)
    .map(r => ({ you: r.you === true, text: String(r.text) }));
}

export async function run(log: (s: string) => void, args: string[]): Promise<void | number> {
  const rest = args.slice(1);
  const drop = new Set<number>();
  rest.forEach((a, i) => {
    if (a === "--timeout" || a === "--to" || (i > 0 && (rest[i - 1] === "--timeout" || rest[i - 1] === "--to"))) drop.add(i);
  });
  const text = rest.filter((_, i) => !drop.has(i)).join(" ").trim();
  const ti = args.indexOf("--timeout");
  const timeoutMs = (ti >= 0 && args[ti + 1] ? Number(args[ti + 1]) : DEFAULT_TIMEOUT_S) * 1000;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new Error("--timeout needs a positive number of seconds");
  const toi = args.indexOf("--to");
  const want = toi >= 0 ? (args[toi + 1] ?? "").trim() : "";
  if (toi >= 0 && !want) throw new Error("--to needs an agent name");
  if (!text) throw new Error("usage: maw grokbot chat <text...> [--timeout S] [--to NAME]");

  const cdp = await Cdp.connect();
  // progress goes to stderr; stdout carries the reply alone
  const stage = (s: string) => console.error(s);
  try {
    // the app can move to another conversation by itself (a bot posting a scheduled report) or by a click:
    // pin the conversation we send to, and never read another one's rows as the reply
    const agent = await cdp.ev<string | null>(activeAgentExpr);
    if (want && !(agent ?? "").toLowerCase().startsWith(want.toLowerCase())) {
      stage(`NOT SENT: open conversation is "${agent ?? "?"}", not "${want}" — run: maw grokbot open "${want}"`);
      return 3;
    }
    stage(`to: ${agent ?? "?"}`);
    const baseline = toRows(await cdp.ev<unknown>(readExpr));
    const res = await cdp.ev<unknown>(sendExpr(text));
    if (typeof res !== "object" || res === null || (res as SendResult).sent !== true) {
      throw new Error(String((res as SendResult)?.reason ?? "send failed"));
    }
    // the app queues a message behind a turn that is still in progress
    const owed = unansweredBefore(baseline);
    if (owed > 0) stage(`note: ${owed} earlier message${owed === 1 ? "" : "s"} still without a reply — that answer may be reported first`);

    const watch = new ReplyWatch(text, baseline, timeoutMs, Date.now());
    let announced = 0; // last multiple of WAIT_STEP_S reported as waiting
    for (let poll = 0; ; poll++) {
      if (poll > 0) await Bun.sleep(POLL_MS);
      const now = await cdp.ev<string | null>(activeAgentExpr);
      if (now !== agent) {
        stage(`SWITCHED: window moved to "${now ?? "?"}" while waiting (sent to "${agent ?? "?"}") — reply not read; run: maw grokbot open "${agent ?? ""}" && maw grokbot read`);
        return 3;
      }
      const rows = toRows(await cdp.ev<unknown>(readExpr));
      const st = watch.tick(Date.now(), { rows, busy: await cdp.ev<boolean>(busyExpr) });
      if (st.kind === "sending") continue;
      if (st.kind === "sent") {
        stage(stageLine(st));
      } else if (st.kind === "waiting") {
        const mark = Math.floor(st.elapsedS / WAIT_STEP_S);
        if (mark > announced) {
          announced = mark;
          stage(`waiting ${mark * WAIT_STEP_S}s…`);
        }
      } else {
        stage(stageLine(st));
        if (st.kind === "stalled") return 2;
        log("");
        log(st.text.replace(/\n/g, "\n  "));
        return;
      }
    }
  } finally {
    cdp.close();
  }
}
