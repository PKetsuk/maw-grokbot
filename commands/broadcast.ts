/**
 * maw grokbot broadcast <text...> --all | --agents "A,B" [--skip "C,D"] [--no-wait] [--timeout S] [--dry]
 *
 * Send one message to several agents, then collect every reply at once.
 * Sending is one at a time (one window): open the agent's row, check the header names THAT agent,
 * send. The window then goes back to the agent that was open before.
 * Waiting is parallel and off-screen: the replies are read from the app's chat files on disk
 * (lib/store, the same source as `log`), so the bots answer side by side and nothing is clicked.
 */
import { Cdp } from "../lib/cdp";
import type { CommandMeta } from "../lib/command-types";
import { activeAgentExpr, agentsExpr, draftExpr, rosterStateExpr, sendExpr } from "../lib/dom";
import { busyExpr } from "../lib/reply";
import { entryLine, loadChats, type Chat } from "../lib/store";
import { withWindowLock } from "../lib/lock";
import { run as openRun } from "./open";

export const meta: CommandMeta = {
  name: "broadcast",
  help: "broadcast <text...> --all | --agents \"A,B\" [--skip \"C\"] [--no-wait] [--timeout S] [--dry]   one message to many agents",
  treeLines: [
    "broadcast <text...> --all                 every agent in the sidebar",
    "broadcast <text...> --agents \"A,B\"        named agents (exact name or a prefix that names one agent)",
    "  [--skip \"Grok Bot,C\"]  [--dry] plan only  [--no-wait] send and return",
    "  [--timeout S] default 180: replies are collected in parallel from the chat files on disk",
    "  exit 0 all sent (and all replied) · 1 a send failed · 2 some agent did not reply in time",
  ],
};

const VALUED = new Set(["--agents", "--skip", "--timeout"]);
const list = (v?: string) => (v ?? "").split(",").map(s => s.trim()).filter(Boolean);

interface Row { name?: unknown }
interface RosterState { id: string; name: string; state: string; preview: string }
interface Sent { name: string; at: number; ok: boolean; why?: string; confirmed?: boolean }

