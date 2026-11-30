/* The small markdown the desk renders: what proseToMd (lib/prose.ts) emits and
   what the app's plain text contains. Shared by the page and the tests. */
(function (root) {
  "use strict";
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

  function inline(s) {
    let out = esc(s);
    out = out.replace(/`([^`\n]+)`/g, "<code>$1</code>");
    out = out.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
    out = out.replace(/(https?:\/\/[^\s<)]+[^\s<).,;:!?])/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>');
    return out;
  }

  const ITEM = /^(\s*)([-*•]|\d+[.)])\s+(.*)/;

  /** One list starting at lines[i]; deeper-indented items nest into the previous <li>. Returns [html, next i]. */
  function list(lines, i) {
    const first = ITEM.exec(lines[i]);
    const base = first[1].length;
    const ordered = /\d/.test(first[2]);
    const start = ordered ? parseInt(first[2], 10) : 1;
    const tag = ordered ? "ol" : "ul";
    let items = "";
    while (i < lines.length) {
      const m = ITEM.exec(lines[i]);
      if (!m) break;
      const indent = m[1].length;
      if (indent < base) break;
      if (indent > base) {
        const [sub, next] = list(lines, i);
        items = items.replace(/<\/li>$/, sub + "</li>");
        i = next;
        continue;
      }
      if (/\d/.test(m[2]) !== ordered) break;
      items += `<li>${inline(m[3])}</li>`;
      i++;
    }
    return [`<${tag}${ordered && start !== 1 ? ` start="${start}"` : ""}>${items}</${tag}>`, i];
  }

  function md(src) {
    const lines = src.replace(/\r/g, "").split("\n");
    let html = "";
    let i = 0;
    const para = [];
    const flush = () => { if (para.length) { html += `<p>${para.map(inline).join("<br>")}</p>`; para.length = 0; } };
    while (i < lines.length) {
      const line = lines[i];
      if (/^\s*```/.test(line)) {
        flush();
        const code = [];
        i++;
        while (i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i++]);
        i++;
        html += `<pre><code>${esc(code.join("\n"))}</code></pre>`;
        continue;
      }
      if (!line.trim()) { flush(); i++; continue; }
      const h = /^#{1,4}\s+(.*)/.exec(line);
      if (h) { flush(); html += `<p class="h">${inline(h[1])}</p>`; i++; continue; }
      if (line.includes("\t")) { // table rows arrive tab-separated
        flush();
        const rows = [];
        while (i < lines.length && lines[i].includes("\t")) rows.push(lines[i++].split("\t"));
        html += `<table>${rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c.trim())}</td>`).join("")}</tr>`).join("")}</table>`;
        continue;
      }
      if (ITEM.test(line)) {
        flush();
        const [sub, next] = list(lines, i);
        html += sub;
        i = next;
        continue;
      }
      para.push(line);
      i++;
    }
    flush();
    return html;
  }

  const api = { esc, inline, md };
  root.deskMd = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
