# Chomptron

[![watchtron](https://img.shields.io/endpoint?url=https%3A%2F%2Fwatch.swantron.com%2Fbadge%2Fchomptron)](https://watch.swantron.com/)

Cook it once. Next time, it knows your kitchen. Paste a recipe, snap the card, or save a link: chomptron keeps the original (the photo, or the page's link) and a copy you cook from. After a cook, what ran long or short goes beside the printed times, and the next plan is timed with your numbers, to your kitchen and when you eat. Live at [chomptron.com](https://chomptron.com). Sign in with Google or an email link, and your recipes are kept in your account on every device.

The hosted service needs nothing from a caller. A Gemini key is only for running your own copy.

## What a cook does

1. Save a recipe: a photo of the card (read by the model, checked against the photo before it's saved), pasted text, or a link (copied from the page, no model call). The recipe is never edited after that. Saving needs an account: signed out, a recipe lasts until the tab closes (see Accounts and storage).
2. Mark it up. Tap a time, temperature or amount to write yours beside it, in pencil (trying it) or pen (how this kitchen cooks it); the printed one stays. ✎ adds a note to a line, and "a step of your own" adds what the recipe leaves out (the Blackstone part, the rice cooker). After a cook, the review offers pencil marks from what actually ran long or short.
3. Log it. A timed cook adds itself to the recipe's log when it ends (the day, the headcount, whether dinner landed on time, the steps that ran long or short); "I made it today" logs one made by heart and asks which of the recipe's times ran long or short; those go in as pencil marks. The log is kept in your account and isn't shared. Then one card asks how it went: a keeper, fine or a miss; for each pencil mark it tried, keep it (inked in pen) or erase it; and a line for next time, which shows at the top of the recipe until a later cook is rated. Not now waves it off, and a cook older than two weeks isn't asked about. That's how a recipe gets refined: an idea goes in pencil, a cook tests it, and what works is kept in pen.
4. Read it at a glance. A recipe made twice opens as its ingredients: your own amounts in place of the printed ones (the printed one under it), scaled to the batch you pick (kept with the recipe), the ratio where it's honest (volume with volume, weight with weight, never cups against grams, and it names what it leaves out), and the method folded away. The screen stays on while it's open. "The whole recipe, as written" is a tap away, and "Just the numbers" goes back.
5. Check the ingredients before the shop: tick what you have, and what's left is a list to send.
6. Share it. The link carries the recipe text, where it's from, your marks and your steps, compressed into the link itself; no server keeps the link. The photo isn't in it. Opening a link saves the recipe to Your recipes with its source cited.
7. Cook it, when the timing helps: the plan is made from the recipe with your marks and steps in it, for your kitchen (ovens, burners, griddle, rice cooker, air fryer, smoker and the rest), with work for earlier days and a cooking-day chart. One oven holds one temperature; burners and the cook's hands are finite. Amounts are scaled in code, not by the model. Cook mode times the steps and chimes when the next one is due.
8. Back it up. "Back up all" in Your recipes saves one zip: `recipes.json` (every record, with a schema number), the photos under `photos/`, and a plain `.txt` per recipe under `recipes/` with the citation, the recipe as written with your marks beside the printed values, your steps and the cook log. "Restore a backup" reads that zip (or the JSON the older export wrote) and only adds: a recipe already here, by id or by the same text, stays as it is, and a cook in progress comes back as a plan. Built on the device (`backup.js`, a stored zip written by hand); nothing goes to the server.

No recipe? "I'll draft one" plans a meal from its name, and a menu plans two to five dishes as one meal. A draft has no original to check against. A plan's share link carries the plan in the link itself.

Eight worked examples are public pages and open in the app: [roast chicken](https://chomptron.com/plans/roast-chicken), [enchiladas](https://chomptron.com/plans/enchiladas), [spaghetti and meatballs](https://chomptron.com/plans/spaghetti-and-meatballs), [pancake breakfast](https://chomptron.com/plans/pancake-breakfast), and for the holidays [Christmas prime rib dinner](https://chomptron.com/plans/christmas-dinner), [Christmas ham dinner](https://chomptron.com/plans/christmas-ham), [Christmas morning](https://chomptron.com/plans/christmas-morning) and [New Year's Eve for two](https://chomptron.com/plans/new-years-eve).

To add one: `node scripts/make-example.mjs <slug> "<the meal>"` drafts it with the planner into `examples/<slug>.json`. Read every step and fix what's wrong before it goes up; the drafts are often thin. Then add its words to `PAGES` in `plan-pages.js` (with `updated`, the sitemap's lastmod), its line to `EXAMPLES` in `guide.js`, a start-screen link in `index.html`, and its name to `EXAMPLE_NAMES` in `test.js`. The sitemap is built from `PAGES`.

Some recipe sites refuse apps (Allrecipes, Serious Eats, Simply Recipes, Budget Bytes). Chomptron says so and asks for the text. It does not pretend to be a browser.

## For assistants

MCP Streamable HTTP, no authentication:

```
claude mcp add --transport http chomptron https://chomptron.com/mcp
```

Two tools.

`save_recipe`: give `recipe` (the text as the source writes it, with `source`, the page it came from) or `url` (a page chomptron copies), and optionally `addedSteps`. The answer is a `https://chomptron.com/#recipe=…` link: the recipe, its source and the added steps, deflated into the hash (the same link the site's Share makes). Opening it saves the recipe, cited, to the person's recipes (signed in). No model call and no daily budget; a `url` counts as a page fetch against the hourly limit.

`plan_cook`: give exactly one of `recipe`, `url`, `meal`, `dishes` (2 to 5), or `steps`. Optional: `tweaks`, `people`, `mealAt`, `now` (local `YYYY-MM-DDTHH:MM`), `kitchen`, `burners`. The answer is the plan as text plus a `https://chomptron.com/#plan=…` link that opens cook mode, and for a `recipe` or `url`, the `#recipe=` link that keeps the recipe itself.

`steps` is for an assistant that already worked the cook out: up to 24 steps with `id`, `name`, `durationMinutes`, `uses`, and optionally `ovenF`, `after`, `dish`, `attended`, `holdMinutes`, `adds`, `doneTest`, `nudge`, `tip`, and no start times. chomptron times them with the solver and lists anything that still can't fit. There's no model call, so it isn't charged to the daily budget.

The website allows 30 plans an hour per address (`REST_HOURLY_RECIPE_LIMIT`). Assistants share 20 plans a day per server instance (`MCP_DAILY_RECIPE_LIMIT`), stored in `MCP_BUDGET_FILE` so a restart of that instance does not reset the count. Registry manifest: `server.json` (`io.github.swantron/chomptron`). Listing copy: `llms.txt` and `docs/directory-listings.md`.

## Privacy

[chomptron.com/privacy](https://chomptron.com/privacy). Recipes, their photos, marks, cook logs and plans are kept in the person's account, readable by no other user (the security rules). Recipe text and photos go to Gemini to read a photo or build a plan and are not stored there or in the event log. Delete my account removes everything at once (`POST /api/account/delete`).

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
| `PLANNER`                  | `solver`                         | `legacy` keeps the model's own step times (see below).         |
| `WATCHTRON_OTLP_ENDPOINT`  |                                  | Optional. Tracing stays off until this is set.                 |

`GET /ready` reports the model in use. `GET /api/usage` reports counts for this process.

On localhost the page signs in and stores recipes against the Firebase emulators, never the real data: run `npm run emulators` (Java needed) beside `npm start`. The email link shows up in the auth emulator (`http://127.0.0.1:9099/emulator/v1/projects/demo-chomptron/oobCodes`).

## Accounts and storage

Firebase on the `chomptron` project: Auth (Google, email link), Firestore database `recipes` (nam5, point-in-time recovery for 7 days, delete protection), Cloud Storage bucket `chomptron-recipe-photos`, App Check with reCAPTCHA Enterprise (enforced on Firestore and Storage since 2026-12-21; Auth still monitoring only, so any new Firestore or Storage client must send App Check tokens; the emulators and firebase-admin don't need them). The browser API key is limited to Firebase services and to chomptron.com, chomptron.firebaseapp.com and chomptron.web.app; a new domain that signs in needs adding there. The browser reads and writes directly; the rules are the backend. The design and its reasons: [backend plan](https://claude.ai/artifact/18vBVA6BfViuymWJ1aqjQk).

- `boxes/{uid}`: a person's box (households later share one, through `memberIds` and `roles`, which no browser can change).
- `boxes/{uid}/recipes/{id}`: the recipe. `original` (page, paste, photo or draft, the text, the photos' paths, the citation) is written once. Marks and cooks are maps keyed by id, each entry with its author, so a save sends only the entries that changed. A delete sets `deleted` (`{at, by}`; Recently deleted), and nothing is removed from the browser. `POST /api/jobs/purge-trash` removes recipes deleted over 30 days ago, with their photos and plan; Cloud Scheduler (`purge-trash`, daily) calls it with an OIDC token for `chomptron-jobs@chomptron.iam.gserviceaccount.com`, the only caller it accepts. A save the account refuses is reported by cloud.js (`save_failed`: what was being saved and Firebase's error code, nothing of the recipe) and logged at WARNING; the "chomptron: saves failing" alert policy emails on it, and on `Trash purge failed` or `Account delete failed`, at most once an hour.
- `boxes/{uid}/plans/{id}`: the plan and the cook under way, as one JSON string; a working copy.
- Photos: `boxes/{uid}/recipes/{id}/original/{n}.jpg`, written once.

`cloud.js` maps the app's records to that model (`CloudModel`, tested in `test.js`) and keeps them in sync: Firestore's offline cache, fire-and-forget writes, a listener per collection. `vendor/firebase.js` is the SDK, built by `npm run vendor` and committed. `npm run test:rules` tests the rules against the emulators (CI runs it); `npm run deploy:rules` publishes them (CI doesn't).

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

Node.js 24 and Express on Cloud Run. The page is HTML, CSS, and six scripts: `guide.js` runs the cook, `plan.js` is the chart and the schedule check, `solve.js` is the scheduler (both shared with the server), `app.js` keeps history and theme, `tools.js` is the calendar, the big screen, voice, and the review, `backup.js` the backup zip and restore. `recipe-page.js` reads a linked page. `plan-text.js` is the text an assistant receives. `plan-pages.js` renders the examples.

The model writes the steps: what each does, how long it takes, what it uses (oven and temperature, a burner, the cook's hands, gear), what must come first, whether the cook has to stand at a stove step (`attended`), and how long its food can wait (`holdMinutes`). `solve.js` decides when each starts. It schedules backward from serving time, so food finishes late and fresh, and keeps the kitchen's rules: one oven at one temperature (two with a second oven), at most three dishes in an oven, the burners there are, one-at-a-time gear, and one cook's hands. It adds the oven heats itself: 15 minutes from cold, 10 to climb 50 F or more, 5 for the broiler. Within a dish the model's order stands; across dishes the solver decides, and it drops links that only queue one dish behind another for the same gear ("bake the bacon after the casserole"), keeping those that carry food (gravy after the turkey). It tries a few hundred priority orders (seeded, so the same plan always comes out the same) and keeps the shortest, with a heavy cost for food waiting past its hold. A menu solves in a few milliseconds.

`checkTiming` in `plan.js` is the solver's test: every rule it checks, the solver keeps (`test.js` runs it on random plans). `checkSchedule` adds what only the model can fix: too few steps for a menu (counting a dish's earlier-day prep), a dish with no steps, a cooking step that belongs to no dish, ingredients that never go in. A plan that fails goes back to the model once. Code also adds knife work and time to boil water before solving.

In cook mode, "Shift the rest" re-plans with the same solver on the phone: what's done stays, a late step runs at least five more minutes, and everything still to come is placed again from now, as near its old time as the kitchen allows. Dinner moves only by what can't be absorbed.

`PLANNER=legacy` turns the solver off on the server: the model's own times stand, patched by code (oven preheats, prep time) and checked.

### Evals

`evals/meals.json` is a fixed set of meals: single dishes, named menus, menus, pasted recipes, and odd kitchens. `node scripts/eval.mjs --record` asks the planner for each (`CHOMPTRON_URL=https://chomptron.com` to use the live one; it waits out the 30-an-hour limit and skips what's saved) and saves the plans in `evals/recorded/`. `node scripts/eval.mjs` scores them with no model call: problems, timing problems, span, minutes food waits, and menus with two dishes cooked as one step, each as the planner made it and as the solver re-times it. `--verbose` prints a line per plan, `--baseline` saves the totals to `evals/baseline.json`.

Recipes, plans, the kitchen and the last cook's timing live in the account (see Accounts and storage). The service worker caches the app shell. GitHub Actions on `main` runs format, lint, and tests, then builds the image and deploys. `.buildkite/pipeline.yml` runs the same three checks in parallel on the `gcp` queue and does not deploy.

## License

MIT
