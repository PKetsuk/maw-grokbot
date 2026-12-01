/** maw grokbot chat / tui — the reply watcher that both print their stages from. */
import { describe, expect, test } from "bun:test";
import { ReplyWatch, WAIT_STEP_S, lastRowLabel, stageLine, unansweredBefore, type ReplyRow } from "../lib/reply";

const bot = (text: string): ReplyRow => ({ you: false, text });
const you = (text: string): ReplyRow => ({ you: true, text });
const T0 = 1_000_000;
const at = (s: number) => T0 + s * 1000;

const baseline = [bot("old answer one"), you("old question"), bot("old answer two"), bot("The test went through.")];
const long = "From Laris Labs Oracle: please check the status of the hub and tell me whether the index is current. ".repeat(6);

describe("ReplyWatch", () => {
  test("a reply that repeats an earlier answer word for word is still the reply (2026-12-01 stall)", () => {
    const q = "Line A: multi-line test.\nLine B: reply with one line saying how many lines you received.";
    const same = "ได้รับ 2 บรรทัดครับ (Line A และ Line B) — Pulse Oracle";
    const before = [you(q), bot(same), you("In one line: which oracle are you?"), bot("ผมคือ Pulse Oracle")];
    const w = new ReplyWatch(q, before, 150_000, T0);
    w.tick(at(0), { rows: [...before], busy: false });
    const after = [...before, you(q), bot(same)];
    let st = w.tick(at(2), { rows: after, busy: false });
    for (let s = 4; s <= 12 && st.kind !== "reply"; s += 2) st = w.tick(at(s), { rows: after, busy: false });
    expect(st.kind).toBe("reply");
    expect(st.kind === "reply" && st.text).toBe(same);
  });

  test("finds the reply after the app unmounted older rows (the 17:17 miss)", () => {
    const w = new ReplyWatch(long, baseline, 240_000, T0);
    expect(w.tick(at(0), { rows: [...baseline], busy: null })).toEqual({ kind: "sending" });
    // only the tail stays mounted: one old row, ours, and nothing after it yet
    const tail = [bot("The test went through."), you(long)];
    expect(w.tick(at(2), { rows: tail, busy: true })).toEqual({ kind: "sent", row: 2 });
    const answered = [...tail, bot("Index is current.")];
    expect(w.tick(at(4), { rows: answered, busy: true })).toEqual({ kind: "waiting", elapsedS: 4 });
    expect(w.tick(at(6), { rows: answered, busy: false })).toEqual({ kind: "waiting", elapsedS: 6 });
    expect(w.tick(at(8), { rows: answered, busy: false })).toEqual({ kind: "reply", elapsedS: 8, text: "Index is current." });
    expect(w.tick(at(9), { rows: [], busy: false })).toEqual({ kind: "reply", elapsedS: 8, text: "Index is current." });
  });

  test("a bot turn of several rows prints the answer, not the status note", () => {
    const w = new ReplyWatch("run the talk-back test", baseline, 240_000, T0);
    w.tick(at(0), { rows: [...baseline], busy: false });
    const sent = [...baseline, you("run the talk-back test")];
    expect(w.tick(at(2), { rows: sent, busy: false })).toEqual({ kind: "sent", row: 5 });
    const status = [...sent, bot("Sending the talk-back test to pane p1")];
    expect(w.tick(at(4), { rows: status, busy: true })).toEqual({ kind: "waiting", elapsedS: 4 });
    expect(w.tick(at(6), { rows: status, busy: true })).toEqual({ kind: "waiting", elapsedS: 6 });
    const done = [...status, bot("The test went through. herdr confirmed it.")];
    expect(w.tick(at(8), { rows: done, busy: true })).toEqual({ kind: "waiting", elapsedS: 8 });
    expect(w.tick(at(10), { rows: done, busy: false })).toEqual({ kind: "waiting", elapsedS: 10 });
    expect(w.tick(at(12), { rows: done, busy: false })).toEqual({ kind: "reply", elapsedS: 12, text: "The test went through. herdr confirmed it." });
  });

  test("our row is recognized across paragraph breaks and rendered markdown", () => {
    const w = new ReplyWatch("**Status check**\n\nsecond paragraph", baseline, 240_000, T0);
    expect(w.tick(at(2), { rows: [bot("old answer one"), you("Status checksecond paragraph")], busy: false })).toEqual({ kind: "sent", row: 2 });
  });

  test("our own row never rendered: the reply still comes from the baseline", () => {
    const w = new ReplyWatch(long, baseline, 240_000, T0);
    const rows = [bot("old answer one"), bot("DIAG_OK")];
    expect(w.tick(at(2), { rows, busy: false })).toEqual({ kind: "sent", row: null });
    expect(w.tick(at(4), { rows, busy: false })).toEqual({ kind: "waiting", elapsedS: 4 });
    expect(w.tick(at(6), { rows, busy: false })).toEqual({ kind: "reply", elapsedS: 6, text: "DIAG_OK" });
  });

  test("a row that vanishes for a poll and comes back is not a new reply", () => {
    const w = new ReplyWatch("ping", baseline, 240_000, T0);
    const sent = [...baseline, you("ping")];
    w.tick(at(2), { rows: sent, busy: false });
    const answered = [...sent, bot("pong")];
    expect(w.tick(at(4), { rows: answered, busy: false })).toEqual({ kind: "waiting", elapsedS: 4 });
    expect(w.tick(at(6), { rows: sent, busy: false })).toEqual({ kind: "waiting", elapsedS: 6 });
    expect(w.tick(at(8), { rows: answered, busy: false })).toEqual({ kind: "waiting", elapsedS: 8 });
    expect(w.tick(at(10), { rows: answered, busy: false })).toEqual({ kind: "reply", elapsedS: 10, text: "pong" });
  });

  test("stalls at the timeout with the last row, and stays stalled", () => {
    const w = new ReplyWatch("check the board", baseline, 10_000, T0);
    const rows = [...baseline, you("check the board"), bot("Searching relic5 for the board…")];
    w.tick(at(2), { rows, busy: true });
    expect(w.tick(at(9), { rows, busy: true })).toEqual({ kind: "waiting", elapsedS: 9 });
    expect(w.tick(at(10), { rows, busy: true })).toEqual({ kind: "stalled", elapsedS: 10, lastRow: "bot Searching relic5 for the board…" });
    expect(w.tick(at(12), { rows: [], busy: false })).toEqual({ kind: "stalled", elapsedS: 10, lastRow: "bot Searching relic5 for the board…" });
  });

  test("without a streaming signal the text has to stand still for three polls", () => {
    const w = new ReplyWatch("ping", baseline, 240_000, T0);
    const rows = [...baseline, you("ping"), bot("pong")];
    expect(w.tick(at(2), { rows, busy: null }).kind).toBe("sent");
    for (const s of [4, 6]) expect(w.tick(at(s), { rows, busy: null })).toEqual({ kind: "waiting", elapsedS: s });
    expect(w.tick(at(8), { rows, busy: null })).toEqual({ kind: "reply", elapsedS: 8, text: "pong" });
  });

  test("an empty reply row is never a reply", () => {
    const w = new ReplyWatch("ping", baseline, 4_000, T0);
    const rows = [...baseline, you("ping"), bot(" ")];
    expect(w.tick(at(2), { rows, busy: false }).kind).toBe("sent");
    expect(w.tick(at(4), { rows, busy: false }).kind).toBe("stalled");
  });
});

