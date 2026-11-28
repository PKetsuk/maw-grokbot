// Send one chat message in Grok Bot via CDP: compose in ProseMirror, click send, capture reply.
import fs from "node:fs";
const WS = "ws://127.0.0.1:9222/devtools/page/DE67D73D7E03CE341AD67039EA71305B";
const ws = new WebSocket(WS);
let id = 0; const pending = new Map();
const call = (method, params = {}) => new Promise((res, rej) => {
  const i = ++id; pending.set(i, { res, rej });
  ws.send(JSON.stringify({ id: i, method, params }));
});
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) { const p = pending.get(d.id); pending.delete(d.id); d.error ? p.rej(new Error(JSON.stringify(d.error))) : p.res(d.result); }
};
const ev = async (expression) => (await call("Runtime.evaluate", { expression, returnByValue: true })).result.value;
const shot = async (name) => {
  const s = await call("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(`/tmp/grokbot-${name}.png`, Buffer.from(s.data, "base64"));
};

ws.onopen = async () => {
  try {
    await call("Runtime.enable"); await call("Page.enable");
    const MSG = "hello from the CLI — sent via CDP from the terminal, 2026-11-28 (one-time test, ignore)";
    // 1. compose
    const composed = await ev(`(() => {
      const ed = document.querySelector('.ProseMirror.sand-prompt-field');
      if (!ed) return 'no-editor';
      ed.focus();
      document.execCommand('insertText', false, ${JSON.stringify(MSG)});
      return ed.textContent.slice(0, 60);
    })()`);
    console.log("composed:", composed);
    // 2. find send control now that text exists
    const cands = await ev(`(() => {
      const norm = s => (s || '').toLowerCase();
      const out = [];
      for (const b of document.querySelectorAll('button,[role="button"]')) {
        const label = b.getAttribute('aria-label') || b.getAttribute('title') || '';
        const svg = b.querySelector('svg') ? (b.querySelector('svg').getAttribute('class')||'') : '';
        const r = b.getBoundingClientRect();
        const near = r.top > innerHeight - 220;
        if (near || /send|submit|发送/.test(norm(label)))
          out.push({ label, svg: svg.slice(0,50), disabled: b.disabled || b.getAttribute('aria-disabled')==='true',
                     near, w: Math.round(r.width), h: Math.round(r.height) });
      }
      return JSON.stringify(out);
    })()`);
    console.log("candidates:", cands);
    await shot("composed");
    // 3. click best send candidate
    const clicked = await ev(`(() => {
      const norm = s => (s || '').toLowerCase();
      const all = [...document.querySelectorAll('button,[role="button"]')];
      let send = all.find(b => /send|发送/.test(norm(b.getAttribute('aria-label')||'') + norm(b.getAttribute('title')||'')));
      if (!send) {
        const r = document.querySelector('.ProseMirror.sand-prompt-field')?.getBoundingClientRect();
        send = all.filter(b => { const q = b.getBoundingClientRect();
          return r && q.top > r.top - 80 && !b.disabled && b.getAttribute('aria-disabled') !== 'true'; }).pop();
      }
      if (!send) return 'no-send-button';
      send.click();
      return 'clicked:' + (send.getAttribute('aria-label') || send.getAttribute('title') || send.className.toString().slice(0,40));
    })()`);
    console.log("send:", clicked);
    await new Promise(r => setTimeout(r, 3000));
    await shot("sent");
    // 4. poll for reply
    let reply = "";
    for (let i = 0; i < 10; i++) {
      await new Promise(r => setTimeout(r, 6000));
      reply = await ev(`(() => {
        const ed = document.querySelector('.ProseMirror.sand-prompt-field');
        const stillDraft = ed && ed.textContent.trim().length > 0;
        const nodes = [...document.querySelectorAll('[class*="message"], [class*="bubble"], [data-role]')];
        const last = nodes[nodes.length - 1];
        return JSON.stringify({ stillDraft, lastText: (document.body.innerText.match(/(.|\\n)*$/)||[''])[0].slice(-400) });
      })()`);
      const p = JSON.parse(reply);
      console.log(`poll ${i}: stillDraft=${p.stillDraft} tail=${p.lastText.slice(-160).replace(/\\n/g, ' | ')}`);
      if (p.stillDraft === false) break;
    }
    await shot("after");
  } catch (e) { console.error("ERR", e.message); await shot("error"); }
  ws.close(); process.exit(0);
};
