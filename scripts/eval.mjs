/**
 * Plan-quality evals: a fixed set of meals (evals/meals.json), the plans the planner made for
 * them (evals/recorded/), and scores for each.
 *
 *   node scripts/eval.mjs --record [--runs 3] [--only id,id]   ask the planner, save the plans
 *   node scripts/eval.mjs                                       score the saved plans
 *   node scripts/eval.mjs --baseline                            ...and save the scores
 *   node scripts/eval.mjs --verbose                             ...with a line per plan
 *   node scripts/eval.mjs --run 2                               ...only the second recording
 *
 * Recording is the only step that calls the model. It plans against a local server by default
 * (npm start, with GEMINI_API_KEY set); set CHOMPTRON_URL=https://chomptron.com to use the live
 * one, which allows 30 plans an hour per address: the script waits out the limit and resumes,
 * skipping plans already saved. Requests carry x-synthetic-run-id, so they aren't counted.
 *
 * Scoring needs no model, so the solver can be changed and rescored in seconds. Each saved plan
 * is scored twice: as the planner made it ("planner") and re-timed by the solver ("solver").
 * Recordings made with PLANNER=solver on the server are already solved; both columns match.
 */
import { createRequire } from "node:module";
import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";

const require = createRequire(import.meta.url);
const plan = require("../plan.js");

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const root = new URL("../evals/", import.meta.url);
const meals = JSON.parse(readFileSync(new URL("meals.json", root), "utf8"));
const only = flag("only", "").split(",").filter(Boolean);
const chosen = only.length ? meals.filter((m) => only.includes(m.id)) : meals;

const local = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function request(meal) {
  const today = new Date();
  const day = new Date(today);
  day.setDate(day.getDate() + 2);
  const body = {
    people: meal.people,
    mealAt: `${local(day)}T${meal.at}`,
    now: `${local(today)}T09:00`,
    kitchen: meal.kitchen,
  };
  if (meal.kind === "menu") return ["menu", { ...body, dishes: meal.dishes }];
  if (meal.kind === "recipe")
    return ["translate", { ...body, recipe: meal.recipe }];
  return ["build", { ...body, goal: meal.goal }];
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function record() {
  const base = process.env.CHOMPTRON_URL || "http://localhost:8080";
  const runs = Number(flag("runs", 1));
  for (let run = 1; run <= runs; run++) {
    for (const meal of chosen) {
      const file = new URL(`recorded/${meal.id}.${run}.json`, root);
      if (existsSync(file)) continue;
      const [route, body] = request(meal);
      for (let attempt = 1; ; attempt++) {
        const started = Date.now();
        const res = await fetch(`${base}/api/plan/${route}`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-synthetic-run-id": `eval-${meal.id}-${run}`,
          },
          body: JSON.stringify(body),
        });
        const data = await res.json().catch(() => ({}));
        const ms = Date.now() - started;
        if (res.status === 429 && attempt <= 8) {
          const wait = (data.retryAfter || 600) * 1000;
          console.log(
            `${meal.id}: limit reached, waiting ${Math.round(wait / 60000)} min`,
          );
          await sleep(wait);
          continue;
        }
        if (!res.ok || !data.chart) {
          console.log(`${meal.id}.${run}: failed, ${res.status} ${data.error}`);
          break;
        }
        writeFileSync(
          file,
          `${JSON.stringify({ meal: meal.id, run, ms, recordedAt: new Date().toISOString(), chart: data.chart }, null, 2)}\n`,
        );
        console.log(
          `${meal.id}.${run}: ${data.chart.steps.length} steps, ${Math.round(ms / 1000)} s`,
        );
        break;
      }
    }
  }
}

// What a plan scores. Lower is better everywhere but steps per dish.
function score(chart, kitchen) {
  const problems = plan.checkSchedule(chart, kitchen);
  const timing = plan.checkTiming(chart, kitchen);
  const steps = chart.steps;
  const dishes = (chart.dishes || []).filter((d) =>
    steps.some((s) => s.dish === d.id),
  );
  return {
    problems: problems.length,
    timing: timing.length,
    span: plan.spanMinutes(chart),
    wait: plan.foodWaitMinutes(chart),
    steps: steps.length,
    perDish: dishes.length
      ? Math.min(
          ...dishes.map((d) => steps.filter((s) => s.dish === d.id).length),
        )
      : null,
    timingText: timing,
  };
}

function scoreAll() {
  const { solveChart } = require("../solve.js");
  const files = readdirSync(new URL("recorded/", root)).filter((f) =>
    f.endsWith(".json"),
  );
  const rows = [];
  for (const name of files.sort()) {
    const saved = JSON.parse(readFileSync(new URL(`recorded/${name}`, root)));
    const meal = meals.find((m) => m.id === saved.meal);
    if (!meal || (only.length && !only.includes(meal.id))) continue;
    if (flag("run") && saved.run !== Number(flag("run"))) continue;
    const solved = solveChart(saved.chart, meal.kitchen);
    rows.push({
      plan: name.replace(/\.json$/, ""),
      ms: saved.ms,
      planner: score(saved.chart, meal.kitchen),
      solver: { ...score(solved.chart, meal.kitchen), optimal: solved.optimal },
      solveMs: solved.ms,
    });
  }
  return rows;
}

function summary(rows, side) {
  const list = rows.map((r) => r[side]);
  const sum = (key) => list.reduce((t, r) => t + (r[key] || 0), 0);
  return {
    plans: list.length,
    clean: list.filter((r) => !r.problems).length,
    timingClean: list.filter((r) => !r.timing).length,
    problems: sum("problems"),
    timing: sum("timing"),
    span: sum("span"),
    wait: sum("wait"),
    thin: list.filter((r) => r.perDish !== null && r.perDish < 3).length,
  };
}

if (args.includes("--record")) {
  await record();
} else {
  const rows = scoreAll();
  if (!rows.length) {
    console.log("No saved plans. Run with --record first.");
    process.exit(0);
  }
  if (args.includes("--verbose")) {
    rows.forEach((r) => {
      const p = r.planner;
      const s = r.solver;
      console.log(
        `${r.plan.padEnd(28)} problems ${p.problems}->${s.problems}  timing ${p.timing}->${s.timing}  span ${p.span}->${s.span}  wait ${p.wait}->${s.wait}  ${r.solveMs} ms${s.optimal ? " optimal" : ""}`,
      );
      s.timingText.forEach((line) => console.log(`    solver: ${line}`));
    });
  }
  const totals = {
    planner: summary(rows, "planner"),
    solver: summary(rows, "solver"),
    slowestSolveMs: Math.max(...rows.map((r) => r.solveMs)),
  };
  console.table({ planner: totals.planner, solver: totals.solver });
  console.log(`Slowest solve: ${totals.slowestSolveMs} ms`);
  if (args.includes("--baseline")) {
    writeFileSync(
      new URL("baseline.json", root),
      `${JSON.stringify(totals, null, 2)}\n`,
    );
    console.log("Saved evals/baseline.json");
  }
}
