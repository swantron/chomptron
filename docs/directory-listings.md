# Directory listing copy — chomptron

Source of truth is `llms.txt`. chomptron is in the official MCP Registry
(`io.github.swantron/chomptron`), which Smithery and PulseMCP both pull from.
Check what the registry actually shows, since that's what the directories copy:
`curl -s "https://registry.modelcontextprotocol.io/v0/servers?search=chomptron"`.

## Common fields

- **Name:** chomptron
- **One-liner (≤80 chars):** Turn any recipe into a timed cooking plan for your kitchen. Free.
- **Category / tags:** Food, cooking, recipes, meal planning, Gemini, AI
- **Repo:** https://github.com/swantron/chomptron
- **Homepage:** https://chomptron.com
- **MCP endpoint:** https://chomptron.com/mcp (streamable HTTP)
- **Auth:** none
- **Tools (1):** `plan_cook` — a recipe, link or meal (+ optional tweaks,
  headcount, meal time and kitchen) in; a timed plan out, with what goes in
  at each step and a chomptron.com link that opens it in cook mode.
- **Pricing:** free, rate-limited (daily MCP cap, hourly REST cap) to keep it
  free for everyone.
- **License:** MIT (`LICENSE` at repo root).

### Short description (≤160 chars)

> Turn a recipe, link or meal into a timed cooking plan that fits a home kitchen, with a link to cook it step by step. Free, no auth, powered by Gemini.

### Long description

> chomptron plans the cook. Give it a recipe, a link to one, or just the meal ("pulled pork sandwiches with tater tots"), plus any tweaks (vegetarian, spicy, kosher, a swap), and it returns a timed plan: what to do the day before, then a cooking-day schedule that fits a home kitchen (one oven at one temperature, a set number of burners, one cook's hands), with the amounts that go in at each step and how to tell each one is done. Every plan comes with a chomptron.com link that opens it in cook mode. No account, no API key, no cost; it's rate-limited instead of paywalled. Built on Google Gemini.

### Install / connect snippet

```
claude mcp add --transport http chomptron https://chomptron.com/mcp
```

No auth header needed.

---

## Smithery (smithery.ai/new)

- Connect via GitHub (`swantron/chomptron`) or list the remote endpoint
  directly at `https://chomptron.com/mcp`.
- Auth method: **none** — this is the simple case, no bearer-token or OAuth
  prompt needed at install time.
- Tools: 1 (`plan_cook`).
- License: MIT, already in the repo — nothing to add before submitting.

## Glama (glama.ai)

Listed at https://glama.ai/mcp/servers/swantron/chomptron (seen 2026-12-16).

- Auto-indexes from the GitHub repo URL. Submit
  `https://github.com/swantron/chomptron`.
- Fill in: one-line capability summary (short description above), transport
  = streamable HTTP, tool count = 1, install snippet above.
- No auth to explain — simpler submission than spendtron's.
- The README documents local dev setup (Gemini API key etc.) — that's for
  running your own copy, not for using the hosted service, which needs
  nothing from the caller. Worth a one-line callout in the submission notes
  so it doesn't look like Glama's reviewers need a Gemini key to test it.

## Official MCP Registry

Published as `io.github.swantron/chomptron`, version 2.1.0 (2026-12-17). `server.json` is at 3.0.0 (the `steps` input) and needs publishing once it's deployed.
Until then the registry showed 1.0.0 from 2026-09-23, with the old
description ("Generate a recipe from ingredients on hand…"): 2.0.0 was
never published. When the tool, its description or the endpoint changes,
bump the version in `server.json`, run `mcp-publisher publish` (after
`mcp-publisher login github` if the token has expired; it lasts a few
weeks), and check the registry with the curl above.

## PulseMCP (pulsemcp.com/submit)

Same situation as spendtron: manual submissions were paused last checked.
PulseMCP crawls the official registry directly, so check
pulsemcp.com/servers for "chomptron" a few days after the registry publish
before filing a manual submission.
