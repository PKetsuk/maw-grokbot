import { describe, expect, test } from "bun:test";
import { findChats, guessName, lastName, pickChat, removedName, type Chat, type Entry } from "../lib/store";

const chat = (id: string, name: string, inRoster = true): Chat => ({ id, name, inRoster, entries: [], lastMs: 0, bytes: 0 });

describe("removed agents keep a name", () => {
  test("name-changed event wins (object or JSON string)", () => {
    const e: Entry[] = [
      { kind: "event", event: { type: "name-changed", from: "New Agent", to: "Tradbot" } },
      { kind: "message", role: "user", content: "Hi Other. Please install" },
    ];
    expect(lastName(e)).toBe("Tradbot");
    expect(lastName([{ kind: "event", event: '{"type":"name-changed","to":"Zed"}' }])).toBe("Zed");
    expect(removedName("78aec579-x", e)).toBe("Tradbot (removed)");
  });
  test("first lines give a guess, marked with ?", () => {
    expect(guessName([{ kind: "message", role: "user", content: "Hi Haggle Bot. Please create your routines" }])).toBe("Haggle Bot");
    expect(guessName([{ kind: "message", role: "user", content: "You are Thor — The Forge" }])).toBe("Thor");
    expect(guessName([{ kind: "send-message", message: { content: "Hi Nat, I'm Calliope 👋" } }])).toBe("Calliope");
    expect(guessName([{ kind: "send-message", message: { content: "สวัสดีครับ Nat ผม Scratch เอง" } }])).toBe("Scratch");
    expect(removedName("51b6392d-x", [{ kind: "message", role: "user", content: "You are Thor — x" }])).toBe("Thor? (removed)");
    expect(removedName("f3f1e9cb-x", [{ kind: "message", role: "user", content: "ok" }])).toBe("(removed f3f1e9cb)");
  });
});

describe("findChats never guesses between two agents", () => {
  const all = [chat("e03445f1-aaaa", "Calliope? (removed)", false), chat("afdd07b2-bbbb", "Calliope? (removed)", false), chat("35ded9b4-cccc", "Athena Oracle")];
  test("same name → both", () => {
    expect(findChats(all, "calliope").map(c => c.id.slice(0, 8))).toEqual(["e03445f1", "afdd07b2"]);
    expect(pickChat(all, "calliope")).toBeUndefined();
  });
  test("id prefix (8+) picks one; old name and prefix still work", () => {
    expect(findChats(all, "afdd07b2").length).toBe(1);
    expect(pickChat(all, "athena")?.id).toBe("35ded9b4-cccc");
    expect(pickChat(all, "Athena Oracle")?.id).toBe("35ded9b4-cccc");
    expect(findChats(all, "nobody")).toEqual([]);
  });
});
