/**
 * proseToMd — turn one Grok Bot message body (.sand-message-prose) into the
 * small markdown the desk page renders. innerText drops list numbers and
 * bullets, so the structure is read from the DOM instead: ol/ul (with start
 * and nesting), p, headings, pre, inline code, bold, tables (tab-separated).
 *
 * The function runs inside the app's page: `deskReadExpr` ships it with
 * `.toString()`, so it must stay self-contained (no imports, no outer helpers)
 * and touch only the node API both a browser and the test doubles provide.
 */
export interface ProseNode {
  nodeType: number;
  tagName?: string;
  textContent: string | null;
  childNodes: ArrayLike<ProseNode>;
  getAttribute?(name: string): string | null;
}

export function proseToMd(root: ProseNode): string {
  const kids = (n: ProseNode): ProseNode[] => Array.from(n.childNodes);
  const tagOf = (n: ProseNode): string => (n.nodeType === 1 ? String(n.tagName).toUpperCase() : "");

  const inline = (n: ProseNode): string => {
    if (n.nodeType === 3) return n.textContent ?? "";
    if (n.nodeType !== 1) return "";
    const tag = tagOf(n);
    if (tag === "BR") return "\n";
    const inner = kids(n).map(inline).join("");
    if (tag === "CODE") return "`" + inner + "`";
    if (tag === "STRONG" || tag === "B") return "**" + inner + "**";
    return inner;
  };

  const list = (n: ProseNode, depth: number): string => {
    const ordered = tagOf(n) === "OL";
    const startAttr = Number(n.getAttribute ? n.getAttribute("start") : null);
    let i = Number.isInteger(startAttr) && startAttr > 0 ? startAttr : 1;
    const pad = "  ".repeat(depth);
    const lines: string[] = [];
    for (const li of kids(n)) {
      if (tagOf(li) !== "LI") continue;
      let text = "";
      const nested: string[] = [];
      for (const c of kids(li)) {
        const ct = tagOf(c);
        if (ct === "OL" || ct === "UL") nested.push(list(c, depth + 1));
        else if (ct === "P") text += (text ? " " : "") + inline(c).trim();
        else text += inline(c);
      }
      lines.push(pad + (ordered ? `${i++}. ` : "- ") + text.trim().replace(/\s*\n\s*/g, " "));
      lines.push(...nested);
    }
    return lines.join("\n");
  };

  const BLOCKS = /^(P|DIV|OL|UL|PRE|TABLE|H[1-6]|BLOCKQUOTE|SECTION)$/;
  const blocks = (parent: ProseNode, depth: number): string[] => {
    const out: string[] = [];
    let run = "";
    const flush = () => {
      if (run.trim()) out.push(run.trim());
      run = "";
    };
    for (const n of kids(parent)) {
      if (n.nodeType === 3) { run += n.textContent ?? ""; continue; }
      if (n.nodeType !== 1) continue;
      const tag = tagOf(n);
      if (tag === "OL" || tag === "UL") { flush(); out.push(list(n, depth)); }
      else if (tag === "PRE") { flush(); out.push("```\n" + (n.textContent ?? "").replace(/\n$/, "") + "\n```"); }
      else if (tag === "TABLE") {
        flush();
        const rows: string[] = [];
        const walk = (t: ProseNode) => {
          for (const c of kids(t)) {
            if (tagOf(c) === "TR") rows.push(kids(c).filter((d) => tagOf(d) === "TD" || tagOf(d) === "TH").map((d) => inline(d).trim().replace(/\s+/g, " ")).join("\t"));
            else walk(c);
          }
        };
        walk(n);
        out.push(rows.join("\n"));
      } else if (/^H[1-6]$/.test(tag)) { flush(); out.push("# " + inline(n).trim()); }
      else if (BLOCKS.test(tag)) {
        flush();
        const nested = kids(n).some((c) => BLOCKS.test(tagOf(c)));
        if (tag === "P" || !nested) out.push(inline(n).trim());
        else out.push(...blocks(n, depth));
      } else run += inline(n);
    }
    flush();
    return out.filter((b) => b.length > 0);
  };

  return blocks(root, 0).join("\n\n").replace(/\n{3,}/g, "\n\n").trim();
}
