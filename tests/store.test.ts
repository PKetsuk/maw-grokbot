import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { decodeKey, entryLine, loadChats, pickChat } from "../lib/store";

function b32(s: string): string {
  const A = "abcdefghijklmnopqrstuvwxyz234567";
  let bits = 0, val = 0, out = "";
  for (const b of new TextEncoder().encode(s)) {
    val = (val << 8) | b;
    bits += 8;
    while (bits >= 5) { bits -= 5; out += A[(val >> bits) & 31]; }
  }
  if (bits > 0) out += A[(val << (5 - bits)) & 31];
  return out;
}

describe("decodeKey", () => {
  test("round-trips a slice key", () => {
    const k = "sand.client.slice.account.x.transcript.replicas.abc";
    expect(decodeKey(`${b32(k)}.blob`)).toBe(k);
  });
  test("non-base32 or other files → undefined", () => {
    expect(decodeKey("notes.txt")).toBeUndefined();
    expect(decodeKey("01.blob")).toBeUndefined();
  });
});

describe("entryLine", () => {
  test("user message, bot send-message, secret request hidden", () => {
    expect(entryLine({ kind: "message", role: "user", content: "hi", timestampMs: "5" })).toEqual({ ms: 5, who: "you", text: "hi" });
    expect(entryLine({ kind: "send-message", message: { type: "text", content: "yo" } })?.who).toBe("bot");
    expect(entryLine({ kind: "send-message", message: { type: "x", secretRequest: { name: "TOKEN", value: "s3cret" } } })?.text).toBe("[secret request]");
  });
  test("attachment / call / empty", () => {
    expect(entryLine({ kind: "user-attachment", file_name: "a.png" })?.text).toBe("[attachment a.png]");
    expect(entryLine({ kind: "voice-call" })?.who).toBe("call");
    expect(entryLine({ kind: "message", role: "assistant", content: "  " })).toBeUndefined();
  });
});

describe("loadChats", () => {
  const dir = mkdtempSync(join(tmpdir(), "grokbot-store-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const p = join(dir, "sand-client-persistence");
  mkdirSync(p);
  const acct = "sand.client.slice.account.acct";
  writeFileSync(join(p, `${b32(`${acct}.roster.last-roster`)}.blob`),
    JSON.stringify({ value: { rows: [{ id: "aaaaaaaa-1", name: "Relic5 Oracle", path: "/home/box/x/store.db" }] } }));
  writeFileSync(join(p, `${b32(`${acct}.transcript.replicas.aaaaaaaa-1`)}.blob`),
    JSON.stringify({ value: { entries: [
      { kind: "send-message", seq: 3, timestampMs: 300, message: { content: "second" } },
      { kind: "message", seq: 2, timestampMs: 200, role: "user", content: "first" },
    ] } }));
  writeFileSync(join(p, `${b32(`${acct}.transcript.replicas.bbbbbbbb-2`)}.blob`),
    JSON.stringify({ value: { entries: [{ kind: "message", seq: 1, timestampMs: 100, role: "user", content: "old" }] } }));

  test("names from the roster, removed agents by id, newest first, entries by seq", () => {
    const chats = loadChats(dir);
    expect(chats.map(c => c.name)).toEqual(["Relic5 Oracle", "(removed bbbbbbbb)"]);
    expect(chats[0].entries.map(e => e.seq)).toEqual([2, 3]);
    expect(chats[0].vmPath).toBe("/home/box/x/store.db");
    expect(pickChat(chats, "relic")?.id).toBe("aaaaaaaa-1");
    expect(pickChat(chats, "bbbbbbbb")?.inRoster).toBe(false);
  });
  test("missing folder → clear error", () => {
    expect(() => loadChats(join(dir, "nope"))).toThrow(/GROKBOT_DATA/);
  });
});
