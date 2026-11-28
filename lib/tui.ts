/**
 * Minimal raw-mode terminal kit for `maw grokbot tui` — no dependencies.
 *
 *   KeyParser   stdin text → Key events (CSI arrows/paging, bracketed paste,
 *               control keys); a lone ESC is reported the moment it arrives
 *   width       grapheme-aware cell width (Thai combining marks, CJK, emoji)
 *   wrap        text → lines that each fit `width` cells
 *   Screen      alternate screen; a frame is `rows` lines of `cols` cells and
 *               only the rows that changed since the last frame are written
 *
 * Everything here is pure except openScreen(), so the rest is unit-testable.
 * Lines are styled with SGR codes after they are measured: every helper that
 * takes a width expects plain text.
 */

import { writeSync } from "node:fs";

export type SimpleKey = "enter" | "tab" | "esc" | "backspace" | "delete" | "left" | "right" | "up" | "down" | "home" | "end" | "pageUp" | "pageDown";
export type Key =
  | { kind: SimpleKey }
  | { kind: "print"; text: string }
  | { kind: "paste"; text: string }
  | { kind: "ctrl"; ch: string };

const PASTE_END = "\x1b[201~";
const CSI_PARAM = "0123456789;<=>?";

function csiKey(final: string, param: string): Key | null {
  switch (final) {
    case "A": return { kind: "up" };
    case "B": return { kind: "down" };
    case "C": return { kind: "right" };
    case "D": return { kind: "left" };
    case "H": return { kind: "home" };
    case "F": return { kind: "end" };
    case "Z": return { kind: "tab" };
    case "~": break;
    default: return null;
  }
  switch (Number(param || "0")) {
    case 1: case 7: return { kind: "home" };
    case 3: return { kind: "delete" };
    case 4: case 8: return { kind: "end" };
    case 5: return { kind: "pageUp" };
    case 6: return { kind: "pageDown" };
    default: return null;
  }
}

/** Longest proper prefix of `marker` that `buf` ends with (at or after `from`). */
function partialSuffix(buf: string, marker: string, from: number): number {
  for (let k = Math.min(marker.length - 1, buf.length - from); k > 0; k--) {
    if (buf.endsWith(marker.slice(0, k))) return k;
  }
  return 0;
}

export class KeyParser {
  private pending = "";
  private pasting = false;
  private paste = "";

  /** Feed decoded stdin text; returns the complete keys it contained. */
  push(s: string): Key[] {
    const out: Key[] = [];
    const buf = this.pending + s;
    this.pending = "";
    let i = 0;
    while (i < buf.length) {
      if (this.pasting) {
        const end = buf.indexOf(PASTE_END, i);
        if (end < 0) {
          const keep = partialSuffix(buf, PASTE_END, i);
          this.paste += buf.slice(i, buf.length - keep);
          this.pending = buf.slice(buf.length - keep);
          break;
        }
        this.paste += buf.slice(i, end);
        out.push({ kind: "paste", text: this.paste });
        this.pasting = false;
        this.paste = "";
        i = end + PASTE_END.length;
        continue;
      }
      const ch = buf[i]!;
      if (ch === "\x1b") {
        if (i + 1 >= buf.length) { out.push({ kind: "esc" }); i++; continue; }
        if (buf[i + 1] !== "[") { i += 2; continue; } // alt+key: not used
        let j = i + 2;
        while (j < buf.length && CSI_PARAM.includes(buf[j]!)) j++;
        if (j >= buf.length) { this.pending = buf.slice(i); break; } // sequence split across reads
        const param = buf.slice(i + 2, j);
        const final = buf[j]!;
        if (final === "~" && param === "200") { this.pasting = true; this.paste = ""; }
        else if (!(final === "~" && param === "201")) {
          const key = csiKey(final, param);
          if (key) out.push(key);
        }
        i = j + 1;
        continue;
      }
      if (ch === "\r" || ch === "\n") { out.push({ kind: "enter" }); i++; continue; }
      if (ch === "\t") { out.push({ kind: "tab" }); i++; continue; }
      if (ch === "\x7f" || ch === "\b") { out.push({ kind: "backspace" }); i++; continue; }

      let j = i;
      while (j < buf.length) {
        const code = buf.charCodeAt(j);
        const cj = buf[j]!;
        if (cj === "\x1b" || code < 0x20 || (code >= 0x7f && code <= 0x9f)) break;
        j++;
      }
      if (j > i) {
        out.push({ kind: "print", text: buf.slice(i, j) });
        i = j;
        continue;
      }
      const code = buf.charCodeAt(i);
      if (code >= 0x01 && code <= 0x1a) out.push({ kind: "ctrl", ch: String.fromCharCode(code + 0x60) });
      i++;
    }
    return out;
  }
}

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** Grapheme clusters of `s` — the unit every width here is counted in. */
export function clusters(s: string): string[] {
  return [...segmenter.segment(s)].map((x) => x.segment);
}

