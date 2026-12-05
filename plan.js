// Shared chart model for the planner and the cook runner.
// A step is one bar: when it starts, how long it runs, and how you know it is done.

function slug(value, fallback) {
  const text = String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return text || fallback;
}

function cleanLine(value, max) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function parseClock(value) {
  const match = String(value || "")
    .trim()
    .match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

// The page a plan was read from. Only http(s), so it's safe to show as a link.
function cleanUrl(value) {
  const text = String(value || "").trim();
  return /^https?:\/\/[^\s]+$/i.test(text) && text.length <= 500 ? text : null;
}

// A meal time the person picked, as the datetime-local input gives it: "2026-12-06T17:30".
function parseMealAt(value) {
  const match = String(value || "")
    .trim()
    .match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  if (!match) return null;
  const [, , mo, d, h, mi] = match.map(Number);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  return match[0];
}

function mealDate(chart) {
  const value = parseMealAt(chart && chart.mealAt);
  if (!value) return null;
  const [day, time] = value.split("T");
  const [y, mo, d] = day.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  return new Date(y, mo - 1, d, h, mi, 0, 0);
}

const SECTIONS = [
  "Produce",
  "Meat",
  "Seafood",
  "Dairy",
  "Bakery",
  "Frozen",
  "Pantry",
  "Other",
];

function normalizeSection(value) {
  const text = cleanLine(value, 20).toLowerCase();
  return SECTIONS.find((section) => section.toLowerCase() === text) || "Other";
}

// Strings are charts saved before amounts existed: the person ticked what they had, so they
// stay "have". An object without have:true is something to buy.
function normalizeProducts(raw) {
  const list = Array.isArray(raw) ? raw : [];
  const seen = new Set();
  const products = [];
  for (const item of list) {
    const name = cleanLine(
      typeof item === "string" ? item : item && item.name,
      60,
    );
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (typeof item === "string") {
      products.push({ name, amount: "", section: "Other", have: true });
    } else {
      products.push({
        name,
        amount: cleanLine(item.amount, 40),
        section: normalizeSection(item.section),
        have: item.have === true,
      });
    }
    if (products.length >= 30) break;
  }
  return products;
}

// The gear a kitchen can have. The planner only schedules what's ticked, and never more burners
// or ovens at once than the kitchen has.
const KITCHEN = [
  { id: "oven", label: "Oven" },
  { id: "second-oven", label: "Second oven" },
  { id: "stovetop", label: "Stovetop" },
  { id: "microwave", label: "Microwave" },
  { id: "grill", label: "Grill" },
  { id: "griddle", label: "Flat-top griddle (Blackstone)" },
  { id: "smoker", label: "Smoker" },
  { id: "air-fryer", label: "Air fryer" },
  { id: "sous-vide", label: "Sous vide" },
  { id: "slow-cooker", label: "Slow cooker" },
  { id: "pressure-cooker", label: "Pressure cooker" },
  { id: "stand-mixer", label: "Stand mixer" },
  { id: "cast-iron", label: "Cast iron skillet" },
  { id: "nonstick", label: "Nonstick pan" },
  { id: "dutch-oven", label: "Dutch oven" },
  { id: "sheet-pans", label: "Sheet pans" },
];

const DEFAULT_KITCHEN = {
  items: ["oven", "stovetop", "microwave", "nonstick", "sheet-pans"],
  burners: 4,
};

function normalizeKitchen(raw) {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.items)) return null;
  const known = new Set(KITCHEN.map((item) => item.id));
  const items = [...new Set(raw.items.filter((id) => known.has(id)))];
  const burners = Math.round(Number(raw.burners) || 4);
  return {
    items,
    burners: Math.max(1, Math.min(8, burners)),
  };
}

// "oven, stovetop with 4 burners, air fryer" for the planner and the summary line.
function describeKitchen(kitchen) {
  return kitchen.items
    .map((id) => {
      const label = KITCHEN.find((item) => item.id === id).label.toLowerCase();
      return id === "stovetop"
        ? `${label} with ${kitchen.burners} burners`
        : label;
    })
    .join(", ");
}

// Whether the person's own words say when they eat or how many are eating. A plan never
// carries a day, a time or a headcount the person didn't give: chomptron asks instead.
const WHEN_WORDS =
  /\b(today|tonight|tomorrow|this (morning|afternoon|evening|weekend)|noon|midnight|thanksgiving|christmas|easter|new year'?s)\b|\b(mon|tues?|wed(nes)?|thu(rs)?|fri|sat(ur)?|sun)(day)?\b(?!-)|\b\d{1,2}(:\d{2})?\s*(am|pm|a\.m\.|p\.m\.)|\bat \d{1,2}(:\d{2})?\b|\b\d{1,2}\/\d{1,2}\b|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{1,2}\b/i;
const PEOPLE_WORDS =
  /\b(for|feeds?|serves?|serving)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|a dozen)\b|\b\d+\s*(people|persons|guests|adults|kids|of us|servings|portions|folks)\b|\bfamily of \w+|\bjust (me|us two)\b/i;

