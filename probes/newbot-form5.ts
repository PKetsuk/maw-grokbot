import { Cdp } from "/opt/Code/github.com/nat-build-with-oracle/maw-grokbot/lib/cdp";
const cdp = await Cdp.connect();
await cdp.clickAt(246, 30); // header New Bot
await new Promise(r => setTimeout(r, 1500));
const dump = await cdp.ev<string>(`(() => {
  const rect = el => { const r = el.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; };
  const fields = [...document.querySelectorAll("input, textarea, [contenteditable=true]")].filter(e => e.getBoundingClientRect().width > 0)
    .map(e => ({ tag: e.tagName, ph: e.getAttribute("placeholder"), label: e.getAttribute("aria-label"), at: rect(e) }));
  const btns = [...document.querySelectorAll("button")].filter(b => b.getBoundingClientRect().width > 0 && !b.closest("[data-agent-id]"))
    .map(b => ({ t: (b.getAttribute("aria-label") || b.textContent || "").trim().slice(0, 40), at: rect(b), d: b.disabled }));
  const containers = [...document.querySelectorAll("[class*=drawer], [class*=sheet], [class*=modal], [role=dialog]")].filter(e => e.getBoundingClientRect().width > 0)
    .map(e => ({ cls: (e.className.toString().match(/sand-[a-z0-9-]+/g) || []).slice(0, 3).join("."), at: rect(e) }));
  return JSON.stringify({ fields, btns, containers }, null, 1);
})()`);
console.log(dump);
await cdp.ev(`(() => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); return 1; })()`);
cdp.close();
