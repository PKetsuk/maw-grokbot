# New Bot flow — exploration notes (2026-11-28, read-only, no bot created)

Everything below was verified live over CDP against Grok Bot 1.3.0
(Electron 43.8.9) with the app on `--remote-debugging-port=9222`.
No bot was created; a probe name ("probe-xyz") was typed once and Cancelled.

## Entry points

Three buttons match aria-label "New Bot":

- header (right of Search): `button[aria-label="New Bot"]`, not inside the roster — the right one
- sidebar footer entry
- roster rows for agents literally named "New Bot" (placeholder bots) — inside `[data-agent-id]`, **not** an entry point

Pick: `button[aria-label="New Bot"]` where `!b.closest("[data-agent-id]")`, first visible.

## Create dialog (`[role="dialog"]`, centered ~440×578)

| field | selector | notes |
|---|---|---|
| name | `[role=dialog] input[placeholder="Name your Bot"]` (aria-label "Bot name") | placeholder seen as both "Name your Bot" and "Name" across states; match on aria-label |
| avatar | shape buttons (`blob/cloud/square/sparkle/clover character shape`) + color buttons (`… character color`) | cosmetic, skippable |
| actions | Cancel, then Create (both real `button`s, text match `/^create$/i`) | **Create stays disabled until the name input has a non-default value** |

Observed coordinates (viewport 1066×1174, will drift — always resolve via
element query): name input (330,345), Create (673..707,696..712), Cancel (594,696).

- The dialog has **no model / language / tools fields** — those live in the
  conversation details panel after creation.
- Typing works only via trusted input: click the field (Input.dispatchMouseEvent),
  Cmd+A (`Input.dispatchKeyEvent`, modifiers: 2, key "a"), then `Input.insertText`.
  Synthetic `el.value =` + input events were not tried; synthetic clicks are
  ignored app-wide (see README "How it works"), assume the same for focus.

## After creation (not exercised)

Expected: dialog closes, the new bot's conversation opens (verify with
`activeAgentExpr` == name, then presence in `agentsExpr`). The plugin's
`rowCenterExpr` + `Cdp.clickAt` machinery covers any further navigation.

## Where instructions would go — they don't

- Create dialog: name + avatar only. Nothing appears after typing a name.
- Conversation details panel (right side, `button[aria-label="View conversation details"]`):
  Bot name input (editable), Edit Bot avatar, Activity/Library tabs, routines,
  model `Helix 1.0x`, language `Auto-detect`. Panel fits without scrolling;
  exhaustive leaf-text scan found **no instructions field**.
- Roster context menu (trusted right-click on `[data-agent-id]` row):
  Pin, Move to new section, Mark as read, New window, Rename Bot,
  Copy conversation ID, Hide from sidebar, Delete. No "edit instructions".

Conclusion: this app version exposes no stored-instructions editor. For
`maw grokbot new <name> --instructions "…"` the practical semantics are:
create the bot, then send the instructions text as the bot's **first message**
(kickoff) via the existing `sendExpr`. The headless gateway API
(omx-grokbot, `/api/createAgent`) does take a `description` — that's the
remote path, not this app.

## Gotchas confirmed during exploration

- Synthetic (in-page) clicks and key events are ignored: Cancel/Escape only
  work through `Input.dispatchMouseEvent` / `Input.dispatchKeyEvent`.
  `document.dispatchEvent(new KeyboardEvent(...))` does nothing.
- The roster reorders after conversation switches; re-derive coordinates per click.
- Multiple "New Bot"-labeled elements exist at once; scope by roster ancestry.
- Plugin commands run in-process inside maw (`registry-invoke` imports the
  module), so `process.exit(2)` from a command would kill maw itself — an
  exit code must flow through the dispatcher's `done(ok, exitCode)`, which
  lives in index.ts.

## Probes

`probes/` (this branch) holds the exploration scripts, in discovery order:
`newbot-*.ts` (entry/form/details/context-menu), `grokbot-*.mjs/.ts`
(conveyor recon, DOM map, send, sidebar, escape), `open-probe.ts`,
`relic5-semantic.mjs` (relic5 MCP semantic-search driver, unrelated to Grok Bot
but part of the session's research). No secrets — scanned before copy.
