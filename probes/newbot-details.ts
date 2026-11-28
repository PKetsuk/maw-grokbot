import { Cdp } from "/opt/Code/github.com/nat-build-with-oracle/maw-grokbot/lib/cdp";
const cdp = await Cdp.connect();
const xy = await cdp.ev<{ x?: number; y?: number }>(`(() => {
  const b = [...document.querySelectorAll("button")].find(x => x.getAttribute("aria-label") === "View conversation details");
  if (!b) return {};
  const r = b.getBoundingClientRect();
  return { x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2) };
})()`);
if (typeof xy.x === "number") {
  await cdp.clickAt(xy.x, xy.y!);
  await new Promise(r => setTimeout(r, 1500));
  const dump = await cdp.ev<string>(`(() => {
    const fields = [...document.querySelectorAll("input, textarea, [contenteditable=true]")].filter(e => e.getBoundingClientRect().width > 0)
      .map(e => { const r = e.getBoundingClientRect();
        return { tag: e.tagName, ph: e.getAttribute("placeholder"), label: e.getAttribute("aria-label"),
                 val: (e.value || e.textContent || "").slice(0, 40), at: [Math.round(r.x), Math.round(r.y), Math.round(r.width)] }; });
    const btns = [...document.querySelectorAll("button")].filter(b => {
      const r = b.getBoundingClientRect();
      const t = (b.getAttribute("aria-label") || b.textContent || "").trim();
      return r.width > 0 && t && /edit|save|instruction|detail|close|cancel|update/i.test(t);
    }).map(b => { const r = b.getBoundingClientRect(); return { t: (b.getAttribute("aria-label") || b.textContent || "").trim().slice(0, 40), at: [Math.round(r.x), Math.round(r.y)] }; });
    return JSON.stringify({ fields, btns }, null, 1);
  })()`);
  console.log(dump);
  await cdp.ev(`(() => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); return 1; })()`);
} else console.log("no details button");
cdp.close();