/** names from a comma list → roster names; a part that names 0 or 2+ agents is an error */
export function resolveTargets(roster: string[], wanted: string[]): { names: string[]; errors: string[] } {
  const names: string[] = [], errors: string[] = [];
  for (const w of wanted) {
    const lw = w.toLowerCase();
    const exact = roster.filter(n => n.toLowerCase() === lw);
    const hit = exact.length ? exact : roster.filter(n => n.toLowerCase().startsWith(lw));
    if (hit.length === 1) { if (!names.includes(hit[0])) names.push(hit[0]); }
    else errors.push(hit.length ? `"${w}" names ${hit.length} agents: ${hit.join(", ")}` : `no agent "${w}"`);
  }
  return { names, errors };
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

export async function run(log: (s: string) => void, args: string[]): Promise<void | number> {
  const rest = args.slice(1);
  const opt = (k: string) => { const i = rest.indexOf(k); return i >= 0 ? rest[i + 1] : undefined; };
  const text = rest.filter((a, i) => !a.startsWith("--") && !VALUED.has(rest[i - 1] ?? "")).join(" ").trim();
  const all = rest.includes("--all"), dry = rest.includes("--dry"), wait = !rest.includes("--no-wait");
  const timeoutS = Number(opt("--timeout") ?? 180);
  const idleS = 60; // how long to wait for a busy agent to finish its turn before sending
  if (!text) throw new Error('usage: maw grokbot broadcast <text...> --all | --agents "A,B"');
  if (!all && !opt("--agents")) throw new Error("say who: --all, or --agents \"A,B\" (a broadcast never picks agents by itself)");
  if (!Number.isFinite(timeoutS) || timeoutS <= 0) throw new Error("--timeout needs a positive number of seconds");

  const cdp = await Cdp.connect();
  let roster: string[], before: string | null;
  try {
    const rows = await cdp.ev<unknown>(agentsExpr);
    if (!Array.isArray(rows)) throw new Error("unexpected agents payload");
    roster = rows.filter((r): r is Row => typeof r === "object" && r !== null && typeof r.name === "string").map(r => String(r.name));
    before = await cdp.ev<string | null>(activeAgentExpr);
  } finally {
    cdp.close();
  }

  const picked = all ? { names: [...roster], errors: [] as string[] } : resolveTargets(roster, list(opt("--agents")));
  const skip = resolveTargets(roster, list(opt("--skip")));
  const targets = picked.names.filter(n => !skip.names.includes(n));
  for (const e of [...picked.errors, ...skip.errors]) log(`! ${e}`);
  if (picked.errors.length || skip.errors.length) return 1;
  if (!targets.length) throw new Error("no agents left to send to");

  log(`broadcast to ${targets.length}: ${targets.join(", ")}`);
  log(`message: ${text.length > 100 ? text.slice(0, 100) + "…" : text}`);
  if (dry) { log("dry run: nothing sent"); return; }

  const sent: Sent[] = [];
  await withWindowLock(`broadcast to ${targets.length}`, async () => {
  for (const name of targets) {
    try {
      await openRun(() => {}, ["open", name]);
      const c = await Cdp.connect();
      try {
        const now = await c.ev<string | null>(activeAgentExpr);
        // a prefix row can open a longer name ("Grok Bot" vs "Grok Bot Oracle"): send only to the exact agent
        if (now !== name) { sent.push({ name, at: 0, ok: false, why: `window shows "${now ?? "?"}"` }); continue; }
        // never type over someone's draft (or an earlier message that did not go out)
        const draft = await c.ev<string | null>(draftExpr);
        if (draft) { sent.push({ name, at: 0, ok: false, why: `composer already holds a draft: "${draft.slice(0, 40)}"` }); continue; }
        // a bot in the middle of a turn turns Send into Stop: wait until it is idle (2026-12-02: a message sent into a
        // busy turn stayed a draft and went out minutes later, on top of the next one)
        const idleBy = Date.now() + idleS * 1000;
        while (await c.ev<boolean>(busyExpr) && Date.now() < idleBy) await sleep(1000);
        if (await c.ev<boolean>(busyExpr)) { sent.push({ name, at: 0, ok: false, why: `still busy after ${idleS}s — not sent` }); continue; }
        const at = Date.now();
        const res = await c.ev<{ sent?: unknown; reason?: unknown } | null>(sendExpr(text));
        await sleep(600);
        const left = await c.ev<string | null>(draftExpr);
        if (res?.sent === true && !left) sent.push({ name, at, ok: true });
        else sent.push({ name, at, ok: false, why: res?.sent === true ? "text stayed in the composer (left as draft)" : String(res?.reason ?? "send call returned nothing") });
      } finally {
        c.close();
      }
    } catch (e) {
      sent.push({ name, at: 0, ok: false, why: e instanceof Error ? e.message : String(e) });
    }
    const s = sent[sent.length - 1];
    log(`${s.ok ? "✓ sent" : "✗ not sent"}  ${name}${s.why ? ` — ${s.why}` : ""}`);
  }
  if (before && before !== targets[targets.length - 1]) {
    try { await openRun(() => {}, ["open", before]); } catch { log(`! could not switch back to ${before}`); }
  }
  });

  // a send call can report success and still lose the message (2026-12-02: two drivers at once):
  // confirm each one from the chat files, where it must appear as your line after the send time
  const head = text.slice(0, 40);
  const seenBy = (chats: Chat[], s: Sent) => chats.find(x => x.inRoster && x.name === s.name)?.entries
    .map(entryLine).some(l => l && l.who === "you" && l.ms >= s.at - 2000 && l.text.startsWith(head));
  for (let i = 0; i < 10 && sent.some(s => s.ok && !s.confirmed); i++) {
    await sleep(1500);
    let chats: Chat[] = [];
    try { chats = loadChats(); } catch { continue; }
    for (const s of sent) if (s.ok && !s.confirmed && seenBy(chats, s)) s.confirmed = true;
  }
  for (const s of sent.filter(x => x.ok && !x.confirmed)) {
    s.ok = false;
    s.why = "send reported ok but the message is not in its chat (lost?) — check: maw grokbot log --grep";
    log(`✗ not confirmed  ${s.name} — ${s.why}`);
  }

  const failed = sent.filter(s => !s.ok).length;
  if (!wait) return failed ? 1 : undefined;

  // collect replies in parallel from the sidebar: every row shows its agent's state ("Working") and newest
  // message, for agents that are not open too (the chat files on disk only update for the open chat).
  // A reply = the row is no longer Working and its newest message is not ours and not a draft.
  const waiting = new Map(sent.filter(s => s.ok).map(s => [s.name, s]));
  const t0 = Date.now();
  const deadline = t0 + timeoutS * 1000;
  let announced = 0;
  while (waiting.size && Date.now() < deadline) {
    await sleep(2000);
    let rows: RosterState[] = [];
    try {
      const c = await Cdp.connect();
      try { rows = (await c.ev<RosterState[]>(rosterStateExpr)) ?? []; } finally { c.close(); }
    } catch { continue; }
    for (const [name, s] of waiting) {
      const r = rows.find(x => x.name === name);
      if (!r || /working/i.test(r.state) || r.preview.startsWith("Draft:") || r.preview.startsWith(text.slice(0, 30))) continue;
      waiting.delete(name);
      log(`\nreply ✓ ~${Math.round((Date.now() - s.at) / 1000)}s  ${name}`);
      log(`  ${r.preview.slice(0, 300)}${r.preview.length > 300 ? "…" : ""}`);
    }
    const mark = Math.floor((Date.now() - t0) / 30_000);
    if (waiting.size && mark > announced) { announced = mark; console.error(`waiting ${mark * 30}s… ${waiting.size} left: ${[...waiting.keys()].join(", ")}`); }
  }
  if (sent.some(s => s.ok)) log(`\nfull replies: maw grokbot open "<name>" then maw grokbot log "<name>" --limit 3`);
  for (const name of waiting.keys()) log(`\nno reply in ${timeoutS}s  ${name}   (later: maw grokbot log "${name}" --limit 3)`);
  return failed ? 1 : waiting.size ? 2 : undefined;
}
