import { Cdp } from "/opt/Code/github.com/nat-build-with-oracle/maw-grokbot/lib/cdp";
const cdp = await Cdp.connect();
await cdp.clickAt(140, 149);
await new Promise(r => setTimeout(r, 1500));
const form = await cdp.ev<string>(`(() => {
  const dialog = document.querySelector('[role="dialog"]') || document.body;
  const inputs = [...dialog.querySelectorAll("input, textarea, [contenteditable=true]")].map(e => ({
    tag: e.tagName, type: e.getAttribute("type"), ph: e.getAttribute("placeholder"),
    label: e.getAttribute("aria-label"), id: e.id, name: e.getAttribute("name"),
    cls: (e.className.toString().match(/sand-[a-z-]+/g) || []).slice(0,2).join(".")
  }));
  const buttons = [...dialog.querySelectorAll("button")].map(b => b.getAttribute("aria-label") || b.textContent.trim().slice(0,25)).filter(Boolean).slice(0, 15);
  const texts = [...dialog.querySelectorAll("label, h1, h2, h3, [class*=label]")].map(e => e.textContent.trim()).filter(t => t.length > 1 && t.length < 60).slice(0, 12);
  return JSON.stringify({ inputs, buttons, texts }, null, 1);
})()`);
console.log(form);
// leave form open briefly? No — close it read-only: press Escape
await cdp.ev(`(() => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); return 1; })()`);
cdp.close();
