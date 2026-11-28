/**
 * Contract every commands/*.ts file must satisfy for index.ts to autoload it —
 * export both `meta` and `run`. Mirrors maw-atlas's lib/command-types.ts,
 * minus the Discord token plumbing (this plugin talks to a local app, no token).
 */

export type Log = (s: string) => void;

export interface CommandMeta {
  /** matched against argv[0] (lowercased) */
  name: string;
  /** one or more lines (join with "\n") shown in `maw grokbot help` */
  help: string;
  /** detailed lines for `maw grokbot --tree`; defaults to help split on "\n" */
  treeLines?: string[];
}

/** Returns a non-zero exit code when the command has already reported its own failure. */
export type CommandRun = (log: Log, args: string[]) => Promise<void | number>;
