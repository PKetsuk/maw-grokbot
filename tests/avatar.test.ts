import { expect, test } from "bun:test";
import { COLORS, SHAPES, isPhoto, pickColor, pickShape } from "../commands/avatar";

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

test("isPhoto tells an uploaded photo from a character SVG", () => {
  expect(isPhoto("sand-avatar://photo/345b57f373b8")).toBe(true);
  expect(isPhoto("data:image/svg+xml,%3Csvg")).toBe(false);
  expect(isPhoto(null)).toBe(false);
});