// East Asian Wide/Fullwidth blocks, regional indicators (flags) and emoji.
const WIDE = /[\u1100-\u115f\u2e80-\u303e\u3041-\u33ff\u3400-\u4dbf\u4e00-\u9fff\ua000-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe10-\ufe19\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6\u{17000}-\u{18aff}\u{1b000}-\u{1b2ff}\u{1f1e6}-\u{1f1ff}\u{1f300}-\u{1faff}\u{20000}-\u{3fffd}]/u;
const ZERO = /^(?:\p{Mark}|\p{Default_Ignorable_Code_Point})$/u; // one code point

/**
 * Cells one grapheme cluster occupies: the sum of its code points' widths
 * (Thai SARA AM keeps its own cell, combining marks do not) — except a ZWJ
 * emoji sequence or a flag pair, which the terminal draws as one two-cell glyph.
 */
export function cellWidth(cluster: string): number {
  if (cluster === "" || cluster === "\t") return 0;
  const cps = [...cluster];
  const joined = cps.includes("\u200d") && (cps.includes("\u{fe0f}") || cps.some((cp) => WIDE.test(cp)));
  const flag = cps.length === 2 && cps.every((cp) => /^[\u{1f1e6}-\u{1f1ff}]$/u.test(cp));
  if (joined || flag) return 2;
  let w = 0;
  for (const cp of cps) {
    if (!ZERO.test(cp)) w += WIDE.test(cp) ? 2 : 1;
  }
  return cluster.includes("\u{fe0f}") ? Math.max(w, 2) : w; // text-default emoji shown as emoji
}

export function stringWidth(s: string): number {
  let w = 0;
  for (const c of clusters(s)) w += cellWidth(c);
  return w;
}

/** `s` plus spaces up to `width` cells; longer text is left as is. */
export function pad(s: string, width: number): string {
  return s + " ".repeat(Math.max(0, width - stringWidth(s)));
}

/** `s` cut to `width` cells, ending in "…" when something was cut. */
export function truncate(s: string, width: number): string {
  s = s.replace(/\t/g, " ");
  if (width <= 0) return "";
  if (stringWidth(s) <= width) return s;
  let out = "";
  let w = 0;
  for (const c of clusters(s)) {
    const cw = cellWidth(c);
    if (w + cw > width - 1) break;
    out += c;
    w += cw;
  }
  return out + "…";
}

/**
 * `text` → lines of at most `width` cells: breaks at the last space of the
 * line, else between clusters. Newlines in `text` start new lines.
 */
