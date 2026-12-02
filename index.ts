/**
 * maw grokbot — text chat with Grok Bot agents from the terminal.
 *
 * Drives the real Grok Bot desktop app over its local CDP port
 * (--remote-debugging-port). Loopback only; never navigates the page.
 *
 * Thin dispatcher — autoloads commands/*.ts. Each command file exports
 * `meta` (name, help — see lib/command-types.ts) and `run(log, args)`.
 * Adding a command is just adding a file.
 */
import { withWindowLock } from "./lib/lock";
import { Glob } from "bun";
import type { CommandMeta, CommandRun, Log } from "./lib/command-types";

export const command = {
  name: "grokbot",
  description: "Grok Bot desktop app from the terminal — status, agents, send, read, chat.",
};

interface CommandModule {
  meta: CommandMeta;
  run: CommandRun;
}

let registryCache: CommandModule[] | null = null;

async function loadCommands(): Promise<CommandModule[]> {
  if (registryCache) return registryCache;
  // runtime registry: command files are discovered, not statically known
  const files: string[] = [];
  const glob = new Glob("*.ts");
  for await (const file of glob.scan({ cwd: `${import.meta.dir}/commands` })) files.push(file);
  files.sort();

  const modules: CommandModule[] = [];
  for (const file of files) {
    const mod = await import(`./commands/${file}`);
    if (!mod.meta?.name || typeof mod.run !== "function") {
      throw new Error(`commands/${file}: must export both \`meta\` (with a name) and \`run\` — see lib/command-types.ts`);
    }
    modules.push({ meta: mod.meta, run: mod.run });
  }
  modules.sort((a, b) => a.meta.name.localeCompare(b.meta.name));
  registryCache = modules;
  return modules;
}

const UI_COMMANDS = new Set(["open", "send", "chat", "new", "rename", "delete", "avatar", "launch"]);

export default async function handler(ctx: { source?: string; args?: unknown; writer?: (s: string) => void }): Promise<{ ok: boolean; output: string; error?: string; exitCode: number }> {
  const out: string[] = [];
  const log: Log = (s) => (ctx.writer ? ctx.writer(s) : out.push(s));
  const done = (ok: boolean, exitCode = ok ? 0 : 1) =>
    ({ ok, output: ctx.writer ? "" : out.join("\n"), error: ok ? undefined : "", exitCode });

  const args = ctx.source === "cli" && Array.isArray(ctx.args) ? (ctx.args as string[]) : [];
  const sub = args[0]?.toLowerCase();

  const commands = await loadCommands();

  if (sub === "--tree" || sub === "tree") {
    log("maw grokbot");
    commands.forEach((mod, i) => {
      const isLast = i === commands.length - 1;
      const prefix = isLast ? "└── " : "├── ";
      const cont = isLast ? "    " : "│   ";
      const lines = mod.meta.treeLines ?? mod.meta.help.split("\n");
      log(`${prefix}${lines[0]}`);
      for (let j = 1; j < lines.length; j++) {
        const lineIsLast = j === lines.length - 1;
        log(`${cont}${lineIsLast ? "└── " : "├── "}${lines[j]}`);
      }
    });
    return done(true);
  }

  if (!sub || sub === "help" || sub === "-h" || sub === "--help") {
    log("maw grokbot — text chat with Grok Bot agents (drives the desktop app over CDP)");
    log("");
    for (const mod of commands) {
      for (const line of mod.meta.help.split("\n")) log(`  ${line}`);
    }
    return done(true);
  }

  const mod = commands.find(m => m.meta.name === sub);
  if (!mod) {
    log(`unknown: ${sub} — run 'maw grokbot --help'`);
    return done(false);
  }

  try {
    // commands that click or type in the window take the window lock (lib/lock); broadcast takes it itself,
    // only while it sends, so its parallel wait for replies does not block anyone
    const drives = UI_COMMANDS.has(mod.meta.name);
    const code = drives
      ? await withWindowLock(`${mod.meta.name} ${args.slice(1, 3).join(" ").slice(0, 40)}`, () => mod.run(log, args))
      : await mod.run(log, args);
    return typeof code === "number" ? done(code === 0, code) : done(true);
  } catch (e) {
    log(`error: ${e instanceof Error ? e.message : String(e)}`);
    return done(false);
  }
}

// ── bun-dev CLI shim — when run directly via `bun index.ts <args>` ──
if (import.meta.main) {
  const args = process.argv.slice(2);
  const ctx = {
    source: "cli" as const,
    args,
    writer: (s: string) => console.log(s),
  };
  const result = await handler(ctx);
  if (!result.ok) {
    if (result.error) console.error(result.error);
    process.exit(result.exitCode ?? 1);
  }
  if (result.output) console.log(result.output);
}