describe("stage lines", () => {
  test("one line per stage, as chat and the tui print them", () => {
    expect(stageLine({ kind: "sending" })).toBe("sending…");
    expect(stageLine({ kind: "sent", row: 4 })).toBe("sent ✓ (row 4)");
    expect(stageLine({ kind: "sent", row: null })).toBe("sent ✓ (row ?)");
    expect(stageLine({ kind: "waiting", elapsedS: 37 })).toBe("waiting 37s…");
    expect(stageLine({ kind: "reply", elapsedS: 42, text: "ok" })).toBe("reply ✓ in 42s");
    expect(stageLine({ kind: "stalled", elapsedS: 240, lastRow: "you check the board" })).toBe("STALLED: no reply in 240s (last row: you check the board)");
    expect(WAIT_STEP_S).toBe(15);
  });
  test("last row label collapses whitespace and stops at 80 cells", () => {
    expect(lastRowLabel([])).toBe("(transcript empty)");
    expect(lastRowLabel([bot("a\n\nb   c")])).toBe("bot a b c");
    expect(lastRowLabel([you("x".repeat(200))])).toBe(`you ${"x".repeat(80)}`);
  });
  test("counts the user messages at the end of the baseline that have no reply yet", () => {
    expect(unansweredBefore(baseline)).toBe(0);
    expect(unansweredBefore([bot("answer")])).toBe(0);
    expect(unansweredBefore([bot("answer"), you("first")])).toBe(1);
    expect(unansweredBefore([you("first"), you("second")])).toBe(2);
    expect(unansweredBefore([])).toBe(0);
  });
});
