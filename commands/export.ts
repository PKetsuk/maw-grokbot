/**
 * maw grokbot export — write every Grok Bot conversation as a jsonl transcript relic5 can index.
 *
 * Out: ~/.grokbot/sessions/<agent-slug>/<conversation uuid>.jsonl (relic-scan treats ~/.grokbot* as the "grokbot"
 * engine since relic4-scan feat/grokbot-engine). Shape = the thclaws header + plain user/assistant lines:
 *   {"type":"header","id":"grokbot-<uuid>","cwd":"grokbot://<agent>","app":"grokbot"}
 *   {"type":"custom-title","customTitle":"Grok Bot · <agent>"}
 *   {"type":"user"|"assistant","content":"…","timestamp":<ms>,"uuid":"<entry id>"}
 * Lines are in seq order, so a later export only appends: relic-scan reads a grown file from where it stopped.
 * A file is rewritten only when its bytes changed. Secret requests are never written.
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { CommandMeta } from "../lib/command-types";
import { entryLine, loadChats, type Chat } from "../lib/store";

export const meta: CommandMeta = {
  name: "export",
  help: "export [--out DIR] [--dry]     every conversation as jsonl for relic5 (default ~/.grokbot/sessions)",
};

export function slug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "agent";
}

/** the jsonl text of one conversation (ends with a newline) */
export function transcript(c: Chat): string {
  const out: string[] = [
    JSON.stringify({ type: "header", id: `grokbot-${c.id}`, cwd: `grokbot://${c.name}`, app: "grokbot" }),
    JSON.stringify({ type: "custom-title", customTitle: `Grok Bot · ${c.name}` }),
  ];
  for (const e of c.entries) {
    const l = entryLine(e);
    if (!l || l.text === "[secret request]") continue;
    const type = l.who === "you" ? "user" : l.who === "bot" ? "assistant" : null;
    // attachments / calls / events become short assistant-side notes so the timeline stays whole
    const content = type ? l.text : `(${l.who}) ${l.text}`;
    out.push(JSON.stringify({ type: type ?? "assistant", content, timestamp: l.ms || undefined, uuid: e.id }));
  }
  return out.join("\n") + "\n";
}

export async function run(log: (s: string) => void, args: string[]): Promise<void | number> {
  const oi = args.indexOf("--out");
  const out = oi >= 0 && args[oi + 1] ? args[oi + 1] : join(homedir(), ".grokbot", "sessions");
  const dry = args.includes("--dry");
  let wrote = 0, same = 0, lines = 0;
  for (const c of loadChats()) {
    const dir = join(out, c.inRoster ? slug(c.name) : "removed");
    const file = join(dir, `${c.id}.jsonl`);
    const text = transcript(c);
    lines += text.split("\n").length - 1;
    if (existsSync(file) && readFileSync(file, "utf8") === text) { same++; continue; }
    wrote++;
    if (dry) { log(`would write ${file}`); continue; }
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, text, { mode: 0o600 });
  }
  log(`${dry ? "dry: " : ""}${wrote} written · ${same} unchanged · ${lines} lines → ${out}`);
  if (!dry && wrote) log("index it: relic5 import   (relic-scan sees ~/.grokbot as the grokbot engine)");
}
