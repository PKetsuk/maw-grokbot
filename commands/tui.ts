/**
 * maw grokbot tui — read and write Grok Bot conversations in the terminal:
 * agent list on the left, transcript on the right, a one-line composer below.
 * Polls the app over CDP (lib/dom.ts expressions only), sends through the
 * same composer + send button as the other commands and opens conversations
 * with a trusted click like `open` (in-page synthetic clicks are ignored).
 *
 *   tab        agents ↔ composer (esc: back to agents)
 *   ↑/↓ ↵      move / open a conversation        q  quit (agents pane)
 *   ↵          send the composer                 ctrl+c  quit
 *   pgup/pgdn  scroll the transcript; reaching the bottom follows again
 *   ctrl+u     clear the composer                ctrl+l  repaint
 */
import type { CommandMeta, Log } from "../lib/command-types";
import { Cdp } from "../lib/cdp";
import { activeAgentExpr, agentsExpr, draftExpr, readExpr, rowCenterExpr, sendExpr } from "../lib/dom";
import { type Key, type RawScreen, cellWidth, clusters, openScreen, pad, stringWidth, truncate, wrap } from "../lib/tui";
import { DEFAULT_TIMEOUT_S, ReplyWatch, busyExpr, stageLine } from "../lib/reply";

export const meta: CommandMeta = {
  name: "tui",
  help: "tui                          interactive chat: agents · transcript · composer",
  treeLines: [
    "tui                          interactive chat: agents · transcript · composer",
    "                              tab switch pane · ↵ send/open · ↑↓ pgup/pgdn move/scroll",
    "                              ctrl+c quit (polls the app every 1.5s)",
  ],
};

const POLL_MS = 1500;
const MIN_COLS = 40;
const MIN_ROWS = 8;
const BOLD = "\x1b[1m";
const DIM = "\x1b[2m";
const RESET = "\x1b[0m";

interface Agent { name: string; active: boolean }
interface Msg { you: boolean; text: string }
interface SendResult { sent?: unknown; reason?: unknown }
interface RowCenter { found?: unknown; x?: unknown; y?: unknown }

export interface State {
  agents: Agent[];
  cursor: number; // index into agents
  focus: "agents" | "input";
  active: string | null; // conversation the app shows
  msgs: Msg[];
  follow: boolean; // transcript pinned to the newest line
  anchor: number; // not following: messages [0, anchor) sit above the bottom edge
  page: number; // transcript rows a pgup/pgdn moves
  input: string;
  pos: number; // composer cursor, as a grapheme index into input
  busy: boolean; // a send or open is in flight
  notice: string | null;
  noticeUntil: number;
  problem: string | null;
  problemUntil: number;
  error: string | null; // CDP unreachable; cleared by the next good poll
  refreshedAt: number | null;
  stage: string | null; // send progress on the status line: sent ✓ … · waiting Ns… · reply ✓ / STALLED
  stageUntil: number;
}

export type Effect = { kind: "send"; text: string } | { kind: "open"; name: string } | { kind: "quit" };

const QUIT: Effect = { kind: "quit" };
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function newState(): State {
  return {
    agents: [], cursor: 0, focus: "agents", active: null, msgs: [], follow: true, anchor: 0, page: 10,
    input: "", pos: 0, busy: false, notice: null, noticeUntil: 0, problem: null, problemUntil: 0,
    error: null, refreshedAt: null, stage: null, stageUntil: 0,
  };
}

function toAgents(v: unknown, active: string | null): Agent[] {
  const rows = Array.isArray(v) ? v : [];
  const seen = new Set<string>();
  const out: Agent[] = [];
  // the open conversation leads the list even when the sidebar rows do not name it
  if (active !== null) {
    seen.add(active);
    out.push({ name: active, active: true });
  }
  for (const r of rows) {
    if (typeof r !== "object" || r === null) continue;
    const { name, active: flagged } = r as { name?: unknown; active?: unknown };
    if (typeof name !== "string" || seen.has(name)) continue;
    seen.add(name);
    out.push({ name, active: active === null && flagged === true });
  }
  return out;
}

