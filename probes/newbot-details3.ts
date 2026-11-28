import { Cdp } from "/opt/Code/github.com/nat-build-with-oracle/maw-grokbot/lib/cdp";
const cdp = await Cdp.connect();
const esc = async () => {
  await cdp.call("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
  await cdp.call("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
};
// panel may have closed after esc in last run — reopen if needed
const open = await cdp.ev<boolean>(`(() => [...document.querySelectorAll("input")].some(e => e.getAttribute("aria-label") === "Bot name" && e.getBoundingClientRect().x > 780))()`);
if (!open) {
  const xy = await cdp.ev<{ x?: number; y?: number }>(`(() => {
    const b = [...document.querySelectorAll("button")].find(x => x.getAttribute("aria-label") === "View conversation details");
    if (!b) return {};
    const r = b.getBoundingClientRect();
    return { x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2) };
  })()`);
  await cdp.clickAt(xy.x!, xy.y!);
  await new Promise(r => setTimeout(r, 1200));
}
// scroll the right panel to its bottom
await cdp.ev(`(() => {
  const els = [...document.querySelectorAll("div")].filter(d => {
    const r = d.getBoundingClientRect();
    return r.x > 780 && r.width > 150 && d.scrollHeight > d.clientHeight + 40;
  });
  if (els.length) { els[0].scrollTop = els[0].scrollHeight; return "scrolled " + els.length; }
  return "no scroll container";
})()`);
await new Promise(r => setTimeout(r, 500));
const dump = await cdp.ev<string>(`(() => {
  const fields = [...document.querySelectorAll("input, textarea, [contenteditable=true]")].filter(e => {
    const r = e.getBoundingClientRect(); return r.width > 5 && r.x > 780 && r.height > 0;
  }).map(e => { const r = e.getBoundingClientRect();
    return { tag: e.tagName, ph: e.getAttribute("placeholder"), label: e.getAttribute("aria-label"), at: [Math.round(r.x), Math.round(r.y)] }; });
  const btns = [...document.querySelectorAll("button")].filter(b => {
    const r = b.getBoundingClientRect(); return r.x > 780 && r.width > 0 && r.y > 500;
  }).map(b => { const r = b.getBoundingClientRect();
    return { t: (b.getAttribute("aria-label") || b.textContent || "").trim().slice(0, 45), at: [Math.round(r.x), Math.round(r.y)] }; }).filter(b => b.t);
  return JSON.stringify({ fields, btns }, null, 1);
})()`);
console.log(dump);
await esc();
cdp.close();
