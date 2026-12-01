/**
 * maw grokbot rename <old> <new> [--oracle] — rename a Grok Bot agent.
 *
 * The roster menu has "Rename Bot" only for some bots, so this uses the conversation details
 * panel, which every bot has: open the bot → "View conversation details" → "Bot name" field →
 * click, Cmd+A, insertText, Enter → wait until the same data-agent-id row shows the new name.
 * --oracle applies the fleet rule: the new name ends with " Oracle".
 */
import { Cdp } from "../lib/cdp";
import { rowCenterExpr } from "../lib/dom";
import { oracleName, positionals } from "../lib/names";
import type { CommandMeta } from "../lib/command-types";

export const meta: CommandMeta = {
  name: "rename",
  help: "rename <old> <new> [--oracle]   rename a bot (--oracle: name ends with \" Oracle\")",
};

interface Pt { x: number; y: number }
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
async function waitFor<T>(f: () => Promise<T | null>, ms: number): Promise<T | null> {
  for (let t = 0; t < ms; t += 200) { const v = await f(); if (v) return v; await sleep(200); }
  return null;
}
const ROW = ".sand-agents-list__list [data-agent-id]";
const nameOfId = (id: string) => `(() => { const b = document.querySelector(${JSON.stringify(ROW)} + '[data-agent-id=${JSON.stringify(id)}]'); return b ? (b.getAttribute("aria-label") || "").split(",")[0].trim() : null; })()`;
const idOfName = (name: string) => `(() => { const b = [...document.querySelectorAll(${JSON.stringify(ROW)})].find(b => (b.getAttribute("aria-label") || "").split(",")[0].trim().toLowerCase() === ${JSON.stringify(name.toLowerCase())}); return b ? b.getAttribute("data-agent-id") : null; })()`;
const btnCenter = (label: string) => `(() => { const b = [...document.querySelectorAll("button")].find(b => b.offsetParent && b.getAttribute("aria-label") === ${JSON.stringify(label)}); if (!b) return null; const r = b.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`;
const NAME_FIELD = `(() => { const e = [...document.querySelectorAll('input[aria-label="Bot name"]')].find(e => e.offsetParent && !e.closest("[role=dialog],[aria-modal=true]")); if (!e) return null; const r = e.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), value: e.value }; })()`;

export async function run(log: (s: string) => void, args: string[]) {
  const [oldName, rawNew] = positionals(args, []);
  if (!oldName || !rawNew) throw new Error("usage: maw grokbot rename <old> <new> [--oracle]");
  const newName = args.includes("--oracle") ? oracleName(rawNew) : rawNew.trim();
  const cdp = await Cdp.connect();
  try {
    const id = await cdp.ev<string | null>(idOfName(oldName));
    if (!id) throw new Error(`no bot named "${oldName}"`);
    if (oldName === newName) { log(`already named ${newName}`); return 0; }
    // open the bot (trusted click; the roster reorders, so re-derive each try)
    const row = await cdp.ev<{ found?: boolean; x?: number; y?: number }>(rowCenterExpr(oldName));
    if (!row?.found || typeof row.x !== "number" || typeof row.y !== "number") throw new Error(`row for "${oldName}" not visible`);
    await cdp.clickAt(row.x, row.y);
    await sleep(1000);
    let field = await cdp.ev<(Pt & { value: string }) | null>(NAME_FIELD);
    if (!field) {
      const det = await waitFor(() => cdp.ev<Pt | null>(btnCenter("View conversation details")), 3000);
      if (!det) throw new Error('no "View conversation details" button');
      await cdp.clickAt(det.x, det.y);
      field = await waitFor(() => cdp.ev<(Pt & { value: string }) | null>(NAME_FIELD), 3000);
    }
    if (!field) throw new Error("details panel has no Bot name field");
    if (field.value !== oldName) throw new Error(`details panel shows "${field.value}", not "${oldName}" — refusing to rename the wrong bot`);
    await cdp.clickAt(field.x, field.y);
    await cdp.selectAll();
    await cdp.insertText(newName);
    await cdp.press("Enter");
    const ok = await waitFor(async () => ((await cdp.ev<string | null>(nameOfId(id))) === newName ? true : null), 6000);
    if (!ok) throw new Error(`roster still shows "${await cdp.ev<string | null>(nameOfId(id))}" for ${id.slice(0, 8)}`);
    log(`renamed: ${oldName} → ${newName}`);
    const det = await cdp.ev<Pt | null>(btnCenter("View conversation details"));
    if (det) await cdp.clickAt(det.x, det.y); // close the panel again
  } finally {
    cdp.close();
  }
}