function toMsgs(v: unknown): Msg[] {
  if (!Array.isArray(v)) return [];
  const out: Msg[] = [];
  for (const r of v) {
    if (typeof r !== "object" || r === null) continue;
    const { you, text } = r as { you?: unknown; text?: unknown };
    if (typeof text === "string" && text.length > 0) out.push({ you: you === true, text: text.replace(/\s+\n/gs, "\n") });
  }
  return out;
}

function apply(s: State, agents: Agent[], active: string | null, msgs: Msg[]) {
  if (active !== s.active) {
    s.follow = true;
    const i = agents.findIndex((a) => a.name === active);
    if (i >= 0) s.cursor = i;
  }
  s.agents = agents;
  s.active = active;
  s.msgs = msgs;
  s.cursor = clamp(s.cursor, 0, Math.max(0, agents.length - 1));
}

function insert(s: State, text: string) {
  const cs = clusters(s.input);
  const at = clamp(s.pos, 0, cs.length);
  const tail = clusters(text).length;
  s.input = cs.slice(0, at).join("") + text + cs.slice(at).join("");
  s.pos = at + tail;
}

function deleteWordLeft(s: State) {
  const cs = clusters(s.input);
  let at = clamp(s.pos, 0, cs.length);
  while (at > 0 && cs[at - 1]!.trim() === "") at--;
  while (at > 0 && cs[at - 1]!.trim() !== "") at--;
  s.input = cs.slice(0, at).join("") + cs.slice(s.pos).join("");
  s.pos = at;
}

function scrollBy(s: State, delta: number, heightOf: (i: number) => number) {
  const n = s.msgs.length;
  let end = s.follow ? n : clamp(s.anchor, 0, n);
  let moved = 0;
  if (delta < 0) {
    while (end > 0 && moved < -delta) moved += heightOf(--end);
  } else {
    while (end < n && moved < delta) moved += heightOf(end++);
  }
  s.anchor = end;
  s.follow = end >= n;
}

/** Key reducer; returns the effect the caller must perform (send / open / quit). */
export function handleKey(s: State, k: Key, scroll: (delta: number) => void): Effect | null {
  if (k.kind === "ctrl" && k.ch === "c") return QUIT;
  if (k.kind === "tab" || k.kind === "esc") {
    s.focus = k.kind === "esc" ? "agents" : s.focus === "agents" ? "input" : "agents";
    return null;
  }
  if (s.focus === "agents") {
    if (k.kind === "print") {
      for (const ch of k.text) {
        if (ch === "q") return QUIT;
        if (ch === "j") s.cursor = clamp(s.cursor + 1, 0, s.agents.length - 1);
        if (ch === "k") s.cursor = clamp(s.cursor - 1, 0, s.agents.length - 1);
        if (ch === "l" || ch === "i") s.focus = "input";
      }
      return null;
    }
    if (k.kind === "up" || k.kind === "down") s.cursor = clamp(s.cursor + (k.kind === "up" ? -1 : 1), 0, s.agents.length - 1);
    if (k.kind === "pageUp") scroll(-s.page);
    if (k.kind === "pageDown") scroll(s.page);
    if (k.kind === "end") s.follow = true;
    if (k.kind === "enter") {
      const a = s.agents[s.cursor];
      if (a && !s.busy && a.name !== s.active) return { kind: "open", name: a.name };
    }
    return null;
  }
  switch (k.kind) {
    case "print": insert(s, k.text); return null;
    case "paste": insert(s, k.text.replace(/[\r\n\t]+/g, " ")); return null;
    case "enter": {
      const text = s.input.trim();
      if (!text || s.busy) return null;
      s.input = "";
      s.pos = 0;
      return { kind: "send", text };
    }
    case "backspace":
    case "delete": {
      const cs = clusters(s.input);
      const at = k.kind === "backspace" ? s.pos - 1 : s.pos;
      if (at >= 0 && at < cs.length) {
        s.input = cs.slice(0, at).join("") + cs.slice(at + 1).join("");
        if (k.kind === "backspace") s.pos--;
      }
      return null;
    }
    case "left": s.pos = Math.max(0, s.pos - 1); return null;
    case "right": s.pos = Math.min(clusters(s.input).length, s.pos + 1); return null;
    case "up": scroll(-1); return null;
    case "down": scroll(1); return null;
    case "pageUp": scroll(-s.page); return null;
    case "pageDown": scroll(s.page); return null;
    case "ctrl":
      if (k.ch === "u") { s.input = ""; s.pos = 0; }
      else if (k.ch === "w") deleteWordLeft(s);
      else if (k.ch === "a") s.pos = 0;
      else if (k.ch === "e") s.pos = clusters(s.input).length;
      return null;
    default: return null;
  }
}

