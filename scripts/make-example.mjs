/**
 * Drafts an example plan for a public page (/plans/<slug>) with the real planner.
 *
 *   node scripts/make-example.mjs <slug> "<the meal in words>" [--people 8] [--at 17:00] [--days 2]
 *
 * Plans against a local server by default (npm start, with GEMINI_API_KEY set); set
 * CHOMPTRON_URL=https://chomptron.com to use the live one. Requests carry x-synthetic-run-id, so
 * they're left out of the usage counts. The plan goes to examples/<slug>.json with its date taken
 * off, as the other examples are.
 *
 * A draft, not a page: read every step before publishing it (temperatures, doneness, how long food
 * sits out), then add its words to PAGES in plan-pages.js, its line to EXAMPLES in guide.js and its
 * name to EXAMPLE_NAMES in test.js.
 */
import { createRequire } from "node:module";
import { writeFileSync, existsSync } from "node:fs";

const require = createRequire(import.meta.url);
const { checkSchedule, normalizeChart } = require("../plan.js");

const [slug, goal, ...rest] = process.argv.slice(2);
if (!slug || !goal || !/^[a-z0-9-]+$/.test(slug)) {
  console.error(
    'Usage: node scripts/make-example.mjs <slug> "<meal>" [--people N] [--at HH:MM] [--days N]',
  );
  process.exit(1);
}
const flag = (name, fallback) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : fallback;
};
const people = Number(flag("people", 4));
const at = flag("at", "18:00");
// How many days out the meal is, so there's room for work on earlier days (a brine, a thaw).
const days = Number(flag("days", 2));

const file = new URL(`../examples/${slug}.json`, import.meta.url);
if (existsSync(file) && !rest.includes("--force")) {
  console.error(
    `examples/${slug}.json already exists. Pass --force to replace it.`,
  );
  process.exit(1);
}

const local = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const today = new Date();
const meal = new Date(today);
meal.setDate(meal.getDate() + days);
const kitchen = { items: ["oven", "stovetop"], burners: 4 };

const base = process.env.CHOMPTRON_URL || "http://localhost:8080";
const res = await fetch(`${base}/api/plan/build`, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "x-synthetic-run-id": `make-example-${slug}`,
  },
  body: JSON.stringify({
    goal,
    people,
    mealAt: `${local(meal)}T${at}`,
    now: `${local(today)}T09:00`,
    kitchen,
  }),
});
const data = await res.json().catch(() => ({}));
if (!res.ok || !data.chart) {
  console.error(`The planner said ${res.status}: ${data.error || "no plan"}`);
  process.exit(1);
}

const chart = {
  ...data.chart,
  mealAt: null,
  ask: { when: false, people: false },
};
writeFileSync(file, `${JSON.stringify(chart, null, 2)}\n`);

const gear = [
  ...new Set(["oven", "stovetop", ...chart.steps.map((s) => s.uses)]),
].filter((id) => !["burner", "hands", "none"].includes(id));
const problems = checkSchedule(normalizeChart(chart), {
  items: gear,
  burners: kitchen.burners,
});
console.log(
  `Wrote examples/${slug}.json: ${chart.title}, ${chart.steps.length} steps, serve at ${chart.serveAt}.`,
);
console.log(
  problems.length
    ? `The schedule check found ${problems.length} problem(s):\n${problems.map((p) => `  - ${p}`).join("\n")}`
    : "The schedule check passed.",
);
console.log("Read every step before publishing it.");
