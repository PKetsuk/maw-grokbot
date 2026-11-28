import { Cdp } from "/opt/Code/github.com/nat-build-with-oracle/maw-grokbot/lib/cdp";
import { rowCenterExpr, readExpr } from "/opt/Code/github.com/nat-build-with-oracle/maw-grokbot/lib/dom";
import fs from "node:fs";
const cdp = await Cdp.connect();
const r = await cdp.ev<{ found?: boolean; x?: number; y?: number }>(rowCenterExpr("test"));
if (r.found && typeof r.x === "number" && typeof r.y === "number") await cdp.clickAt(r.x, r.y);
await new Promise(res => setTimeout(res, 1500));
fs.writeFileSync("/tmp/grokbot-open-test.png", Buffer.from(await cdp.shot(), "base64"));
const headers = await cdp.ev<string>(`(() => {
  const panel = [...document.querySelectorAll("button")].find(b => (b.getAttribute("aria-label")||"") === "View conversation details");
  let scope = panel ? panel.closest("div") : document.body;
  for (let i = 0; i < 4 && scope && scope.parentElement; i++) {
    const t = [...scope.querySelectorAll("h1,h2,h3,[class*=title],[class*=name]")].map(e => e.textContent.trim()).filter(Boolean).slice(0,3);
    if (t.length) return JSON.stringify({ level: i, texts: t });
    scope = scope.parentElement;
  }
  return "[]";
})()`);
console.log("panel headers:", headers);
const t = await cdp.ev<{ you: boolean; text: string }[]>(readExpr);
console.log("transcript rows:", t.length, "tail:", JSON.stringify(t.slice(-1)).slice(0, 120));
cdp.close();