/** Agent list / transcript column widths for a terminal `cols` wide. */
export function paneWidths(cols: number): { left: number; right: number } {
  const left = cols < 60 ? Math.floor(cols / 3) : Math.min(30, Math.round(cols * 0.24));
  return { left, right: cols - left - 3 };
}

/** `─title───` filling `width` cells; the focused pane's title is bold. */
function paneTitle(title: string, width: number, focused: boolean): string {
  const t = truncate(title, Math.max(0, width - 2));
  return `─${focused ? `${BOLD}${t}${RESET}` : t}${"─".repeat(Math.max(0, width - 1 - stringWidth(t)))}`;
}

function agentPane(s: State, width: number, height: number): string[] {
  const n = s.agents.length;
  const top = n > height ? clamp(s.cursor - Math.floor(height / 2), 0, n - height) : 0;
  const out: string[] = [];
  for (let i = 0; i < height; i++) {
    const idx = top + i;
    const a = s.agents[idx];
    if (!a) { out.push(" ".repeat(width)); continue; }
    const here = idx === s.cursor && s.focus === "agents";
    const row = pad(truncate(`${here ? "›" : " "}${a.active ? "●" : " "} ${a.name}`, width - 1), width);
    out.push(a.active && row[1] === "●" ? `${row[0]}${BOLD}●${RESET}${row.slice(2)}` : row);
  }
  return out;
}

/** Wrapped transcript, bottom-aligned in `height` rows, one blank row above the border. */
function chatPane(s: State, width: number, height: number): string[] {
  const end = s.follow || s.anchor >= s.msgs.length ? s.msgs.length : s.anchor;
  const lines: string[] = [];
  for (let i = 0; i < end; i++) {
    if (i > 0) lines.push("");
    const m = s.msgs[i]!;
    wrap(m.text, Math.max(1, width - 4)).forEach((line, j) => lines.push(`${j === 0 ? (m.you ? "you " : "bot ") : "    "}${line}`));
  }
  const room = Math.max(1, height - 1);
  const win = lines.length > room ? lines.slice(-room) : lines;
  return [...Array<string>(room - win.length).fill(""), ...(win.length ? win : ["(no messages)"]), ""];
}

function inputRow(s: State, width: number): string {
  if (!s.input && s.focus !== "input") {
    const hint = "› type a message — tab to compose";
    return `${DIM}${hint}${RESET}${" ".repeat(width - stringWidth(hint))}`;
  }
  const room = Math.max(1, width - 4); // "› " + two spare cells
  const cs = clusters(s.input);
  const pos = clamp(s.pos, 0, cs.length);
  let start = pos; // first cluster on screen: the cursor stays inside the window
  let before = 0; // cells of [start, pos)
  while (start > 0 && before + cellWidth(cs[start - 1]!) <= room - 1) before += cellWidth(cs[--start]!);
  let text = "";
  let used = 0; // cells of the shown text
  for (let i = start; i < cs.length; i++) {
    const cw = cellWidth(cs[i]!);
    if (used + cw > room) break;
    text += cs[i]!;
    used += cw;
  }
  if (s.focus !== "input") return `› ${text}${" ".repeat(width - 2 - used)}`;
  const at = clusters(text).slice(0, pos - start).join("").length; // string index of the cursor's cluster
  const cur = text[at] ?? " ";
  return `› ${text.slice(0, at)}\x1b[7m${cur}\x1b[27m${text.slice(at + 1)}${" ".repeat(width - 2 - used - (at >= text.length ? 1 : 0))}`;
}

