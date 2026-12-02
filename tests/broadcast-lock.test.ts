import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveTargets } from "../commands/broadcast";
import { holder, withWindowLock } from "../lib/lock";

describe("broadcast targets", () => {
  const roster = ["Grok Bot Oracle", "Grok Bot", "Athena Oracle", "Relic5 Oracle"];
  test("exact name beats prefix; prefix must name one agent", () => {
    expect(resolveTargets(roster, ["grok bot", "athena"]).names).toEqual(["Grok Bot", "Athena Oracle"]);
    expect(resolveTargets(roster, ["grok"]).errors[0]).toContain("names 2 agents");
    expect(resolveTargets(roster, ["nobody"]).errors).toEqual(['no agent "nobody"']);
  });
});

describe("window lock", () => {
  const dir = () => join(mkdtempSync(join(tmpdir(), "gb-lock-")), "lock");
  test("held during fn, released after, re-entry allowed", async () => {
    const p = dir();
    const r = await withWindowLock("t", async () => {
      expect(holder(p)?.pid).toBe(process.pid);
      return withWindowLock("inner", async () => 7, 1, p);
    }, 1, p);
    expect(r).toBe(7);
    expect(existsSync(p)).toBe(false);
  });
  test("a dead owner is cleared; a live one makes us wait then fail", async () => {
    const p = dir();
    mkdirSync(p); writeFileSync(join(p, "owner"), "999999 ghost 2026");
    expect(await withWindowLock("t", async () => "ok", 1, p)).toBe("ok");
    mkdirSync(p); writeFileSync(join(p, "owner"), `${process.ppid} other 2026`);
    await expect(withWindowLock("t", async () => "x", 1, p)).rejects.toThrow(/busy/);
  });
});
