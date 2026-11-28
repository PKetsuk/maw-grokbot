import { Cdp } from "/opt/Code/github.com/nat-build-with-oracle/maw-grokbot/lib/cdp";
const cdp = await Cdp.connect();
await cdp.clickAt(246, 30); // header New Bot
await new Promise(r => setTimeout(r, 1200));
// click the name input, select all, type
const at = await cdp.ev<{ x?: number; y?: number }>(`(() => {
  const i = document.querySelector('[role="dialog"] input[placeholder="Name your Bot"], [role="dialog"] input[placeholder="Name"]');
  if (!i) return {};
  const r = i.getBoundingClientRect();
  return { x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2) };
})()`);
if (typeof at.x !== "number") { console.log("no dialog"); cdp.close(); throw new Error("stop"); }
await cdp.clickAt(at.x!, at.y!);
await new Promise(r => setTimeout(r, 300));
await cdp.call("Input.dispatchKeyEvent", { type: "keyDown", modifiers: 2, key: "a", code: "KeyA", windowsVirtualKeyCode: 65 });
await cdp.call("Input.dispatchKeyEvent", { type: "keyUp", modifiers: 2, key: "a", code: "KeyA", windowsVirtualKeyCode: 65 });
await cdp.call("Input.insertText", { text: "probe-xyz" });
await new Promise(r => setTimeout(r, 800));
const dump = await cdp.ev<string>(`(() => {
  const d = document.querySelector("[role=dialog]");
  if (!d) return "dialog gone";
  const fields = [...d.querySelectorAll("input, textarea, [contenteditable=true]")].map(e => {
    const r = e.getBoundingClientRect();
    return { tag: e.tagName, ph: e.getAttribute("placeholder"), label: e.getAttribute("aria-label"),
             val: (e.value || e.textContent || "").slice(0, 30), at: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)] };
  }).filter(f => f.at[2] > 5);
  const create = [...d.querySelectorAll("button")].find(b => /^create$/i.test(b.textContent.trim()));
  const cr = create ? create.getBoundingClientRect() : null;
  return JSON.stringify({ fields, createDisabled: create ? create.disabled : null,
    createAt: cr ? [Math.round(cr.x + cr.width/2), Math.round(cr.y + cr.height/2)] : null }, null, 1);
})()`);
console.log(dump);
// cancel: trusted click on Cancel
const cancel = await cdp.ev<{ x?: number; y?: number }>(`(() => {
  const b = [...document.querySelectorAll("[role=dialog] button")].find(x => /^cancel$/i.test(x.textContent.trim()));
  if (!b) return {};
  const r = b.getBoundingClientRect();
  return { x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2) };
})()`);
if (typeof cancel.x === "number") await cdp.clickAt(cancel.x!, cancel.y!);
await new Promise(r => setTimeout(r, 600));
console.log("dialog still open:", await cdp.ev<boolean>(`(() => !!document.querySelector("[role=dialog]"))()`));
cdp.close();
