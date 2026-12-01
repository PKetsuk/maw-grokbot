import { describe, expect, test } from "bun:test";
import { flagValue, oracleName, positionals } from "../lib/names";

describe("oracleName", () => {
  test("appends Oracle", () => expect(oracleName("Pulse")).toBe("Pulse Oracle"));
  test("keeps an existing Oracle suffix, fixes its case", () => {
    expect(oracleName("Athena Oracle")).toBe("Athena Oracle");
    expect(oracleName("homekeeper oracle")).toBe("homekeeper Oracle");
  });
  test("trims and collapses spaces", () => expect(oracleName("  Laris   Labs ")).toBe("Laris Labs Oracle"));
  test("does not treat a word ending in -oracle as the suffix", () => expect(oracleName("Pythoracle")).toBe("Pythoracle Oracle"));
});

describe("positionals / flagValue", () => {
  const args = ["new", "Pulse", "--oracle", "--soul-file", "/tmp/p.txt"];
  test("skips flags and value-flag values", () => expect(positionals(args, ["--soul", "--soul-file"])).toEqual(["Pulse"]));
  test("reads a value flag", () => expect(flagValue(args, "--soul-file")).toBe("/tmp/p.txt"));
  test("missing value flag", () => expect(flagValue(args, "--soul")).toBeUndefined());
  test("rename takes two positionals", () => expect(positionals(["rename", "Pulse", "Pulse Oracle", "--oracle"], [])).toEqual(["Pulse", "Pulse Oracle"]));
});
