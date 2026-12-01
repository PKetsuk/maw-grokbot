/**
 * maw grokbot new <name> [--soul "<text>" | --soul-file <path>] — create a Grok Bot agent.
 *
 * Grok Bot 1.3.0's create dialog has only a name (and avatar); there is no instructions
 * field anywhere in the app (docs on branch wip/grokbot-new). So --soul is sent as the
 * bot's FIRST message, which is how a person would brief it.
 * Route, trusted input only (synthetic clicks/keys are ignored app-wide):
 *   header "New Bot" → click "Bot name" → Cmd+A → insertText → Create → wait for the bot
 *   to be the active conversation → (optional) send the soul.
 */
import { Cdp } from "../lib/cdp";
import { sendExpr } from "../lib/dom";
import type { CommandMeta } from "../lib/command-types";

export const meta: CommandMeta = {
  name: "new",
  help: "new <name> [--soul <text> | --soul-file <path>]   create a bot, brief it with a first message",
};

interface Pt { x: number; y: number }
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
async function waitFor<T>(f: () => Promise<T | null>, ms: number): Promise<T | null> {
  for (let t = 0; t < ms; t += 200) { const v = await f(); if (v) return v; await sleep(200); }
  return null;
}
const center = (sel: string, filter = "true") => `(() => {
  const e = [...document.querySelectorAll(${JSON.stringify(sel)})].find(e => e.offsetParent && (${filter}));
  if (!e) return null; const r = e.getBoundingClientRect();
  return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
})()`;
const NEW_BTN = center('button[aria-label="New Bot"]', '!e.closest("[data-agent-id]")');
const NAME_IN = center('[role=dialog] input[aria-label="Bot name"], input[aria-label="Bot name"]');
const CREATE = center("[role=dialog] button, button", '/^create$/i.test(e.innerText.trim()) && !e.disabled');
const ROW_NAMES = `[...document.querySelectorAll(".sand-agents-list__list [data-agent-id]")].map(b => (b.getAttribute("aria-label") || "").split(",")[0].trim())`;
const headerHas = (name: string) => `[...document.querySelectorAll("*")].some(e => e.offsetParent && e.children.length === 0 && (e.textContent || "").trim() === ${JSON.stringify(name)} && e.getBoundingClientRect().top < 90)`;

function argValue(args: string[], flag: string): string | undefined {
  const i = args.indexOf(flag); return i > 0 ? args[i + 1] : undefined;
}

export async function run(log: (s: string) => void, args: string[]) {
  const flags = new Set(["--soul", "--soul-file"]);
  const name = args.slice(1).find((a, i, all) => !a.startsWith("--") && !flags.has(all[i - 1] ?? ""));
  if (!name) throw new Error('usage: maw grokbot new <name> [--soul "<text>" | --soul-file <path>]');
  const soulFile = argValue(args, "--soul-file");
  const soul = soulFile ? (await Bun.file(soulFile).text()).trim() : argValue(args, "--soul");
  const cdp = await Cdp.connect();
  try {
    const before: string[] = await cdp.ev<string[]>(ROW_NAMES);
    if (before.includes(name)) { log(`exists already: ${name} (not creating a second one)`); return 1; }
    const btn = await cdp.ev<Pt | null>(NEW_BTN);
    if (!btn) throw new Error('no "New Bot" button visible');
    await cdp.clickAt(btn.x, btn.y);
    const input = await waitFor(() => cdp.ev<Pt | null>(NAME_IN), 4000);
    if (!input) throw new Error("create dialog did not open (no Bot name field)");
    await cdp.clickAt(input.x, input.y);
    await cdp.call("Input.dispatchKeyEvent", { type: "keyDown", key: "a", code: "KeyA", modifiers: 4, windowsVirtualKeyCode: 65, commands: ["selectAll"] });
    await cdp.call("Input.dispatchKeyEvent", { type: "keyUp", key: "a", code: "KeyA", modifiers: 4, windowsVirtualKeyCode: 65 });
    await cdp.call("Input.insertText", { text: name });
    const create = await waitFor(() => cdp.ev<Pt | null>(CREATE), 3000);
    if (!create) throw new Error("Create stayed disabled after typing the name");
    await cdp.clickAt(create.x, create.y);
    const made = await waitFor(async () => {
      const rows: string[] = await cdp.ev<string[]>(ROW_NAMES);
      return rows.includes(name) || (await cdp.ev<boolean>(headerHas(name))) ? true : null;
    }, 10000);
    if (!made) throw new Error(`"${name}" did not appear after Create`);
    log(`created: ${name}`);
    if (soul) {
      // a brand-new chat mounts its composer late: typing too early is lost (seen 2026-12-01).
      // Wait, then retry while the draft is still empty.
      let res: { sent?: unknown; reason?: unknown } | null = null;
      for (let i = 0; i < 3 && res?.sent !== true; i++) {
        await sleep(1500);
        res = await cdp.ev<{ sent?: unknown; reason?: unknown }>(sendExpr(soul));
      }
      if (res?.sent !== true) throw new Error(`created, but the first message failed: ${String(res?.reason ?? "?")}`);
      log(`briefed ${name}: ${soul.slice(0, 100)}${soul.length > 100 ? "…" : ""}`);
    }
  } finally {
    cdp.close();
  }
}
