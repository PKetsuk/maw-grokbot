/** maw grokbot tui — the pure half of the TUI: key decoding, widths, frame. */
import { describe, expect, test } from "bun:test";
import { KeyParser, clusters, pad, stringWidth, truncate, wrap } from "../lib/tui";
import { handleKey, newState, paneWidths, view, type State } from "../commands/tui";

const strip = (s: string) => s.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "");

function loaded(): State {
  const s = newState();
  s.agents = [{ name: "Relic5", active: true }, { name: "Grok Bot", active: false }, { name: "ThaiFi Image Bot", active: false }];
  s.active = "Relic5";
  s.msgs = [
    { you: false, text: "Round trip OK, got test 120." },
    { you: true, text: "กำลังพิมพ์ภาษาไทย 👨‍👩‍👧 แล้วดูว่าตัดบรรทัดถูกไหมเมื่อข้อความยาวมาก ๆ และมีคำที่ยาวติดกันโดยไม่มีช่องว่างเลย" },
    { you: false, text: "line one\nline two" },
  ];
  s.page = 10;
  return s;
}

describe("width", () => {
  test("cells per grapheme: marks are zero, CJK/emoji clusters are two", () => {
    expect(stringWidth("abc")).toBe(3);
    expect(stringWidth("กำลัง")).toBe(4);
    expect(stringWidth("日本語")).toBe(6);
    expect(stringWidth("👨‍👩‍👧")).toBe(2);
    expect(stringWidth("🇹🇭")).toBe(2);
    expect(stringWidth("")).toBe(0);
  });
  test("pad fills to the width, never past it", () => {
    expect(stringWidth(pad("กำ", 5))).toBe(5);
    expect(pad("abc", 2)).toBe("abc");
  });
  test("truncate cuts on a cluster boundary and marks the cut", () => {
    expect(truncate("abcdef", 4)).toBe("abc…");
    expect(truncate("กำลัง", 3)).toBe("กำ…"); // กำ is one cluster of two cells
    expect(truncate("กำลัง", 4)).toBe("กำลัง");
    expect(truncate("กำลังพิมพ์", 2)).toBe("…"); // a two-cell cluster does not fit beside the ellipsis
    expect(truncate("abcdef", 10)).toBe("abcdef");
  });
});

describe("wrap", () => {
  test("breaks at the last space that fits", () => {
    expect(wrap("hello world", 5)).toEqual(["hello", "world"]);
    expect(wrap("hello world", 8)).toEqual(["hello", "world"]);
    expect(wrap("a b c", 10)).toEqual(["a b c"]);
  });
  test("newlines start lines, long words break between clusters", () => {
    expect(wrap("ab\ncd", 10)).toEqual(["ab", "cd"]);
    expect(wrap("abcdefgh", 3)).toEqual(["abc", "def", "gh"]);
  });
  test("every line fits a Thai sentence at any width", () => {
    const text = "กำลังพิมพ์ภาษาไทยแล้วดูว่าตัดบรรทัดถูกไหม";
    // a single cluster may itself be two cells (กำ): only such lines may exceed the width
    for (let w = 1; w < 12; w++) for (const line of wrap(text, w)) expect(stringWidth(line) <= w || clusters(line).length === 1).toBe(true);
    expect(wrap(text, 40).join("")).toBe(text);
  });
});

describe("KeyParser", () => {
  const kinds = (keys: { kind: string }[]) => keys.map((k) => k.kind);
  test("CSI keys", () => {
    const p = new KeyParser();
    expect(kinds(p.push("\x1b[A\x1b[B\x1b[5~\x1b[3~"))).toEqual(["up", "down", "pageUp", "delete"]);
    expect(kinds(p.push("\x1b[1;5D\x1b[H\x1b[F"))).toEqual(["left", "home", "end"]);
  });
  test("control keys and text", () => {
    const p = new KeyParser();
    expect(kinds(p.push("\x7f\r\t\x1b"))).toEqual(["backspace", "enter", "tab", "esc"]);
    expect(p.push("\x03")).toEqual([{ kind: "ctrl", ch: "c" }]);
    expect(p.push("ไปab")).toEqual([{ kind: "print", text: "ไปab" }]);
  });
  test("a sequence split across reads is completed by the next read", () => {
    const p = new KeyParser();
    expect(p.push("\x1b[2")).toEqual([]);
    expect(kinds(p.push("00~ab"))).toEqual([]);
    expect(p.push("\x1b[20")).toEqual([]); // the end marker itself split
    expect(p.push("1~x")).toEqual([{ kind: "paste", text: "ab" }, { kind: "print", text: "x" }]);
  });
});

