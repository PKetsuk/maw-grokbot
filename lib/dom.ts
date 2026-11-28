/**
 * Page-side DOM expressions, kept in one place so a Grok Bot update only
 * touches this file. Selectors verified against Grok Bot 1.3.0 (Electron
 * 43.8.9) on 2026-11-28.
 *
 *   composer   div.tiptap.ProseMirror.sand-prompt-field (contenteditable)
 *   send       button[aria-label="Send message"]
 *   transcript .sand-virtual-transcript__row.sand-transcript-row
 *   text       .sand-message-prose
 *   sidebar    aside/nav buttons whose text ends with "Bot"
 */

const COMPOSER = ".ProseMirror.sand-prompt-field";
const SEND_BTN = 'button[aria-label="Send message"]';
const ROW = ".sand-transcript-row";

/** active agent name from the chat header */
export const activeAgentExpr = `(() => {
  for (const sel of ['[class*="agentName"]', 'h1', 'h2', '[class*="title"]']) {
    for (const el of document.querySelectorAll(sel)) {
      const t = el.textContent.trim();
      if (t && t.length <= 80 && !/grok bot/i.test(t)) return t;
    }
  }
  return null;
})()`;

/** sidebar agent buttons, active one marked (listbox of role=option buttons) */
export const agentsExpr = `(() => {
  const seen = new Map();
  for (const b of document.querySelectorAll('[role="listbox"] [role="option"]')) {
    const txt = b.textContent.trim();
    if (!txt.endsWith("Bot") || txt.length > 60) continue;
    const name = txt.slice(0, -3);
    const active = b.getAttribute("aria-selected") === "true";
    if (!seen.has(name)) seen.set(name, active);
  }
  return [...seen].map(([name, active]) => ({ name, active }));
})()`;

/** click the sidebar row of `name` (prefix match); returns true when clicked */
export const openExpr = (name: string) => `(() => {
  const want = ${JSON.stringify(name.toLowerCase())};
  const rows = [...document.querySelectorAll('[role="listbox"] [role="option"]')]
    .filter(b => b.textContent.trim().endsWith("Bot"));
  const row = rows.find(b => b.textContent.trim().slice(0, -3).toLowerCase().startsWith(want));
  if (!row) return { clicked: false, known: [...new Set(rows.map(b => b.textContent.trim().slice(0, -3)))] };
  row.click();
  return { clicked: true };
})()`;
/** compose + send one message; returns what happened */
export const sendExpr = (text: string) => `(async () => {
  const ed = document.querySelector(${JSON.stringify(COMPOSER)});
  if (!ed) return { sent: false, reason: "composer not found" };
  ed.focus();
  document.execCommand("insertText", false, ${JSON.stringify(text)});
  // the send button renders a React tick after the input event — wait for it
  const btn = await new Promise((resolve) => {
    const t0 = Date.now();
    const look = () => {
      const b = document.querySelector(${JSON.stringify(SEND_BTN)});
      if (b) return resolve(b);
      if (Date.now() - t0 > 3000) return resolve(null);
      setTimeout(look, 100);
    };
    look();
  });
  if (!btn) return { sent: false, reason: "send button not found (text left as draft)" };
  if (btn.disabled || btn.getAttribute("aria-disabled") === "true")
    return { sent: false, reason: "send button disabled (text left as draft)" };
  btn.click();
  await new Promise((r) => setTimeout(r, 150));
  return { sent: ed.textContent.trim() === "" };
})()`;

export interface TranscriptRow { you: boolean; text: string }

/** read the transcript rows (oldest → newest), user rows marked */
export const readExpr = `(() => {
  return [...document.querySelectorAll(${JSON.stringify(ROW)})].map(r => {
    const you = [...r.querySelectorAll("*")].some(el => el.children.length === 0 && el.textContent.trim() === "You");
    const prose = r.querySelector(".sand-message-prose");
    if (!prose && !you) return null; // date separators, headers, load-more rows
    const text = (prose ?? r).textContent.trim();
    if (!text || /^(today|yesterday)\\b.*\\d{1,2}:\\d{2}\\s*(am|pm)?$/i.test(text)) return null;
    return { you, text };
  }).filter(r => r !== null);
})()`;

/** composer draft text (empty string when clean) */
export const draftExpr = `(() => {
  const ed = document.querySelector(${JSON.stringify(COMPOSER)});
  return ed ? ed.textContent.trim() : null;
})()`;
