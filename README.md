# Chomptron

[![watchtron](https://img.shields.io/endpoint?url=https%3A%2F%2Fwatch.swantron.com%2Fbadge%2Fchomptron)](https://watch.swantron.com/)

Plan the cook, then run it. Give chomptron a recipe, a link, a photo, or the name of the meal. It works out what to do on earlier days and when to start, then walks one cook through every step. Live at [chomptron.com](https://chomptron.com). Uses Google Gemini. No account.

The hosted service needs nothing from a caller. A Gemini key is only for running your own copy.

## What a cook does

1. Put a recipe link, pasted recipe text, a photo of a recipe, or the meal in plain words in the box. A menu is two to five dishes planned as one meal.
2. Add tweaks when the food should change: a diet, a spice level, a swap. Dietary needs cover an allergy, vegan, kosher, and the rest. Kosher changes the food and the tools.
3. The kitchen on this device is remembered: ovens, burners, air fryer, griddle, smoker, sous vide, and the rest. Plans use that equipment.
4. The plan shows work for earlier days (a thaw, a brine, a dish made ahead) and a cooking-day chart. One oven holds one temperature. Burners and the cook's hands are finite. Each step says what goes in, how much, and how to tell it's done. Ingredients sit under the chart.
5. Cook mode times the steps and chimes once when the next one is due. Sound can be off. After the cook, the review remembers when a piece of gear ran long or short.

Day, time, and headcount come from the words in the box. When they aren't there, chomptron asks. Plans stay in this browser, up to 100. A share link carries the plan in the link itself.

Eight worked examples are public pages and open in the app: [roast chicken](https://chomptron.com/plans/roast-chicken), [enchiladas](https://chomptron.com/plans/enchiladas), [spaghetti and meatballs](https://chomptron.com/plans/spaghetti-and-meatballs), [pancake breakfast](https://chomptron.com/plans/pancake-breakfast), and for the holidays [Christmas prime rib dinner](https://chomptron.com/plans/christmas-dinner), [Christmas ham dinner](https://chomptron.com/plans/christmas-ham), [Christmas morning](https://chomptron.com/plans/christmas-morning) and [New Year's Eve for two](https://chomptron.com/plans/new-years-eve).

To add one: `node scripts/make-example.mjs <slug> "<the meal>"` drafts it with the planner into `examples/<slug>.json`. Read every step and fix what's wrong before it goes up; the drafts are often thin. Then add its words to `PAGES` in `plan-pages.js` (with `updated`, the sitemap's lastmod), its line to `EXAMPLES` in `guide.js`, a start-screen link in `index.html`, and its name to `EXAMPLE_NAMES` in `test.js`. The sitemap is built from `PAGES`.

Some recipe sites refuse apps (Allrecipes, Serious Eats, Simply Recipes, Budget Bytes). Chomptron says so and asks for the text. It does not pretend to be a browser.

## For assistants

MCP Streamable HTTP, no authentication:

```
claude mcp add --transport http chomptron https://chomptron.com/mcp
```

One tool, `plan_cook`. Give exactly one of `recipe`, `url`, `meal`, or `dishes` (2 to 5). Optional: `tweaks`, `people`, `mealAt`, `now` (local `YYYY-MM-DDTHH:MM`), `kitchen`, `burners`. The answer is the plan as text plus a `https://chomptron.com/#plan=…` link that opens cook mode.

The website allows 30 plans an hour per address (`REST_HOURLY_RECIPE_LIMIT`). Assistants share 20 plans a day per server instance (`MCP_DAILY_RECIPE_LIMIT`), stored in `MCP_BUDGET_FILE` so a restart of that instance does not reset the count. Registry manifest: `server.json` (`io.github.swantron/chomptron`). Listing copy: `llms.txt` and `docs/directory-listings.md`.

## Privacy

[chomptron.com/privacy](https://chomptron.com/privacy). Plans stay on the device. Recipe text and photos go to Gemini to build the plan and are not written to a database or to the event log.

## Local development

```bash
npm install
export GEMINI_API_KEY="your-api-key-here"
npm start
```

Open http://localhost:8080. Key: https://aistudio.google.com/apikey

| Variable                   | Default                          | Role                                                           |
| -------------------------- | -------------------------------- | -------------------------------------------------------------- |
| `GEMINI_API_KEY`           |                                  | Required.                                                      |
| `GEMINI_MODEL`             | `gemini-3.1-flash-lite`          | Model that writes the plan.                                    |
| `GEMINI_FALLBACK_MODEL`    | `gemini-2.5-flash-lite`          | Used when the main model is busy or slow. `none` turns it off. |
| `GEMINI_TIMEOUT_MS`        | `15000`                          | After this, a slow main-model call goes to the fallback.       |
| `PORT`                     | `8080`                           |                                                                |
| `REST_HOURLY_RECIPE_LIMIT` | `30`                             | Website plans per address per hour.                            |
| `MCP_DAILY_RECIPE_LIMIT`   | `20`                             | Assistant plans per instance per day.                          |
| `MCP_BUDGET_FILE`          | `/tmp/chomptron-mcp-budget.json` | Where that daily count is kept.                                |
| `WATCHTRON_OTLP_ENDPOINT`  |                                  | Optional. Tracing stays off until this is set.                 |

`GET /ready` reports the model in use. `GET /api/usage` reports counts for this process.

## API

- `GET /health` — process is up.
- `GET /ready` — Gemini key is set. Returns the model name.
- `GET /api/usage` — counts for this process.
- `POST /api/plan/build` — a named meal (`goal`) plus optional tweaks, people, time, and kitchen.
- `POST /api/plan/translate` — pasted `recipe` text or a `url`.
- `POST /api/plan/menu` — `dishes`: 2 to 5 of `{url|recipe|meal}`.
- `POST /api/recipe/read` — photos of one recipe. The text comes back for the cook to check before a plan is made.
- `POST /api/event` — `cook_started`, `cook_finished`, `cook_left` (with how far it got, in quarters), `plan_shared`, `example_opened`. The log line is the event, not the meal. Requests with `x-synthetic-run-id` are skipped.
- `POST /mcp` — the assistant tool above.
- `GET /plans` and `GET /plans/:slug` — the example pages.
- `GET /privacy` — the privacy page.

`scripts/usage.sh [days]` totals the event lines from Cloud Logging, including why plans failed (`reason` on `plan_failed`: `site_blocked`, `no_recipe`, `model_busy`, `rate_limited` and so on) and how far left cooks got. `node scripts/traffic.mjs [days]` counts page views by referring site from Cloud Run's request logs, leaving out our own monitoring (hometron's fleet check and watchtron's prober), and prints no addresses.

## How it's built

Node.js 24 and Express on Cloud Run. The page is HTML, CSS, and four scripts: `guide.js` runs the cook, `plan.js` is the schedule check (shared with the server), `app.js` keeps history and theme, `tools.js` is the calendar, the picture, voice, and the review. `recipe-page.js` reads a linked page. `plan-text.js` is the text an assistant receives. `plan-pages.js` renders the examples.

The schedule check runs after the model answers: one oven temperature at a time, burner count, one pair of hands, time to boil water, knife work on the clock, and food that would go cold. A miss is repaired once.

Plans, the kitchen, and the last cook's timing live in `localStorage` on that device. The service worker caches the app shell. GitHub Actions on `main` runs format, lint, and tests, then builds the image and deploys. `.buildkite/pipeline.yml` runs the same three checks in parallel on the `gcp` queue and does not deploy.

## License

MIT
