import { expect, test } from "bun:test";
import * as dom from "../lib/dom";

// Every page-side expression must COMPILE: they are strings, so a stray "\n" inside the
// template (2026-12-01: a comment in sendExpr) breaks the page script while string tests pass.
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
const compiles = (src: string) => { new AsyncFunction(`return ${src};`); };

test("static expressions compile", () => {
  for (const [k, v] of Object.entries(dom)) if (typeof v === "string") expect(() => compiles(v), k).not.toThrow();
});

test("expression builders compile, with awkward input", () => {
  const inputs = ["pong", "line one\nline two", 'quote " and back`tick', "ไทย\n\nข้อความ"];
  for (const [k, v] of Object.entries(dom))
    if (typeof v === "function")
      for (const s of inputs) expect(() => compiles((v as (x: string) => string)(s)), `${k}(${JSON.stringify(s)})`).not.toThrow();
});
