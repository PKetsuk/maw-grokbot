/** maw grokbot sessions — every conversation (the `log` list); extra args pass through to `log`. */
import type { CommandMeta } from "../lib/command-types";
import { run as logRun } from "./log";

export const meta: CommandMeta = {
  name: "sessions",
  help: "sessions [<agent>] [...]      every conversation: last activity · entries · id · name (= log)",
};

export async function run(log: (s: string) => void, args: string[]): Promise<void | number> {
  return logRun(log, ["log", ...args.slice(1)]);
}