function saysWhen(text) {
  return WHEN_WORDS.test(String(text || ""));
}

function saysPeople(text) {
  return PEOPLE_WORDS.test(String(text || ""));
}

const PREP_KINDS = ["thaw", "shop", "ahead", "other"];

// Work on days before the cooking day: a thaw, the shopping trip, a brine, a make-ahead dish.
// daysBefore counts back from the meal's day (0 is the meal's own day, before the chart starts).
function normalizePrep(raw) {
  const list = Array.isArray(raw) ? raw : [];
  const used = new Set();
  const prep = [];
  list.forEach((item, index) => {
    if (!item || typeof item !== "object" || prep.length >= 8) return;
    const name = cleanLine(item.name, 80);
    if (!name) return;
    let id = slug(item.id || name, `prep-${index + 1}`);
    while (used.has(id))
      id = slug(`${id}-${used.size + 1}`, `prep-${index + 1}`);
    used.add(id);
    prep.push({
      id,
      name,
      detail: cleanLine(item.detail, 240),
      daysBefore: Math.max(
        0,
        Math.min(14, Math.round(Number(item.daysBefore) || 0)),
      ),
      time: parseClock(item.time),
      kind: PREP_KINDS.includes(item.kind) ? item.kind : "other",
    });
  });
  return prep.sort(
    (a, b) =>
      b.daysBefore - a.daysBefore ||
      String(a.time || "").localeCompare(String(b.time || "")),
  );
}

function normalizeNotes(raw, max) {
  const list = Array.isArray(raw) ? raw : [];
  return list
    .map((line) => cleanLine(line, 200))
    .filter(Boolean)
    .slice(0, max);
}

function normalizeChart(raw) {
  const source = raw && raw.source === "translate" ? "translate" : "build";
  const incoming = Array.isArray(raw && raw.steps) ? raw.steps : [];
  const used = new Set();
  const steps = [];

  incoming.forEach((step, index) => {
    if (!step || typeof step !== "object") return;
    let id = slug(step.id || step.name, `step-${index + 1}`);
    while (used.has(id))
      id = slug(`${id}-${used.size + 1}`, `step-${index + 1}`);
    used.add(id);
    const startMinute = Math.max(0, Math.round(Number(step.startMinute) || 0));
    const durationMinutes = Math.max(
      1,
      Math.round(Number(step.durationMinutes) || 1),
    );
    steps.push({
      id,
      lane: cleanLine(step.lane, 24) || "Hands",
      name: cleanLine(step.name, 80) || "Step",
      startMinute,
      durationMinutes,
      doneTest: cleanLine(step.doneTest, 120) || "You say it is done",
      nudge:
        cleanLine(step.nudge, 180) ||
        cleanLine(step.name, 80) ||
        "Start this step.",
      tip: cleanLine(step.tip, 180),
      handsOn: step.handsOn !== false,
      cues: normalizeCues(step.cues, durationMinutes),
      after: (Array.isArray(step.after) ? step.after : [])
        .map((other) => slug(other, ""))
        .filter(Boolean)
        .slice(0, 4),
    });
    if (steps.length >= 16) return;
  });

  const servings = Math.max(
    1,
    Math.min(40, Math.round(Number(raw && raw.servings) || 0) || 2),
  );

  // "after" only keeps steps that exist and start earlier, so it can't loop.
  steps.forEach((step) => {
    step.after = step.after.filter((id) =>
      steps.some(
        (other) =>
          other.id === id &&
          other !== step &&
          other.startMinute <= step.startMinute,
      ),
    );
  });

  const mealAt = parseMealAt(raw && raw.mealAt);
  return {
    title: cleanLine(raw && raw.title, 80) || "Cook",
    summary: cleanLine(raw && raw.summary, 240),
    // A picked meal time decides the clock; the model's serveAt only matters without one.
    serveAt: mealAt ? mealAt.slice(11) : parseClock(raw && raw.serveAt),
    mealAt,
    sourceUrl: cleanUrl(raw && raw.sourceUrl),
    // What chomptron still has to ask: the person gave no day or time, or no headcount.
    ask: {
      when: Boolean(raw && raw.ask && raw.ask.when) && !mealAt,
      people: Boolean(raw && raw.ask && raw.ask.people),
    },
    diet: cleanLine(raw && raw.diet, 300),
    servings,
    products: normalizeProducts(raw && raw.products),
    prep: normalizePrep(raw && raw.prep),
    dietNotes: normalizeNotes(raw && raw.dietNotes, 6),
    assumptions: normalizeNotes(raw && raw.assumptions, 6),
    steps,
    source,
  };
}

