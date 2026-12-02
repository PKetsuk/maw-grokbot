/**
 * Direct read of the Grok Bot app's local chat cache — no CDP, no window, app may be closed.
 *
 * Mapped 2026-12-02 (Grok Bot 1.3/1.4, macOS): the app keeps one JSON file per conversation in
 *   <data>/sand-client-persistence/<base32(key)>.blob
 * key = sand.client.slice.account.<account>.transcript.replicas.<agent uuid>
 *       sand.client.slice.account.<account>.roster.last-roster   (names, the agent's path on its VM)
 * A replica is the app's copy; the agent's own store lives on its VM (roster path …/agents/<id>/store.db).
 *
 * Data dir: GROKBOT_DATA, else ~/Library/Application Support/Grok Bot (macOS) / ~/.config/Grok Bot (Linux).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export function dataDir(platform: NodeJS.Platform = process.platform): string {
  if (process.env.GROKBOT_DATA) return process.env.GROKBOT_DATA;
  return platform === "darwin"
    ? join(homedir(), "Library", "Application Support", "Grok Bot")
    : join(homedir(), ".config", "Grok Bot");
}

/** "<base32>.blob" → the slice key, or undefined when the name is not base32 */
export function decodeKey(file: string): string | undefined {
  if (!file.endsWith(".blob")) return undefined;
  const s = file.slice(0, -5).toUpperCase();
  const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0, val = 0;
  const out: number[] = [];
  for (const ch of s) {
    const i = A.indexOf(ch);
    if (i < 0) return undefined;
    val = (val << 5) | i;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((val >> bits) & 0xff);
    }
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(out));
  } catch {
    return undefined;
  }
}

export interface Entry {
  kind: string;
  id?: string;
  seq?: number | string;
  timestampMs?: number | string;
  role?: string;
  content?: unknown;
  message?: Record<string, unknown>;
  event?: unknown;
  file_name?: unknown;
  [k: string]: unknown;
}

export interface Chat {
  id: string;
  name: string;          // roster name; removed agents: "<last name> (removed)" or "(removed <id8>)"
  inRoster: boolean;
  entries: Entry[];
  lastMs: number;
  bytes: number;
  vmPath?: string;       // the agent's own store on its VM (from the roster)
}

export interface Line { ms: number; who: "you" | "bot" | "event" | "file" | "call"; text: string }

const str = (v: unknown) => (typeof v === "string" ? v : "");

/** One printable line per entry; undefined for entries with nothing to show. Never prints secret requests. */
export function entryLine(e: Entry): Line | undefined {
  const ms = Number(e.timestampMs ?? 0) || 0;
  if (e.kind === "message") {
    const text = str(e.content).trim();
    return text ? { ms, who: e.role === "user" ? "you" : "bot", text } : undefined;
  }
  if (e.kind === "send-message" && e.message) {
    const m = e.message;
    if (m.secretRequest !== undefined) return { ms, who: "bot", text: "[secret request]" };
    const text = str(m.content).trim();
    if (text) return { ms, who: "bot", text };
    if (m.file_name !== undefined) return { ms, who: "bot", text: `[file ${str(m.file_name)}]` };
    if (m.widget !== undefined) return { ms, who: "bot", text: "[widget]" };
    if (m.ask !== undefined) return { ms, who: "bot", text: "[question card]" };
    return undefined;
  }
  if (e.kind === "user-attachment") return { ms, who: "file", text: `[attachment ${str(e.file_name)}]` };
  if (e.kind === "voice-call") return { ms, who: "call", text: "[voice call]" };
  if (e.kind === "event") return { ms, who: "event", text: String(e.event ?? "").slice(0, 160) };
  return undefined;
}

interface RosterRow { id?: unknown; name?: unknown; path?: unknown }

export function loadChats(dir = dataDir()): Chat[] {
  const p = join(dir, "sand-client-persistence");
  let files: string[];
  try {
    files = readdirSync(p);
  } catch {
    throw new Error(`no Grok Bot data at ${p} — set GROKBOT_DATA to the app's data folder`);
  }
  const keys = new Map<string, string>();
  for (const f of files) {
    const k = decodeKey(f);
    if (k) keys.set(k, join(p, f));
  }
  const roster = new Map<string, { name: string; path?: string }>();
  for (const [k, f] of keys) {
    if (!k.endsWith(".roster.last-roster")) continue;
    try {
      const rows = (JSON.parse(readFileSync(f, "utf8"))?.value?.rows ?? []) as RosterRow[];
      for (const r of rows) {
        if (typeof r.id === "string" && typeof r.name === "string") {
          roster.set(r.id, { name: r.name, path: typeof r.path === "string" ? r.path : undefined });
        }
      }
    } catch { /* a half-written roster: names fall back to ids */ }
  }
  const chats: Chat[] = [];
  for (const [k, f] of keys) {
    const at = k.indexOf(".transcript.replicas.");
    if (at < 0) continue;
    const id = k.slice(at + ".transcript.replicas.".length);
    let entries: Entry[] = [];
    try {
      const v = JSON.parse(readFileSync(f, "utf8"))?.value?.entries;
      if (Array.isArray(v)) entries = v.filter((e): e is Entry => typeof e === "object" && e !== null && typeof e.kind === "string");
    } catch { continue; }
    entries.sort((a, b) => Number(a.seq ?? 0) - Number(b.seq ?? 0));
    const r = roster.get(id);
    chats.push({
      id,
      name: r?.name ?? removedName(id, entries),
      inRoster: !!r,
      entries,
      lastMs: entries.reduce((m, e) => Math.max(m, Number(e.timestampMs ?? 0) || 0), 0),
      bytes: statSync(f).size,
      vmPath: r?.path,
    });
  }
  return chats.sort((a, b) => b.lastMs - a.lastMs);
}

