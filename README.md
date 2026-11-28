# maw grokbot

Grok Bot desktop app from the terminal — a [maw-js](https://github.com/Soul-Brews-Studio/maw-js) plugin
that sends text chat to Grok Bot agents by driving the real macOS app over its local
CDP port. Loopback only; it never navigates the page and never touches credentials.

Verified against Grok Bot 1.3.0 (Electron 43.8.9, "sand"): the app honors
`--remote-debugging-port` even though its Node fuses (RunAsNode, `NODE_OPTIONS`,
`--inspect`) are disabled and asar integrity is on.

## Install

```
maw plugin install nat-build-with-oracle/maw-grokbot
maw grokbot --help
```

Dev: `maw plugin install /opt/Code/github.com/nat-build-with-oracle/maw-grokbot` (symlink link).

## Commands

```
maw grokbot launch [--restart]      start the app with --remote-debugging-port=9222
                                    (--restart quits a running instance first)
maw grokbot status                  app, CDP port, active agent, composer draft
maw grokbot agents                  sidebar agents (active marked)
maw grokbot open <name>             switch conversation (prefix match)
maw grokbot send <text...>          send one message to the active agent
maw grokbot read [--limit N]        transcript of the active conversation
maw grokbot chat <text...>          send, wait for the agent's reply, print it
                                    [--timeout S] default 180
```

One round trip:

```
maw grokbot launch --restart
maw grokbot open Relic5
maw grokbot chat "what's on the board today?"
```

## Environment

- `GROKBOT_CDP_PORT` — CDP port (default `9222`)
- `GROKBOT_APP` — app bundle path (default `/Applications/Grok Bot.app`)

## How it works

`launch` spawns `/Applications/Grok Bot.app/Contents/MacOS/Grok Bot --remote-debugging-port=9222`.
Everything else talks CDP to `127.0.0.1:9222`:

- composer `div.tiptap.ProseMirror.sand-prompt-field` — text via `execCommand("insertText")`
- send `button[aria-label="Send message"]`
- transcript `.sand-transcript-row` rows, text in `.sand-message-prose`, user rows carry a `You` label
- sidebar agent buttons — text ends with `Bot`; clicking switches conversations

DOM selectors live in `lib/dom.ts`; a Grok Bot UI update should only touch that file.

## Notes

- The CDP port lets any local process drive the app. Relaunch the app normally
  (`open -a "Grok Bot"`) when you don't need CLI control.
- `send` leaves the text as a draft (no message) when the send button is missing or disabled.
- Alternative transport, not wired here: the omx-grokbot bridge
  (`nat-build-with-oracle/omx-grokbot`) sends through the headless gateway on grokbot1 over SSH.
