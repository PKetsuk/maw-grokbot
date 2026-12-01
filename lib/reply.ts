/**
 * Reply watcher — the one place that decides what "sent", "waiting", "reply"
 * and "stalled" mean for `chat` (stderr) and `tui` (status line).
 *
 * Rows are readExpr rows, oldest → newest. Two facts about the app decide the
 * shape: it virtualizes the transcript (only a handful of rows stay mounted and
 * they come and go, so a row count taken before the send means nothing) and a
 * bot turn can be several rows (status notes, then the answer). Our own message
 * is the anchor and the reply is what follows it — never a position.
 */
export interface ReplyRow { you: boolean; text: string }

/** One poll of the app. `busy`: is a bot message still streaming; null when unknown. */
export interface ReplySnapshot { rows: ReplyRow[]; busy: boolean | null }

export type ReplyStage =
  | { kind: "sending" }
  | { kind: "sent"; row: number | null } // our message is in the transcript: 1-based row, null when it was never seen
  | { kind: "waiting"; elapsedS: number }
  | { kind: "reply"; elapsedS: number; text: string }
  | { kind: "stalled"; elapsedS: number; lastRow: string };

/** How long `chat` and `tui` wait for a reply before reporting a stall. */
export const DEFAULT_TIMEOUT_S = 180;

/** `waiting Ns…` is announced every this many seconds. */
export const WAIT_STEP_S = 15;

/**
 * Page expression: is the bot still working on this conversation? True while a
 * message body streams (data-streaming), a message belongs to an active run
 * (data-lead, aria-busy), or the last bot message is continued by more to come
 * (data-continued-next). Between a status note and the answer nothing may be
 * marked, so the caller also waits for the text to stand still.
 */
export const busyExpr = `(() => {
  const msgs = [...document.querySelectorAll('.sand-transcript-row [data-role]')];
  const last = msgs.at(-1);
  return document.querySelector('.sand-transcript-row [data-streaming="true"]') !== null
    || msgs.some(m => m.hasAttribute('data-lead') || m.getAttribute('aria-busy') === 'true')
    || (last !== undefined && last.getAttribute('data-role') === 'assistant' && last.hasAttribute('data-continued-next'));
})()`;

/** User messages at the end of `baseline` that have no reply yet when the next one is sent. */
export function unansweredBefore(baseline: ReplyRow[]): number {
  let n = 0;
  for (let i = baseline.length - 1; i >= 0 && baseline[i]!.you; i--) n++;
  return n;
}

// squashed prefix lengths tried to recognize our own row (paragraph breaks are
// not in the row text and the app may render markdown)
const HEADS = [40, 16, 6];

const squash = (s: string) => s.replace(/[\s`*_~#>]+/g, "");
const key = (r: ReplyRow) => `${r.you ? "y" : "b"}:${squash(r.text)}`;

/** `you …` / `bot …` with the start of the row's text, for the STALLED line. */
export function lastRowLabel(rows: ReplyRow[]): string {
  const last = rows.at(-1);
  if (!last) return "(transcript empty)";
  return `${last.you ? "you" : "bot"} ${last.text.replace(/\s+/g, " ").slice(0, 80)}`;
}

/** The line both surfaces print for a stage. */
export function stageLine(st: ReplyStage): string {
  switch (st.kind) {
    case "sending": return "sending…";
    case "sent": return `sent ✓ (row ${st.row ?? "?"})`;
    case "waiting": return `waiting ${st.elapsedS}s…`;
    case "reply": return `reply ✓ in ${st.elapsedS}s`;
    case "stalled": return `STALLED: no reply in ${st.elapsedS}s (last row: ${st.lastRow})`;
  }
}

export class ReplyWatch {
  private readonly baseline: Set<string>;
  private seen = false;
  private polls = 0;
  private row: number | null = null;
  private lastText = ""; // reply text at the previous tick
  private quiet = 0; // consecutive ticks the reply text stood still
  private done: ReplyStage | null = null;

  /**
   * @param text     the message that was sent
   * @param baseline transcript rows before the send
   * @param timeoutMs report a stall after this long without a finished reply
   * @param sentAt   ms timestamp right after the send
   */
  constructor(
    private readonly text: string,
    baseline: ReplyRow[],
    private readonly timeoutMs: number,
    private readonly sentAt: number,
  ) {
    this.baseline = new Set(baseline.map(key));
  }

  /** Feed one poll; the stage only moves forward and a terminal one stays. */
  tick(now: number, snap: ReplySnapshot): ReplyStage {
    if (this.done) return this.done;
    const elapsedS = Math.max(0, Math.floor((now - this.sentAt) / 1000));
    const { rows } = snap;

    const anchor = this.findAnchor(rows);
    if (anchor >= 0) this.row = anchor + 1;
    // rows younger than our message: everything after it, or anything the
    // baseline did not hold once the app has unmounted our own row
    // rows after our own message are new BY POSITION: comparing them with the baseline's texts hid a
    // reply that repeated an earlier answer word for word (2026-12-01: the same two-line test sent
    // twice, Pulse answered the same line twice, chat stalled for 150 s). The text filter is only
    // for when our row is no longer mounted.
    const replies = anchor >= 0
      ? rows.slice(anchor + 1).filter(r => !r.you)
      : rows.filter(r => !r.you && !this.baseline.has(key(r)));
    const reply = replies.at(-1);

    if (reply) {
      if (reply.text === this.lastText) this.quiet++;
      else {
        this.quiet = 0;
        this.lastText = reply.text;
      }
      // two quiet polls once nothing streams; a status note that is followed by
      // the answer is replaced by it. Without a streaming signal: three.
      const settled = snap.busy === null ? this.quiet >= 3 : !snap.busy && this.quiet >= 2;
      if (settled && reply.text.trim()) {
        this.done = { kind: "reply", elapsedS, text: reply.text };
        return this.done;
      }
    }

    if (elapsedS * 1000 >= this.timeoutMs) {
      this.done = { kind: "stalled", elapsedS, lastRow: lastRowLabel(rows) };
      return this.done;
    }

    if (!this.seen) {
      this.polls++;
      // two polls without our row (or a reply to it): report the send anyway
      if (anchor < 0 && !reply && this.polls <= 2) return { kind: "sending" };
      this.seen = true;
      return { kind: "sent", row: this.row };
    }
    return { kind: "waiting", elapsedS };
  }

  private findAnchor(rows: ReplyRow[]): number {
    for (const n of HEADS) {
      const head = squash(this.text).slice(0, n);
      if (!head) break;
      const i = rows.findLastIndex(r => r.you && squash(r.text).startsWith(head));
      if (i >= 0) return i;
    }
    // not recognized by its text: our row is the first one the baseline did not hold
    const i = rows.findIndex(r => !this.baseline.has(key(r)));
    return i >= 0 && rows[i]!.you ? i : -1;
  }
}
