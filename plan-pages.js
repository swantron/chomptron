// Public pages for the hand-checked example plans, so a search for "Christmas prime rib
// timeline" lands on a real plan. Rendered from examples/*.json on the server, so the
// timeline is in the HTML and always matches what the app opens.

const fs = require("fs");
const path = require("path");
const { normalizeChart, spanMinutes, formatDuration } = require("./plan");

const SITE = "https://chomptron.com";

// The words around each plan. The plan itself comes from the example file.
const PAGES = {
  "christmas-dinner": {
    heading: "Christmas prime rib dinner: a timeline for one oven",
    description:
      "A minute-by-minute timeline for prime rib, roast potatoes and Brussels sprouts on Christmas, built for a single home oven. Start at 1 PM, eat at 6.",
    intro: [
      "The hard part of a holiday roast isn't the recipe. It's one oven: the prime rib wants 250 F for hours, and the potatoes want 475 F at the end.",
      "This plan slow-roasts the rib first, rests it under foil while the oven heats up, roasts the potatoes and sprouts together, then puts the rib back in for a ten-minute crust while the jus reduces on the stove. The cheese board goes out with drinks an hour before, and dessert is made the day before.",
      "Times assume an 8 lb, 4-bone roast and dinner at 6 PM for 8.",
    ],
  },
  enchiladas: {
    heading:
      "Chicken enchiladas, Mexican rice and a chopped salad: a weeknight timeline",
    description:
      "Chicken enchiladas in the oven, Mexican rice in the Instant Pot and a chopped salad with lime dressing, timed to finish together. Start at 5:15, eat at 6:30.",
    intro: [
      "Three dishes and one cook: the enchiladas need the oven, the rice needs the Instant Pot, and the salad needs your hands, so each one runs while the others wait.",
      "The filling cooks while the oven heats. Once the enchiladas are in, the rice goes under pressure and you chop the salad. The rice releases on its own while the enchiladas rest, and the avocado is cut last so it stays green.",
      "Times assume a store-bought rotisserie chicken and dinner at 6:30 PM for 4.",
    ],
  },
  "spaghetti-and-meatballs": {
    heading:
      "Spaghetti and meatballs with garlic bread and Caesar salad: a dinner timeline",
    description:
      "Meatballs browned in the oven and finished in sauce, spaghetti timed to the sauce, garlic bread and a Caesar salad, all on the table together. Start at 5:20, eat at 6:30.",
    intro: [
      "The hard part of spaghetti night is the pasta: it has to come out of the water when the sauce is ready, not 15 minutes before.",
      "The meatballs brown in a 425 F oven while the sauce starts on the stove, then finish simmering in it. The water goes on while you make the salad, the garlic bread uses the same hot oven, and the spaghetti drains straight into the sauce.",
      "Times assume dinner at 6:30 PM for 4.",
    ],
  },
  "pancake-breakfast": {
    heading:
      "Pancake breakfast timeline: pancakes, bacon, eggs and fruit, all hot at once",
    description:
      "Buttermilk pancakes, oven-baked bacon, scrambled eggs and a fruit salad, timed so nothing goes cold. Start at 8:05, eat at 9.",
    intro: [
      "Breakfast for four is a timing problem: the pancakes hold the stove the longest, and scrambled eggs are only good for a few minutes.",
      "The bacon bakes in the oven so it doesn't need a burner. The batter rests while you cut the fruit, the pancakes cook in batches, and the eggs go into the same pan last so they reach the table soft.",
      "Times assume breakfast at 9 AM for 4.",
    ],
  },
  "roast-chicken": {
    heading:
      "Roast chicken dinner timeline: chicken, potatoes, green beans and gravy",
    description:
      "Roast chicken, crispy potatoes, garlicky green beans and pan gravy, timed to land together from one oven. Start at 4:10, eat at 6.",
    intro: [
      "Chicken and potatoes share a 425 F oven, so the potatoes go in 35 minutes after the bird and finish while it rests.",
      "The gravy and the green beans use the stovetop during the rest, and everything reaches the table together. The chicken is salted the night before.",
      "Times assume a 4 lb chicken and dinner at 6 PM for 4.",
    ],
  },
};