// When a before-the-day task is due, once the meal has a date. Without a time it's that
// morning at 9.
function prepAt(chart, item) {
  const meal = mealDate(chart);
  if (!meal || !item) return null;
  const when = new Date(meal.getTime());
  when.setDate(when.getDate() - item.daysBefore);
  const [hour, minute] = (item.time || "09:00").split(":").map(Number);
  when.setHours(hour, minute, 0, 0);
  return when;
}

function normalizeCues(raw, durationMinutes) {
  const list = Array.isArray(raw) ? raw : [];
  const cues = [];
  for (const cue of list) {
    const text = cleanLine(
      typeof cue === "string" ? cue : cue && cue.text,
      160,
    );
    if (!text) continue;
    let after = Number(cue && cue.afterMinutes);
    if (!Number.isFinite(after)) after = 0;
    after = Math.max(0, Math.round(after * 10) / 10);
    if (after > durationMinutes) after = durationMinutes;
    cues.push({ afterMinutes: after, text });
    if (cues.length >= 4) break;
  }
  return cues;
}

function spanMinutes(chart) {
  return chart.steps.reduce(
    (max, step) => Math.max(max, step.startMinute + step.durationMinutes),
    0,
  );
}

function stepStatus(step, nowMinute, mark) {
  if (mark === "done") return "done";
  if (nowMinute < step.startMinute) return "waiting";
  if (mark !== "running") return "due";
  if (nowMinute > step.startMinute + step.durationMinutes) return "late";
  return "running";
}

// The step before this one on the same station that isn't done yet: the simmer can't start
// while the aromatics are still in that pot, whatever the clock says. Steps that overlap on a
// station (rice and chicken in two pots) don't block each other.
// A step can also name steps it needs first on other stations (roast after the cutting).
function blockedBy(chart, step, marks) {
  const needs = step.after || [];
  return (
    chart.steps
      .filter(
        (other) =>
          other !== step &&
          marks[other.id] !== "done" &&
          (needs.includes(other.id) ||
            (other.lane === step.lane &&
              other.startMinute < step.startMinute &&
              other.startMinute + other.durationMinutes <= step.startMinute)),
      )
      .sort((a, b) => b.startMinute - a.startMinute)[0] || null
  );
}

// stepStatus with the station order applied: a due step behind an unfinished one waits.
function statusIn(chart, step, nowMinute, marks) {
  const status = stepStatus(step, nowMinute, marks[step.id]);
  if (status === "due" && blockedBy(chart, step, marks)) return "waiting";
  return status;
}

function dueNudges(chart, nowMinute, marks) {
  return chart.steps
    .filter((step) => {
      const status = statusIn(chart, step, nowMinute, marks);
      return status === "due" || status === "late";
    })
    .map((step) => step.nudge);
}

function activeTip(chart, nowMinute, marks) {
  const hands = chart.steps.filter((step) => {
    if (!step.handsOn || !step.tip) return false;
    const status = stepStatus(step, nowMinute, marks[step.id]);
    if (status !== "running" && status !== "late") return false;
    const remaining = step.startMinute + step.durationMinutes - nowMinute;
    // A long bar stays quiet until the done test is close. A short bar keeps its tip.
    return step.durationMinutes <= 20 || remaining <= 15 || status === "late";
  });
  hands.sort((a, b) => b.startMinute - a.startMinute);
  return hands.length ? hands[0].tip : "";
}

// The latest clue whose moment has arrived on a running step.
// A flip at 1.5 minutes and a thaw that is its own bar share this path.
function activeCues(chart, nowMinute, marks) {
  const lines = [];
  for (const step of chart.steps) {
    const status = stepStatus(step, nowMinute, marks[step.id]);
    if (status !== "running" && status !== "late") continue;
    const into = nowMinute - step.startMinute;
    const reached = (step.cues || []).filter((cue) => into >= cue.afterMinutes);
    if (reached.length) lines.push(reached[reached.length - 1].text);
  }
  return lines;
}

