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
    const have =
      typeof item === "object" && item && item.have === false ? false : true;
    products.push({ name, have });
    if (products.length >= 24) break;
  }
  return products;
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
    });
    if (steps.length >= 16) return;
  });

  const servings = Math.max(
    1,
    Math.min(40, Math.round(Number(raw && raw.servings) || 0) || 2),
  );

  return {
    title: cleanLine(raw && raw.title, 80) || "Cook",
    summary: cleanLine(raw && raw.summary, 240),
    serveAt: parseClock(raw && raw.serveAt),
    servings,
    products: normalizeProducts(raw && raw.products),
    steps,
    source,
  };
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

function dueNudges(chart, nowMinute, marks) {
  return chart.steps
    .filter((step) => {
      const status = stepStatus(step, nowMinute, marks[step.id]);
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

function suggestedStart(chart, now) {
  const current = now instanceof Date ? new Date(now.getTime()) : new Date();
  current.setSeconds(0, 0);
  if (!chart.serveAt) return current;
  const [hour, minute] = chart.serveAt.split(":").map(Number);
  const serve = new Date(current.getTime());
  serve.setHours(hour, minute, 0, 0);
  let start = new Date(serve.getTime() - spanMinutes(chart) * 60000);
  if (start.getTime() < current.getTime() - 60000) {
    serve.setDate(serve.getDate() + 1);
    start = new Date(serve.getTime() - spanMinutes(chart) * 60000);
  }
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
  dueNudges,
  activeTip,
  activeCues,
  axisTick,
  elapsedMinutes,
  shiftRemaining,
  mergeShift,
  suggestedStart,
  formatDuration,
  parseClock,
};

if (typeof module === "object" && module.exports) {
  module.exports = ChompPlan;
}
globalThis.ChompPlan = ChompPlan;