describe("handleKey", () => {
  test("typing then enter yields a send and clears the composer", () => {
    const s = newState();
    s.focus = "input";
    handleKey(s, { kind: "print", text: "สวัสดี" }, () => {});
    handleKey(s, { kind: "print", text: " world" }, () => {});
    expect(s.input).toBe("สวัสดี world");
    expect(handleKey(s, { kind: "enter" }, () => {})).toEqual({ kind: "send", text: "สวัสดี world" });
    expect(s.input).toBe("");
    expect(handleKey(s, { kind: "enter" }, () => {})).toBeNull();
  });
  test("pasted newlines become spaces; backspace removes one cluster", () => {
    const s = newState();
    s.focus = "input";
    handleKey(s, { kind: "paste", text: "a\nb\r\nc\t" }, () => {});
    expect(s.input).toBe("a b c ");
    handleKey(s, { kind: "print", text: "ลัก" }, () => {});
    handleKey(s, { kind: "backspace" }, () => {});
    expect(s.input).toBe("a b c ลั");
  });
  test("focus, quit and agent cursor", () => {
    const s = loaded();
    expect(handleKey(s, { kind: "tab" }, () => {})).toBeNull();
    expect(s.focus).toBe("input");
    expect(handleKey(s, { kind: "esc" }, () => {})).toBeNull();
    expect(s.focus).toBe("agents");
    handleKey(s, { kind: "down" }, () => {});
    handleKey(s, { kind: "down" }, () => {});
    handleKey(s, { kind: "down" }, () => {});
    expect(s.cursor).toBe(2);
    expect(handleKey(s, { kind: "enter" }, () => {})).toEqual({ kind: "open", name: "ThaiFi Image Bot" });
    expect(handleKey(s, { kind: "print", text: "q" }, () => {})).toEqual({ kind: "quit" });
    expect(handleKey(newState(), { kind: "ctrl", ch: "c" }, () => {})).toEqual({ kind: "quit" });
  });
  test("scrolling back drops follow and scrolling on restores it", () => {
    const s = loaded();
    s.focus = "input";
    const scroll = (delta: number) => {
      const n = s.msgs.length;
      let end = s.follow ? n : s.anchor;
      for (let moved = 0; moved < Math.abs(delta) && (delta < 0 ? end > 0 : end < n); moved++) end += delta < 0 ? -1 : 1;
      s.anchor = end;
      s.follow = end >= n;
    };
    handleKey(s, { kind: "pageUp" }, scroll);
    expect(s.follow).toBe(false);
    expect(s.anchor).toBe(0);
    handleKey(s, { kind: "pageDown" }, scroll);
    expect(s.follow).toBe(true);
  });
});

describe("view", () => {
  const sizes: [number, number][] = [[80, 24], [120, 40], [40, 8], [60, 10], [200, 6], [30, 5]];
  test("every frame is rows lines of exactly cols cells", () => {
    for (const focus of ["agents", "input"] as const) {
      for (const [cols, rows] of sizes) {
        const s = loaded();
        s.focus = focus;
        s.input = "กำลังพิมพ์ " + "x".repeat(300);
        s.pos = clusters(s.input).length; // cursor at the end: the composer window scrolls
        const lines = view(s, cols, rows);
        expect(lines.length).toBe(rows);
        for (const line of lines) expect(stringWidth(strip(line))).toBe(cols);
      }
    }
  });
  test("content lands in the frame", () => {
    const s = loaded();
    s.focus = "input";
    const lines = view(s, 80, 24).map(strip);
    expect(lines[0]).toMatch(/Agents.*Relic5/);
    expect(lines.join("\n")).toMatch(/you กำลังพิมพ์/);
    expect(lines.join("\n")).toMatch(/^│.*│bot line one +│$/m);
    expect(lines.join("\n")).toMatch(/^│.*│ {4}line two +│$/m);
    expect(lines.at(-2)).toMatch(/^│› /);
  });
  test("too small a terminal says so instead of drawing a broken frame", () => {
    const lines = view(loaded(), 30, 5).map(strip);
    expect(lines.length).toBe(5);
    expect(lines[0]).toContain("terminal too small");
  });
  test("pane widths add up with the three border columns", () => {
    for (const cols of [40, 59, 60, 80, 300]) {
      const { left, right } = paneWidths(cols);
      expect(left + right + 3).toBe(cols);
    }
  });
});