/** The agent's newest name from its own `name-changed` events (how a removed agent keeps its name). */
export function lastName(entries: Entry[]): string | undefined {
  let name: string | undefined;
  for (const e of entries) {
    if (e.kind !== "event") continue;
    let ev: unknown = e.event;
    if (typeof ev === "string") {
      const raw: string = ev;
      try { ev = JSON.parse(raw); } catch {
        const m = /['"]type['"]:\s*['"]name-changed['"].*['"]to['"]:\s*['"]([^'"]+)['"]/.exec(raw);
        if (m) name = m[1];
        continue;
      }
    }
    if (ev && typeof ev === "object" && (ev as { type?: unknown }).type === "name-changed") {
      const to = (ev as { to?: unknown }).to;
      if (typeof to === "string" && to.trim()) name = to.trim();
    }
  }
  return name;
}

/**
 * A name for a conversation whose agent left the roster, best evidence first:
 *   the agent's own name-changed event                    → "Tradbot (removed)"
 *   the first lines: template setup "Hi <Name>. Please…", a briefing "You are <Name> —",
 *   the bot's "I'm <Name>" / "ผม <Name> เอง"            → "Thor? (removed)"   (? = read from text, a guess)
 *   nothing                                               → "(removed <id8>)"
 */
export function removedName(id: string, entries: Entry[]): string {
  const sure = lastName(entries);
  if (sure) return `${sure} (removed)`;
  const guess = guessName(entries);
  return guess ? `${guess}? (removed)` : `(removed ${id.slice(0, 8)})`;
}

const NAME = "([A-Z][\\w'.-]*(?: [A-Z][\\w'.-]*){0,3})";
const GUESS: RegExp[] = [
  new RegExp(`^Hi ${NAME}\\. Please`),
  new RegExp(`^You are ${NAME} [—-]`),
  new RegExp(`\\bI'm ${NAME}(?:\\b| [—-])`),
  /ผม ([A-Za-z][\w'.-]*(?: [A-Z][\w'.-]*){0,3}) เอง/,
];

export function guessName(entries: Entry[]): string | undefined {
  const lines = entries.slice(0, 6).map(entryLine).filter((l): l is Line => !!l && (l.who === "you" || l.who === "bot"));
  for (const re of GUESS) {
    for (const l of lines) {
      const m = re.exec(l.text);
      if (m && m[1].length <= 30 && !/^(Nat|Grok|Claude|Codex)$/.test(m[1])) return m[1];
    }
  }
  return undefined;
}

/**
 * Every conversation a ref names: an id or an id prefix of 8+ characters; else every exact name
 * (case-insensitive; a removed agent also by its old name); else every name prefix.
 * More than one = the caller must ask for an id — two agents can share a name.
 */
export function findChats(chats: Chat[], ref: string): Chat[] {
  const r = ref.trim().toLowerCase();
  if (!r) return [];
  const byId = chats.filter(c => c.id === ref || (ref.length >= 8 && c.id.startsWith(ref)));
  if (byId.length) return byId;
  const base = (c: Chat) => c.name.toLowerCase().replace(/\?? \(removed\)$/, "");
  const exact = chats.filter(c => c.name.toLowerCase() === r || base(c) === r);
  if (exact.length) return exact;
  return chats.filter(c => c.name.toLowerCase().startsWith(r));
}

/** the one conversation a ref names, or undefined when none or several match */
export function pickChat(chats: Chat[], ref: string): Chat | undefined {
  const m = findChats(chats, ref);
  return m.length === 1 ? m[0] : undefined;
}

export function stamp(ms: number): string {
  if (!ms) return "--";
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * Estimated tokens of a text. The app stores no per-message token counts (checked 2026-12-02), so this is
 * an estimate: ASCII chars / 4 + other chars (Thai, emoji) / 1.6. Against o200k on 722 real entries:
 * total +5%, per conversation -16% … +26%. Always shown with "~".
 */
export function estTokens(text: string): number {
  let a = 0, o = 0;
  for (const ch of text) (ch.charCodeAt(0) < 128 ? a++ : o++);
  return a / 4 + o / 1.6;
}

/** messages (you + bot lines) and estimated tokens of one conversation */
export function chatStats(c: Chat): { msgs: number; tokens: number } {
  let msgs = 0, tokens = 0;
  for (const e of c.entries) {
    const l = entryLine(e);
    if (!l || (l.who !== "you" && l.who !== "bot")) continue;
    msgs++;
    tokens += estTokens(l.text);
  }
  return { msgs, tokens: Math.round(tokens) };
}

/** the app's own weekly usage reading (the only real usage number on disk), or undefined */
export function weeklyUsage(dir = dataDir()): { percent: number; plan: string; resetMs: number; readMs: number } | undefined {
  const p = join(dir, "sand-client-persistence");
  try {
    for (const f of readdirSync(p)) {
      const k = decodeKey(f);
      if (!k?.endsWith(".weekly-usage.cache")) continue;
      const v = JSON.parse(readFileSync(join(p, f), "utf8"))?.value;
      const u = v?.reading?.usage;
      if (typeof u?.percentUsed !== "number") return undefined;
      return { percent: u.percentUsed, plan: String(u.unifiedPlanName ?? u.grokPlanLabel ?? "?"), resetMs: Number(u.nextResetMs ?? 0), readMs: Number(v.reading.readAtMs ?? 0) };
    }
  } catch { /* no data */ }
  return undefined;
}

export function kfmt(n: number): string {
  return n >= 10_000 ? `${(n / 1000).toFixed(0)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
}
