import { Cdp } from "/opt/Code/github.com/nat-build-with-oracle/maw-grokbot/lib/cdp";
const cdp = await Cdp.connect();
const esc = async () => {
  await cdp.call("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
  await cdp.call("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
};
const xy = await cdp.ev<{ x?: number; y?: number }>(`(() => {
  const b = [...document.querySelectorAll("button")].find(x => x.getAttribute("aria-label") === "View conversation details");
  if (!b) return {};
  const r = b.getBoundingClientRect();
  return { x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2) };
})()`);
await cdp.clickAt(xy.x!, xy.y!);
await new Promise(r => setTimeout(r, 1200));
const scroll = await cdp.ev<string>(`(() => {
  const cands = [...document.querySelectorAll("div")].filter(d => {
    const r = d.getBoundingClientRect();
    return r.x > 780 && r.width > 150 && r.height > 300 && d.scrollHeight > d.clientHeight + 20 && getComputedStyle(d).overflowY !== "visible";
  }).map(d => ({ cls: d.className.toString().slice(0, 40), sh: d.scrollHeight, ch: d.clientHeight }));
  if (cands.length) {
    const d = [...document.querySelectorAll("div")].filter(x => {
      const r = x.getBoundingClientRect();
      return r.x > 780 && r.width > 150 && r.height > 300 && x.scrollHeight > x.clientHeight + 20 && getComputedStyle(x).overflowY !== "visible";
    })[0];
    d.scrollTop = d.scrollHeight;
    return "scrolled: " + JSON.stringify(cands[0]);
  }
  return "no scroll container; panel fits";
})()`);
console.log(scroll);
await new Promise(r => setTimeout(r, 500));
const texts = await cdp.ev<string>(`(() => {
  const out = [];
  for (const e of document.querySelectorAll("*")) {
    const r = e.getBoundingClientRect();
    if (r.x < 782 || r.width === 0 || e.children.length > 0) continue;
    const t = e.textContent.trim();
    if (t && t.length > 1 && t.length < 70) out.push(Math.round(r.y) + " " + t);
  }
  return [...new Set(out)].sort((a, b) => parseInt(a) - parseInt(b)).join("\\n");
})()`);
console.log(texts);
await esc();
cdp.close();