function escape(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function clock(totalMinutes) {
  const minutes = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const hours = Math.floor(minutes / 60);
  return `${hours % 12 || 12}:${String(minutes % 60).padStart(2, "0")} ${hours < 12 ? "AM" : "PM"}`;
}

function dayLabel(daysBefore) {
  if (daysBefore === 0) return "That day";
  if (daysBefore === 1) return "The day before";
  return `${["", "", "Two", "Three", "Four", "Five"][daysBefore] || daysBefore} days before`;
}

function loadPlan(slug) {
  if (!Object.prototype.hasOwnProperty.call(PAGES, slug)) return null;
  const file = path.join(__dirname, "examples", `${slug}.json`);
  return normalizeChart(JSON.parse(fs.readFileSync(file, "utf8")));
}

function planPage(slug) {
  const chart = loadPlan(slug);
  if (!chart) return null;
  const page = PAGES[slug];
  const [h, m] = (chart.serveAt || "18:00").split(":").map(Number);
  const serve = h * 60 + m;
  const span = spanMinutes(chart);
  const start = serve - span;
  const dishName = (id) => {
    const dish = chart.dishes.find((d) => d.id === id);
    return dish ? dish.name : "";
  };
  const open = `/?example=${encodeURIComponent(slug)}`;

  const prep = chart.prep
    .filter((item) => item.kind !== "shop")
    .map(
      (item) =>
        `<li><strong>${escape(dayLabel(item.daysBefore))}, ${escape(clock(Number(item.time.slice(0, 2)) * 60 + Number(item.time.slice(3))))}:</strong> ${escape(item.name)}. ${escape(item.detail)}</li>`,
    )
    .join("\n");

  const steps = [...chart.steps]
    .sort((a, b) => a.startMinute - b.startMinute)
    .map((step) => {
      const dish = dishName(step.dish);
      const adds = step.adds.length
        ? `<p class="adds">Add: ${escape(step.adds.join(", "))}</p>`
        : "";
      const tip = step.tip ? `<p class="tip">${escape(step.tip)}</p>` : "";
      return `<li>
  <time>${escape(clock(start + step.startMinute))}</time>
  <div>
    <h3>${escape(step.name)} <span>${escape(formatDuration(step.durationMinutes))}${dish ? ` · ${escape(dish)}` : ""}</span></h3>
    <p>${escape(step.nudge)} Done when ${escape(step.doneTest.charAt(0).toLowerCase() + step.doneTest.slice(1))}.</p>
    ${adds}${tip}
  </div>
</li>`;
    })
    .join("\n");

  const menu = chart.dishes.length
    ? `<h2>The menu</h2>\n<ul>${chart.dishes
        .map(
          (dish) =>
            `<li>${escape(dish.name)}${dish.before ? `, out ${escape(formatDuration(dish.before))} before dinner` : ""}${dish.note ? `. ${escape(dish.note)}` : ""}</li>`,
        )
        .join("")}</ul>`
    : "";

  const products = chart.products
    .map(
      (item) =>
        `<li>${escape(item.name)}${item.amount ? `: ${escape(item.amount)}` : ""}</li>`,
    )
    .join("");

  const url = `${SITE}/plans/${slug}`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(page.heading)} | chomptron</title>
<meta name="description" content="${escape(page.description)}">
<link rel="canonical" href="${url}">
<meta property="og:title" content="${escape(page.heading)}">
<meta property="og:description" content="${escape(page.description)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${SITE}/chomptron_512x512.png">
<link rel="icon" href="/favicon.ico">
<style>
:root { color-scheme: light dark; --text: #1f160f; --muted: #6b5444; --line: #eadfd5; --accent: #f06a1d; --card: #fff8f1; }
@media (prefers-color-scheme: dark) { :root { --text: #f4ede6; --muted: #b9a596; --line: #3a2f27; --card: #221a14; } body { background: #15100c; } }
body { margin: 0; font: 17px/1.55 system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--text); }
main { max-width: 760px; margin: 0 auto; padding: 24px 20px 60px; }
a { color: var(--accent); }
.brand { display: flex; align-items: center; gap: 10px; font-weight: 800; text-decoration: none; font-size: 1.2rem; }
h1 { font-size: 2rem; line-height: 1.15; margin: 28px 0 12px; }
h2 { margin: 36px 0 12px; font-size: 1.3rem; }
.facts { color: var(--muted); font-weight: 600; }
.cta { display: inline-block; margin: 14px 0 4px; padding: 13px 22px; border-radius: 12px; background: var(--accent); color: #fff; font-weight: 700; text-decoration: none; }
.steps { list-style: none; padding: 0; margin: 0; }
.steps li { display: grid; grid-template-columns: 84px 1fr; gap: 12px; padding: 14px 0; border-top: 1px solid var(--line); }
.steps time { font-weight: 800; font-variant-numeric: tabular-nums; }
.steps h3 { margin: 0 0 4px; font-size: 1.05rem; }
.steps h3 span { font-weight: 500; color: var(--muted); font-size: 0.9rem; }
.steps p { margin: 0 0 4px; }
.adds { font-weight: 600; }
.tip { color: var(--muted); }
.prep li, .menu li { margin-bottom: 8px; }
.note { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 14px 16px; }
footer { margin-top: 40px; color: var(--muted); font-size: 0.9rem; }
</style>
</head>
<body>
<main>
<a class="brand" href="/"><img src="/chomptron_64x64.png" alt="" width="36" height="36">chomptron</a>
<h1>${escape(page.heading)}</h1>
<p class="facts">${escape(chart.servings)} servings · ${escape(formatDuration(span))} of cooking · start ${escape(clock(start))}, eat ${escape(clock(serve))}</p>
${page.intro.map((line) => `<p>${escape(line)}</p>`).join("\n")}
<a class="cta" href="${open}">Open this plan in chomptron</a>
<p class="facts">Change the day, the time or the headcount, then cook it with a timer and a chime for every step.</p>
${menu}
${prep ? `<h2>Before the day</h2>\n<ul class="prep">${prep}</ul>` : ""}
<h2>The cooking day</h2>
<ol class="steps">
${steps}
</ol>
<h2>Ingredients</h2>
<ul>${products}</ul>
<p class="note">Have a different menu, or a second oven? <a href="/">Plan your own</a>: paste the recipes or name the dishes, and chomptron fits them into your kitchen.</p>
<footer>chomptron plans the cook, then calls every step. <a href="/plans">More example plans</a></footer>
</main>
</body>
</html>`;
}

function plansIndex() {
  const items = Object.entries(PAGES)
    .map(
      ([slug, page]) =>
        `<li><a href="/plans/${slug}">${escape(page.heading)}</a><p>${escape(page.description)}</p></li>`,
    )
    .join("\n");
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Example cooking timelines | chomptron</title>
<meta name="description" content="Hand-checked cooking timelines for holiday and weeknight dinners, timed for a home kitchen with one oven.">
<link rel="canonical" href="${SITE}/plans">
<link rel="icon" href="/favicon.ico">
<style>
:root { color-scheme: light dark; }
body { margin: 0; font: 17px/1.55 system-ui, -apple-system, "Segoe UI", sans-serif; }
main { max-width: 760px; margin: 0 auto; padding: 24px 20px 60px; }
a { color: #f06a1d; }
li { margin-bottom: 18px; }
li p { margin: 4px 0 0; }
</style>
</head>
<body>
<main>
<a href="/"><strong>chomptron</strong></a>
<h1>Example cooking timelines</h1>
<ul>
${items}
</ul>
<p><a href="/">Plan your own</a></p>
</main>
</body>
</html>`;
}

module.exports = { planPage, plansIndex, PAGES };