export function wrap(text: string, width: number): string[] {
  const w = Math.max(1, width);
  const lines: string[] = [];
  for (const para of text.replace(/\t/g, " ").split("\n")) {
    const cs = clusters(para);
    if (cs.length === 0) { lines.push(""); continue; }
    const pre: number[] = [0]; // pre[i] = cells of cs[0..i)
    for (const c of cs) pre.push(pre[pre.length - 1]! + cellWidth(c));
    let start = 0;
    while (start < cs.length) {
      let end = start;
      while (end < cs.length && pre[end + 1]! - pre[start]! <= w) end++;
      if (end < cs.length) {
        let space = -1;
        for (let i = end; i > start; i--) if (cs[i - 1] === " ") { space = i - 1; break; }
        if (space > start) end = space;
        else if (end === start) end = start + 1; // one cluster wider than the line
      }
      lines.push(cs.slice(start, end).join("").replace(/ +$/, ""));
      start = end;
      while (start < cs.length && cs[start] === " ") start++;
    }
  }
  return lines;
}

const ENTER_ALT = "\x1b[?1049h\x1b[?25l\x1b[?2004h";
const LEAVE_ALT = "\x1b[?2004l\x1b[?25h\x1b[?1049l";

/** Alternate-screen frame writer: fixed `rows`×`cols`, writes only changed rows. */
export class Screen {
  private prev: string[] = [];
  private full = true;

  constructor(
    private readonly write: (s: string) => void,
    public cols: number,
    public rows: number,
  ) {}

  /** returns true when the size changed (next draw repaints everything) */
  resize(cols: number, rows: number): boolean {
    if (cols === this.cols && rows === this.rows) return false;
    this.cols = cols;
    this.rows = rows;
    this.full = true;
    return true;
  }

  /** force a full repaint on the next draw */
  invalidate(): void {
    this.full = true;
  }

  /** `lines`: exactly `rows` lines, each exactly `cols` cells (SGR codes allowed). */
  draw(lines: string[]): void {
    let out = "";
    for (let i = 0; i < this.rows; i++) {
      const line = i < lines.length ? lines[i]! : "";
      if (!this.full && line === this.prev[i]) continue;
      const visible = line.replace(/ +$/, "");
      out += `\x1b[${i + 1};1H${visible}${visible.length < line.length ? "\x1b[K" : ""}`;
    }
    if (this.full) out = `\x1b[0m\x1b[H\x1b[2J${out}`;
    this.prev = lines.slice(0, this.rows);
    while (this.prev.length < this.rows) this.prev.push("");
    this.full = false;
    if (out) this.write(out);
  }
}

/** A terminal taken over by openScreen(): its frame writer and the way out. */
export interface RawScreen {
  screen: Screen;
  close: () => void;
}

/** Take over the terminal: raw stdin, alternate screen, hidden cursor, bracketed paste. */
export function openScreen(onKey: (k: Key) => void, onResize: () => void): RawScreen {
  const { stdin, stdout } = process;
  if (!stdin.isTTY || !stdout.isTTY) throw new Error("tui needs a terminal — stdin/stdout are not TTYs");

  const decoder = new TextDecoder();
  const parser = new KeyParser();
  const screen = new Screen((s) => stdout.write(s), stdout.columns ?? 80, stdout.rows ?? 24);
  const onData = (chunk: Buffer) => {
    for (const k of parser.push(decoder.decode(chunk, { stream: true }))) onKey(k);
  };
  let handedBack = false;
  const restore = () => {
    if (handedBack) return;
    handedBack = true;
    try { writeSync(1, LEAVE_ALT); } catch { /* stdout already gone */ }
  };
  // a crash must not leave the shell on the alternate screen with a hidden cursor
  const bail = (err: unknown) => {
    restore();
    console.error(err instanceof Error ? (err.stack ?? err.message) : String(err));
    process.exit(1);
  };

  stdin.setRawMode(true);
  stdin.on("data", onData);
  stdin.resume();
  stdout.on("resize", onResize);
  process.once("exit", restore);
  process.on("uncaughtException", bail);
  process.on("unhandledRejection", bail);
  stdout.write(ENTER_ALT);

  return {
    screen,
    close() {
      stdout.off("resize", onResize);
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
      process.off("uncaughtException", bail);
      process.off("unhandledRejection", bail);
      restore();
    },
  };
}
