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
if (typeof xy.x !== "number") { console.log("no details button"); cdp.close(); throw new Error("stop"); }
await cdp.clickAt(xy.x, xy.y!);
await new Promise(r => setTimeout(r, 1500));
const dump = await cdp.ev<string>(`(() => {
  const panelFields = [...document.querySelectorAll("input, textarea, [contenteditable=true]")].filter(e => {
    const r = e.getBoundingClientRect(); return r.width > 5 && r.x > 780;
  }).map(e => { const r = e.getBoundingClientRect();
    return { tag: e.tagName, ph: e.getAttribute("placeholder"), label: e.getAttribute("aria-label"),
             val: (e.value || e.textContent || "").slice(0, 50), at: [Math.round(r.x), Math.round(r.y), Math.round(r.width)] }; });
  const panelTexts = [...document.querySelectorAll("h1,h2,h3,label,span,p")].filter(e => {
    const r = e.getBoundingClientRect(); return r.x > 780 && r.width > 0;
  }).map(e => e.textContent.trim()).filter(t => t && t.length > 2 && t.length < 60);
  const panelBtns = [...document.querySelectorAll("button")].filter(b => {
    const r = b.getBoundingClientRect(); return r.x > 780 && r.width > 0;
  }).map(b => { const r = b.getBoundingClientRect();
    return { t: (b.getAttribute("aria-label") || b.textContent || "").trim().slice(0, 40), at: [Math.round(r.x), Math.round(r.y)] }; }).filter(b => b.t);
  return JSON.stringify({ panelFields, panelTexts: [...new Set(panelTexts)].slice(0, 20), panelBtns }, null, 1);
})()`);
console.log(dump);
await esc();
cdp.close();
