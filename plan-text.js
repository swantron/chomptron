// A plan as plain text, for an assistant calling chomptron over MCP: what to do before the
// day, the cooking day with clock times when the meal time is known, what goes in at each
// step, and a chomptron.com link that opens the same plan ready to cook.

const zlib = require("zlib");
const { spanMinutes, formatDuration } = require("./plan");

const SITE = "https://chomptron.com";
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// The share link the website makes: base64 of the plan's JSON in the hash, so the plan never
// touches the server when it's opened.
function shareLink(chart) {
  const payload = Buffer.from(JSON.stringify(chart), "utf8").toString("base64");
  return `${SITE}/#plan=${encodeURIComponent(payload)}`;
}

// The recipe link the website makes when a cook shares a recipe: the text, the page it came
// from, the cook's own steps, deflated (raw) into the hash and base64url'd with a "z" in front.
// The browser reads it with DecompressionStream("deflate-raw") and saves the recipe to that
// browser's recipes, source cited. Nothing is stored on the server.
function recipeLink({ text, url = null, kind = "paste", adds = [] }) {
  const data = {
    v: 1,
    text: String(text || ""),
    url: url || null,
    kind,
    marks: [],
    adds: adds.map((step) => String(step).trim()).filter(Boolean),
  };
  const packed = zlib
    .deflateRawSync(Buffer.from(JSON.stringify(data), "utf8"))
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  return `${SITE}/#recipe=z${packed}`;
}

// Wall-clock arithmetic in UTC fields, so "2026-12-07T18:00" stays 6:00 PM whatever the
// server's time zone is.
function wallMs(text) {
  const match = String(text || "").match(
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/,
  );
  if (!match) return null;
  const [, y, mo, d, h, mi] = match.map(Number);
  return Date.UTC(y, mo - 1, d, h, mi);
}

function clockText(ms, withDay = true) {
  const date = new Date(ms);
  const hours = date.getUTCHours();
  const time = `${hours % 12 || 12}:${String(date.getUTCMinutes()).padStart(2, "0")} ${hours < 12 ? "AM" : "PM"}`;
  return withDay ? `${DAYS[date.getUTCDay()]} ${time}` : time;
}

function planText(chart, link) {
  const span = spanMinutes(chart);
  const mealMs = wallMs(chart.mealAt);
  const startMs = mealMs === null ? null : mealMs - span * 60000;
  const lines = [chart.title];
  if (chart.summary) lines.push(chart.summary);
  // A recipe with no "serves" number (a loaf, a tray of cookies) makes its own batch.
  const scale = chart.scale;
  const amount =
    scale && scale.stated === false
      ? scale.factor && scale.factor !== 1
        ? `${scale.factor} times the recipe's batch`
        : "The recipe's own batch"
      : `${chart.servings} ${chart.servings === 1 ? "serving" : "servings"}${chart.ask.people ? " (assumed)" : ""}`;
  lines.push(`${amount} · ${formatDuration(span)} of cooking`);
  if (mealMs !== null) {
    lines.push(
      `Eat ${clockText(mealMs)}. Start cooking ${clockText(startMs)}.`,
    );
  }
  lines.push(
    "",
    `Open it in chomptron to cook it: timers, a chime when each step is due, and the next move on screen. ${link}`,
  );

  const needs = [];
  if (chart.ask.when && mealMs === null) {
    needs.push("when they eat (pass mealAt, and now for a day like Sunday)");
  }
  if (chart.ask.people) needs.push("how many people (pass people)");
  if (needs.length) {
    lines.push(
      "",
      `Still needed: ${needs.join("; ")}. Ask the person and call plan_cook again, or they can answer in chomptron.`,
    );
  }

  if (chart.dishes.length > 1) {
    lines.push("", "Menu:");
    chart.dishes.forEach((dish) => {
      const when = dish.before
        ? ` (out ${formatDuration(dish.before)} before the meal)`
        : "";
      lines.push(`- ${dish.name}${when}${dish.note ? `. ${dish.note}` : ""}`);
    });
  }

  if (chart.dietNotes.length) {
    lines.push("", "Adjusted:");
    chart.dietNotes.forEach((note) => lines.push(`- ${note}`));
  }
  if (chart.assumptions.length) {
    lines.push("", "Check:");
    chart.assumptions.forEach((note) => lines.push(`- ${note}`));
  }

  const prep = chart.prep.filter((item) => item.kind !== "shop");
  if (prep.length) {
    lines.push("", "Before the day:");
    prep.forEach((item) => {
      let when;
      if (mealMs !== null) {
        const day = new Date(mealMs);
        day.setUTCDate(day.getUTCDate() - item.daysBefore);
        const [h, m] = (item.time || "09:00").split(":").map(Number);
        day.setUTCHours(h, m);
        when = clockText(day.getTime());
      } else {
        when =
          item.daysBefore === 0
            ? "Meal day"
            : item.daysBefore === 1
              ? "Day before"
              : `${item.daysBefore} days before`;
      }
      lines.push(
        `- ${when}: ${item.name}.${item.detail ? ` ${item.detail}` : ""}`,
      );
    });
  }

  lines.push("", "Cooking day:");
  const dishName = (id) => {
    const dish = chart.dishes.find((d) => d.id === id);
    return dish ? `${dish.name}: ` : "";
  };
  [...chart.steps]
    .sort((a, b) => a.startMinute - b.startMinute)
    .forEach((step) => {
      const at =
        startMs !== null
          ? clockText(startMs + step.startMinute * 60000, false)
          : step.startMinute
            ? `+${formatDuration(step.startMinute)}`
            : "Start";
      lines.push(
        `- ${at}, ${step.lane}: ${dishName(step.dish)}${step.name} (${formatDuration(step.durationMinutes)}). ${step.nudge} Done when ${step.doneTest.charAt(0).toLowerCase()}${step.doneTest.slice(1)}.`,
      );
      if (step.adds.length) lines.push(`  Add: ${step.adds.join(", ")}`);
      if (step.tip) lines.push(`  Tip: ${step.tip}`);
    });

  if (chart.products.length) {
    lines.push("", "Ingredients:");
    chart.products.forEach((item) =>
      lines.push(`- ${item.name}${item.amount ? `: ${item.amount}` : ""}`),
    );
  }
  return lines.join("\n");
}

module.exports = { planText, shareLink, recipeLink, wallMs, clockText };
