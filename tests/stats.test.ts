import { expect, test } from "bun:test";
import { chatStats, estTokens, kfmt, type Chat } from "../lib/store";

test("estTokens: ASCII /4, other /1.6", () => {
  expect(estTokens("abcd")).toBe(1);
  expect(estTokens("กข")).toBeCloseTo(1.25);
});
test("chatStats counts you/bot lines only", () => {
  const c: Chat = { id: "x", name: "A", inRoster: true, lastMs: 0, bytes: 0, entries: [
    { kind: "message", role: "user", content: "abcdabcd" },
    { kind: "send-message", message: { content: "abcd" } },
    { kind: "event", event: { type: "automation-changed" } },
  ] };
  expect(chatStats(c)).toEqual({ msgs: 2, tokens: 3 });
});
test("kfmt", () => { expect(kfmt(733)).toBe("733"); expect(kfmt(1560)).toBe("1.6k"); expect(kfmt(113800)).toBe("114k"); });