function axisTick(span) {
  const target = Math.max(span / 4, 1);
  const choices = [1, 5, 15, 30, 60, 120, 360, 720, 1440];
  return choices.find((step) => step >= target) || 1440;
}

function elapsedMinutes(startedAt, now) {
  const start =
    startedAt instanceof Date ? startedAt.getTime() : Number(startedAt);
  const current = now instanceof Date ? now.getTime() : Number(now);
  if (!Number.isFinite(start) || !Number.isFinite(current)) return 0;
  return Math.floor((current - start) / 60000);
}

// Push bars that have not started and that were scheduled at or after a late bar's end.
function shiftRemaining(chart, nowMinute, marks) {
  const late = chart.steps.filter(
    (step) => stepStatus(step, nowMinute, marks[step.id]) === "late",
  );
  if (!late.length) return chart;
  const overrun = Math.max(
    ...late.map(
      (step) => nowMinute - (step.startMinute + step.durationMinutes),
    ),
  );
  const pivot = Math.min(
    ...late.map((step) => step.startMinute + step.durationMinutes),
  );
  return {
    ...chart,
    steps: chart.steps.map((step) => {
      const mark = marks[step.id];
      if (mark === "done" || mark === "running") return step;
      if (step.startMinute >= pivot) {
        return { ...step, startMinute: step.startMinute + overrun };
      }
      return step;
    }),
  };
}

// Keep finished bars put. Take new times only for steps the model still knows.
function mergeShift(original, incoming, marks) {
  const next = normalizeChart({
    ...original,
    ...incoming,
    source: original.source,
  });
  const incomingById = new Map(next.steps.map((step) => [step.id, step]));
  const steps = original.steps.map((step) => {
    if (marks[step.id] === "done") return step;
    return incomingById.get(step.id) || step;
  });
  return normalizeChart({ ...original, steps, source: original.source });
}

// The meal time the chart is aiming at: the picked date and time, or the next time the
// clock reads serveAt with room left to cook, or null for "whenever you start".
function serveDate(chart, now) {
  const meal = mealDate(chart);
  if (meal) return meal;
  if (!chart.serveAt) return null;
  const current = now instanceof Date ? new Date(now.getTime()) : new Date();
  current.setSeconds(0, 0);
  const [hour, minute] = chart.serveAt.split(":").map(Number);
  const serve = new Date(current.getTime());
  serve.setHours(hour, minute, 0, 0);
  const span = spanMinutes(chart) * 60000;
  // A chart can run longer than a day, so one day forward isn't always enough.
  while (serve.getTime() - span < current.getTime() - 60000) {
    serve.setDate(serve.getDate() + 1);
  }
  return serve;
}

function suggestedStart(chart, now) {
  const current = now instanceof Date ? new Date(now.getTime()) : new Date();
  current.setSeconds(0, 0);
  const serve = serveDate(chart, current);
  if (!serve) return current;
  // A 4 hr 1 min chart starts at 11:55, not 11:59: a start reads better on a round 5 minutes.
  const start = new Date(serve.getTime() - spanMinutes(chart) * 60000);
  start.setMinutes(Math.floor(start.getMinutes() / 5) * 5, 0, 0);
  return start;
}

function formatDuration(minutes) {
  const value = Math.max(0, Math.round(Number(minutes) || 0));
  const day = 1440;
  if (value >= day) {
    const days = Math.floor(value / day);
    const hours = Math.round((value % day) / 60);
    const dayLabel = days === 1 ? "1 day" : `${days} days`;
    if (!hours || hours >= 24) return dayLabel;
    return `${dayLabel} ${hours === 1 ? "1 hr" : `${hours} hr`}`;
  }
  const hours = Math.floor(value / 60);
  const mins = value % 60;
  if (hours && mins) return `${hours} hr ${mins} min`;
  if (hours) return hours === 1 ? "1 hr" : `${hours} hr`;
  return mins === 1 ? "1 min" : `${mins} min`;
}

const ChompPlan = {
  normalizeChart,
  spanMinutes,
  stepStatus,
  statusIn,
  blockedBy,
  dueNudges,
  activeTip,
  activeCues,
  axisTick,
  elapsedMinutes,
  shiftRemaining,
  mergeShift,
  suggestedStart,
  serveDate,
  formatDuration,
  parseClock,
  parseMealAt,
  mealDate,
  prepAt,
  SECTIONS,
  KITCHEN,
  DEFAULT_KITCHEN,
  normalizeKitchen,
  describeKitchen,
  saysWhen,
  saysPeople,
};

if (typeof module === "object" && module.exports) {
  module.exports = ChompPlan;
}
globalThis.ChompPlan = ChompPlan;
