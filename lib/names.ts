/** Fleet naming rule (Nat 2026-12-01): a bot that is an oracle is named "<Name> Oracle". */
export function oracleName(name: string): string {
  const n = name.trim().replace(/\s+/g, " ");
  return /\boracle$/i.test(n) ? n.replace(/oracle$/i, "Oracle") : `${n} Oracle`;
}

/** Positional arguments after the subcommand, skipping flags and the values of value-flags. */
export function positionals(args: string[], valueFlags: string[]): string[] {
  const out: string[] = [];
  for (let i = 1; i < args.length; i++) {
    const a = args[i];
    if (valueFlags.includes(a)) { i++; continue; }
    if (a.startsWith("--")) continue;
    out.push(a);
  }
  return out;
}

export function flagValue(args: string[], flag: string): string | undefined {
  const i = args.indexOf(flag);
  return i > 0 && i + 1 < args.length ? args[i + 1] : undefined;
}
