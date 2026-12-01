import { describe, expect, test } from "bun:test";
import { activeAgentExpr } from "../lib/dom";

// a page double: a roster, plus a chat panel whose header spans say `header`
interface Fake { querySelectorAll(sel: string): Fake[]; getAttribute(k: string): string | null; textContent: string; closest(s: string): Fake | null; parentElement: Fake | null }
function page(roster: string[], header: string, stale = "test") {
  const span = (t: string): Fake => ({ querySelectorAll: () => [], getAttribute: () => null, textContent: t, closest: () => null, parentElement: null });
  const scope: Fake = { querySelectorAll: () => [span(header)], getAttribute: () => null, textContent: "", closest: () => null, parentElement: null };
  const button: Fake = { ...span(""), getAttribute: (k) => (k === "aria-label" ? "View conversation details" : null), closest: () => scope };
  const rows = roster.map((n) => ({ ...span(n), getAttribute: (k: string) => (k === "aria-label" ? `${n}, Unread` : null) }));
  const doc = {
    querySelectorAll: (sel: string) =>
      sel === "button" ? [button] : sel.includes("data-agent-id") ? rows
      : [span(stale)], // the fallback pass would find a stale name
  };
  return new Function("document", `return ${activeAgentExpr}`)(doc) as string | null;
}

describe("activeAgentExpr", () => {
  const roster = ["test", "Grok Bot", "Relic5"];
  test("reads the panel header", () => expect(page(roster, "Relic5")).toBe("Relic5"));
  test("the agent named Grok Bot is an agent, not the app title", () => {
    expect(page(roster, "Grok Bot")).toBe("Grok Bot");
  });
  test("a Grok Bot header with no such agent is the app title, not an agent", () => {
    expect(page(["test", "Relic5"], "Grok Bot", "stale")).toBe("stale");
  });
});
