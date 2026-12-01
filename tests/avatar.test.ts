import { expect, test } from "bun:test";
import { COLORS, SHAPES, pickColor, pickShape } from "../commands/avatar";

test("shapes and colours match the app's avatar editor", () => {
  expect(SHAPES).toHaveLength(13);
  expect(COLORS).toContain("Violet");
});
test("pickShape is case-insensitive and rejects unknown", () => {
  expect(pickShape("Heart")).toBe("heart");
  expect(pickShape("triangle")).toBeUndefined();
});
test("pickColor returns the app's capitalised label", () => {
  expect(pickColor("violet")).toBe("Violet");
  expect(pickColor("purple")).toBeUndefined();
});
