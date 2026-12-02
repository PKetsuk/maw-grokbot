import { expect, test } from "bun:test";
import { slug, transcript } from "../commands/export";
import type { Chat } from "../lib/store";

test("slug", () => {
  expect(slug("Relic5 Oracle")).toBe("relic5-oracle");
  expect(slug("  ")).toBe("agent");
});

test("transcript: header, title, user/assistant lines, no secret request", () => {
  const c: Chat = {
    id: "u1", name: "Relic5 Oracle", inRoster: true, lastMs: 3, bytes: 0,
    entries: [
      { kind: "message", role: "user", content: "hi", timestampMs: 1, id: "a" },
      { kind: "send-message", message: { content: "yo" }, timestampMs: 2, id: "b" },
      { kind: "send-message", message: { secretRequest: { value: "s3cret" } }, timestampMs: 3, id: "c" },
      { kind: "user-attachment", file_name: "x.png", timestampMs: 4, id: "d" },
    ],
  };
  const lines = transcript(c).trimEnd().split("\n").map(l => JSON.parse(l));
  expect(lines[0]).toEqual({ type: "header", id: "grokbot-u1", cwd: "grokbot://Relic5 Oracle", app: "grokbot" });
  expect(lines[1].customTitle).toBe("Grok Bot · Relic5 Oracle");
  expect(lines.slice(2).map(l => [l.type, l.content])).toEqual([["user", "hi"], ["assistant", "yo"], ["assistant", "(file) [attachment x.png]"]]);
  expect(transcript(c)).not.toContain("s3cret");
});
