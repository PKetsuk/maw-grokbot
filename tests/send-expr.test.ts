import { expect, test } from "bun:test";
import { sendExpr } from "../lib/dom";

test("a multi-line message becomes one insertText per line with paragraphs between", () => {
  const e = sendExpr("line one\nline two\n\nline four");
  expect(e).toContain(JSON.stringify(["line one", "line two", "", "line four"]));
  expect(e).toContain('document.execCommand("insertParagraph")');
});

test("a one-line message has no paragraph break", () => {
  expect(sendExpr("pong")).toContain(JSON.stringify(["pong"]));
});