function statusRow(s: State, width: number): string {
  const now = Date.now();
  const hints = s.focus === "agents"
    ? "↑↓ agent · ↵ open · tab compose · q quit"
    : "↵ send · tab agents · pgup/pgdn scroll · ^u clear · ^c quit";
  const left = s.error ? `⚠ ${s.error}`
    : s.stage && s.stageUntil > now ? s.stage
    : s.problem && s.problemUntil > now ? s.problem
    : s.notice && s.noticeUntil > now ? s.notice
    : hints;
  const right = s.error ? "retrying" : s.refreshedAt === null ? "" : new Date(s.refreshedAt).toLocaleTimeString([], { hour12: false });
  const rightW = Math.min(stringWidth(right), Math.floor(width / 3));
  const l = truncate(left, width - rightW - 2);
  return `${DIM}${l}${" ".repeat(width - rightW - stringWidth(l))}${" ".repeat(rightW - stringWidth(right))}${right}${RESET}`;
}

/** The whole frame: exactly `rows` lines of `cols` cells each. */
export function view(s: State, cols: number, rows: number): string[] {
  if (cols < MIN_COLS || rows < MIN_ROWS) {
    return Array.from({ length: rows }, () => pad(`terminal too small — need ${MIN_COLS}×${MIN_ROWS}`, cols));
  }
  const { left, right } = paneWidths(cols);
  const body = rows - 4;
  const onAgents = s.focus === "agents";
  const title = ` ${s.active ?? "Grok Bot"} `;
  const lines = [
    `┌${paneTitle(" Agents ", left, onAgents)}┬${paneTitle(s.follow ? title : `${title}· scrolled, pgdn for newest `, right, !onAgents)}┐`,
  ];
  const roster = agentPane(s, left, body);
  const chat = chatPane(s, right - 2, body);
  for (let i = 0; i < body; i++) lines.push(`│${roster[i] ?? ""}│${pad(chat[i] ?? "", right)}│`);
  lines.push(`├${"─".repeat(left)}┴${"─".repeat(right)}┤`);
  lines.push(`│${inputRow(s, cols - 2)}│`);
  lines.push(`└${statusRow(s, cols - 2)}┘`);
  return lines;
}

