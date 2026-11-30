import { describe, expect, test } from "bun:test";
import { proseToMd, type ProseNode } from "../lib/prose";
import { deskReadExpr } from "../lib/session";

// minimal DOM doubles: elements, text, attributes
const t = (s: string): ProseNode => ({ nodeType: 3, textContent: s, childNodes: [] });
const el = (tag: string, kids: (ProseNode | string)[] = [], attrs: Record<string, string> = {}): ProseNode => {
  const childNodes = kids.map((k) => (typeof k === "string" ? t(k) : k));
  return {
    nodeType: 1, tagName: tag, childNodes, getAttribute: (k: string) => attrs[k] ?? null,
    get textContent() { return childNodes.map((c) => c.textContent ?? "").join(""); },
  };
};
const root = (...kids: (ProseNode | string)[]) => el("DIV", kids);

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { md } = require("../desk/web/md.js") as { md: (s: string) => string };

describe("proseToMd keeps list structure", () => {
  test("ordered list keeps its numbers (the 8 coffee tips)", () => {
    const tips = ["Start with whole beans.", "Use 1 gram per 16 of water.", "Weigh it."];
    const out = proseToMd(root(el("OL", tips.map((x) => el("LI", [x]))), el("P", ["ขอให้สนุกกับกาแฟ ☕"])));
    expect(out).toBe("1. Start with whole beans.\n2. Use 1 gram per 16 of water.\n3. Weigh it.\n\nขอให้สนุกกับกาแฟ ☕");
  });

  test("ordered list honours start", () => {
    expect(proseToMd(root(el("OL", [el("LI", ["x"]), el("LI", ["y"])], { start: "5" })))).toBe("5. x\n6. y");
  });

  test("bullets and nesting", () => {
    const out = proseToMd(root(el("UL", [
      el("LI", ["fruit", el("UL", [el("LI", ["mango"]), el("LI", ["banana"])])]),
      el("LI", ["veg"]),
    ])));
    expect(out).toBe("- fruit\n  - mango\n  - banana\n- veg");
  });

  test("paragraphs, bold, inline code, headings, fences, tables", () => {
    const out = proseToMd(root(
      el("H2", ["Plan"]),
      el("P", ["run ", el("CODE", ["relic5 --version"]), " and ", el("STRONG", ["read"]), " it"]),
      el("PRE", [el("CODE", ["a = 1\nb = 2\n"])]),
      el("TABLE", [el("TBODY", [
        el("TR", [el("TH", ["Pane"]), el("TH", ["State"])]),
        el("TR", [el("TD", ["wDW:p1"]), el("TD", ["working"])]),
      ])]),
    ));
    expect(out).toBe("# Plan\n\nrun `relic5 --version` and **read** it\n\n```\na = 1\nb = 2\n```\n\nPane\tState\nwDW:p1\tworking");
  });

  test("a list inside a wrapper div is found", () => {
    expect(proseToMd(root(el("DIV", [el("OL", [el("LI", ["one"]), el("LI", ["two"])])])))).toBe("1. one\n2. two");
  });
});

describe("desk markdown renders numbers and bullets", () => {
  test("ordered list becomes <ol> with every item", () => {
    expect(md("1. a\n2. b\n3. c")).toBe("<ol><li>a</li><li>b</li><li>c</li></ol>");
  });
  test("start number is kept", () => {
    expect(md("5. x\n6. y")).toBe('<ol start="5"><li>x</li><li>y</li></ol>');
  });
  test("bullets, with nesting inside the parent item", () => {
    expect(md("- fruit\n  - mango\n  - banana\n- veg"))
      .toBe("<ul><li>fruit<ul><li>mango</li><li>banana</li></ul></li><li>veg</li></ul>");
  });
  test("a list then a paragraph, and a partial streamed item", () => {
    expect(md("1. a\n2. b\n\nthanks")).toBe("<ol><li>a</li><li>b</li></ol><p>thanks</p>");
    expect(md("1. Start with whole be")).toBe("<ol><li>Start with whole be</li></ol>");
  });
  test("markup in items is escaped", () => {
    expect(md("1. <b>x</b>")).toBe("<ol><li>&lt;b&gt;x&lt;/b&gt;</li></ol>");
  });
});

describe("page expression", () => {
  test("ships the serializer to the page as plain JS", () => {
    expect(deskReadExpr).toContain("const toMd = ");
    expect(deskReadExpr).not.toContain(": ProseNode"); // types are gone
    // the shipped source still compiles
    expect(() => new Function(`return ${deskReadExpr}`)).not.toThrow();
  });
  test("the stringified serializer works on its own, as it does in the page", () => {
    const shipped = new Function(`return ${proseToMd.toString()}`)() as (n: ProseNode) => string;
    expect(shipped(root(el("OL", [el("LI", ["a"]), el("LI", ["b"])])))).toBe("1. a\n2. b");
  });
});
