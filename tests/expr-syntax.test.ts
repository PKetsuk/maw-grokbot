import { expect, test } from "bun:test";
import * as dom from "../lib/dom";

// Every page-side expression must COMPILE: they are strings, so a stray "\n" inside the
// template (2026-12-01: a comment in sendExpr) breaks the page script while string tests pass.
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
const compiles = (src: string) => { new AsyncFunction(`return ${src};`); };

// only page EXPRESSIONS (exports named …Expr); MODAL_SEL and friends are CSS selectors, not JS
const exprs = Object.entries(dom).filter(([k]) => /Expr$/.test(k));

test("static expressions compile", () => {
  const statics = exprs.filter(([, v]) => typeof v === "string");
  expect(statics.length).toBeGreaterThan(3);
  for (const [k, v] of statics) expect(() => compiles(v as string), k).not.toThrow();
});

test("expression builders compile, with awkward input", () => {
  const inputs = ["pong", "line one\nline two", 'quote " and back`tick', "ไทย\n\nข้อความ"];
  for (const [k, v] of exprs)
    if (typeof v === "function")
      for (const s of inputs) expect(() => compiles((v as (x: string) => string)(s)), `${k}(${JSON.stringify(s)})`).not.toThrow();
});