export async function run(_log: Log, _args: string[]): Promise<void> {
  const cdp = await Cdp.connect(); // before the screen is taken over: a closed app is a plain error
  const s = newState();
  let bodyWidth = 20; // transcript wrap width of the last frame
  const heightOf = (i: number) => wrap(s.msgs[i]!.text, bodyWidth).length + 1; // + the blank row between messages
  const quit = Promise.withResolvers<void>();
  let ui: RawScreen;
  let live = true; // false once the terminal is handed back: late async work must not paint

  const draw = () => {
    if (!live) return;
    const { cols, rows } = ui.screen;
    bodyWidth = Math.max(1, paneWidths(cols).right - 6);
    s.page = Math.max(1, rows - 6);
    ui.screen.draw(view(s, cols, rows));
  };

  let watch: ReplyWatch | null = null; // the send whose reply we are waiting for
  let sentLine = "";

  async function refresh() {
    try {
      const [activeRaw, agents, rows] = await Promise.all([
        cdp.ev<unknown>(activeAgentExpr), cdp.ev<unknown>(agentsExpr), cdp.ev<unknown>(readExpr),
      ]);
      const active = typeof activeRaw === "string" ? activeRaw : null;
      const shown = s.active;
      apply(s, toAgents(agents, active), active, toMsgs(rows));
      s.error = null;
      s.refreshedAt = Date.now();
      if (active !== shown) dropStage(); // the reply we were waiting for belongs to another conversation
      else if (watch) await trackReply();
    } catch (e) {
      s.error = e instanceof Error ? e.message : String(e);
    }
  }

  /** Feed the pending send's watcher: its stage is what the status line shows. */
  async function trackReply() {
    if (!watch) return;
    let busy: boolean | null = null;
    try { busy = await cdp.ev<boolean>(busyExpr); } catch { /* unknown: the text alone decides */ }
    const st = watch.tick(Date.now(), { rows: s.msgs, busy });
    if (st.kind === "sent") sentLine = stageLine(st);
    if (st.kind === "waiting") s.stage = sentLine ? `${sentLine} · ${stageLine(st)}` : stageLine(st);
    else if (st.kind === "reply" || st.kind === "stalled") {
      s.stage = stageLine(st);
      s.stageUntil = Date.now() + 30_000; // the outcome stays readable for a while
      watch = null;
    }
  }

  function dropStage() {
    watch = null;
    s.stage = null;
    s.stageUntil = 0;
  }

  async function send(text: string) {
    const baseline = s.msgs;
    try {
      // sendExpr types into the app's composer: never mix our text with a draft typed there
      if (await cdp.ev<string | null>(draftExpr)) throw new Error("Grok Bot's composer holds a draft — send or clear it in the app first");
      const res = await cdp.ev<unknown>(sendExpr(text));
      if (typeof res !== "object" || res === null || (res as SendResult).sent !== true) {
        throw new Error(String((res as SendResult | null)?.reason ?? "send failed"));
      }
    } catch (e) {
      s.input = text; // nothing went out: keep the text
      s.pos = clusters(text).length;
      throw e;
    }
    s.follow = true;
    watch = new ReplyWatch(text, baseline, DEFAULT_TIMEOUT_S * 1000, Date.now());
    sentLine = "";
    s.stage = stageLine({ kind: "sending" });
    s.stageUntil = Number.POSITIVE_INFINITY;
    await refresh();
  }

  async function open(name: string) {
    const want = name.toLowerCase();
    for (let attempt = 0; attempt < 3; attempt++) { // the roster reorders after a switch: re-derive the row each time
      const res = await cdp.ev<unknown>(rowCenterExpr(name));
      if (typeof res !== "object" || res === null) throw new Error(`could not open ${name}`);
      const row = res as RowCenter;
      if (row.found !== true) throw new Error(`no roster agent matches "${name}"`);
      if (typeof row.x !== "number" || typeof row.y !== "number") throw new Error(`could not open ${name}: no row coordinates`);
      await cdp.clickAt(row.x, row.y);
      await Bun.sleep(900); // the app swaps the conversation
      const active = await cdp.ev<string | null>(activeAgentExpr);
      if (active?.toLowerCase().startsWith(want)) {
        await refresh();
        return;
      }
    }
    throw new Error(`click did not switch to ${name}`);
  }

  async function act(fx: Exclude<Effect, { kind: "quit" }>) {
    s.busy = true;
    draw();
    try {
      if (fx.kind === "send") await send(fx.text);
      else await open(fx.name);
    } catch (e) {
      s.problem = e instanceof Error ? e.message : String(e);
      s.problemUntil = Date.now() + 8000;
    } finally {
      s.busy = false;
      draw();
    }
  }

  ui = openScreen((k) => {
    const fx = handleKey(s, k, (delta) => scrollBy(s, delta, heightOf));
    if (fx?.kind === "quit") {
      quit.resolve();
      return;
    }
    if (fx) void act(fx);
    if (k.kind === "ctrl" && k.ch === "l") ui.screen.invalidate();
    draw();
  }, () => {
    if (ui.screen.resize(process.stdout.columns ?? 80, process.stdout.rows ?? 24)) draw();
  });

  let running = true;
  const tick = async () => {
    while (running) {
      await Promise.race([Bun.sleep(POLL_MS), quit.promise]);
      if (!running) return;
      await refresh();
      draw();
    }
  };
  try {
    await refresh();
    draw();
    const ticker = tick();
    for (const sig of ["SIGTERM", "SIGHUP"] as const) process.once(sig, quit.resolve);
    await quit.promise;
    running = false;
    await ticker;
  } finally {
    live = false;
    ui.close();
    cdp.close();
  }
}
