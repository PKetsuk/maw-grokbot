import { Cdp } from "/opt/Code/github.com/nat-build-with-oracle/maw-grokbot/lib/cdp";
const cdp = await Cdp.connect();
await cdp.clickAt(246, 30);
await new Promise(r => setTimeout(r, 1500));
const dump = await cdp.ev<string>(`(() => {
  // the dialog container found before: [class*=modal]/[role=dialog] at (313,162,440,578)
  let dialog = document.querySelector("[role=dialog]");
  if (!dialog) {
    const name = document.querySelector('input[placeholder="Name your Bot"], input[placeholder="Name"]');
    if (name) { dialog = name; for (let i = 0; i < 10 && dialog.parentElement; i++) dialog = dialog.parentElement; }
  }
  if (!dialog) return "NO DIALOG";
  const texts = [...dialog.querySelectorAll("h1,h2,h3,h4,label,span,p")].map(e => e.textContent.trim())
    .filter(t => t && t.length > 1 && t.length < 50);
  const seen = [...new Set(texts)];
  const clickable = [...dialog.querySelectorAll("button, [role=combobox], select")].map(b => {
    const r = b.getBoundingClientRect();
    return { t: (b.getAttribute("aria-label") || b.getAttribute("role") || b.textContent || "").trim().slice(0, 40), y: Math.round(r.y) };
  }).filter(b => b.t && !/character (shape|color)/.test(b.t));
  return JSON.stringify({ seen, clickable }, null, 1);
})()`);
console.log(dump);
await cdp.ev(`(() => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); return 1; })()`);
cdp.close();
