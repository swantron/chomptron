// Public pages for the hand-checked example plans, so a search for "Christmas prime rib
// timeline" lands on a real plan. Rendered from examples/*.json on the server, so the
// timeline is in the HTML and always matches what the app opens.

const fs = require("fs");
const path = require("path");
const { normalizeChart, spanMinutes, formatDuration } = require("./plan");

const SITE = "https://chomptron.com";

// The words around each plan. The plan itself comes from the example file. updated is the
// day the plan or its words last changed: it's the page's lastmod in the sitemap.
const PAGES = {
  "christmas-dinner": {
    updated: "2026-12-27",
    group: "holiday",
    on: [12, 25],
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
    updated: "2026-12-27",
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
    updated: "2026-12-27",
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
    updated: "2026-12-27",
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
  "christmas-ham": {
    updated: "2026-12-27",
    group: "holiday",
    on: [12, 25],
    heading: "Christmas ham dinner: a timeline for one oven",
    description:
      "A glazed spiral ham, scalloped potatoes, green beans with toasted almonds and warm rolls, timed for one home oven. Start a little after 2, eat at 5.",
    intro: [
      "A spiral ham is already cooked, so the work is heating it through without drying it out, while the scalloped potatoes need the same oven for well over an hour.",
      "Both go in at 325 F, the ham sealed under foil. When the ham reaches 135 F it gets the glaze, the oven goes up to 400 F, and the glaze sets while the potatoes brown on top. The ham rests while the green beans boil and the rolls warm.",
      "Times assume an 8 lb half ham out of the fridge for an hour, and dinner at 5 PM for 8.",
    ],
  },
  "christmas-morning": {
    updated: "2026-12-27",
    group: "holiday",
    on: [12, 25],
    heading:
      "Christmas morning breakfast timeline: cinnamon rolls, egg casserole and bacon",
    description:
      "Overnight cinnamon rolls and a sausage and egg casserole made the night before, oven bacon and a fruit salad, all ready together. Start at 7:25, eat at 9:30.",
    intro: [
      "Christmas morning is no time to be making dough. The work happens the night before: the cinnamon rolls are shaped and chilled, and the casserole soaks overnight.",
      "In the morning the rolls rise on the counter while the casserole bakes. The rolls share the 350 F oven, then the bacon takes their rack. The rolls are iced while warm, and the casserole rests while the bacon finishes.",
      "Times assume breakfast at 9:30 AM for 6.",
    ],
  },
  "new-years-eve": {
    updated: "2026-12-27",
    group: "holiday",
    on: [12, 31],
    heading: "New Year's Eve dinner for two: steak and lobster, timed together",
    description:
      "Pan-seared filet mignon, broiled lobster tails with garlic butter, twice-baked potatoes and asparagus, all on the plate at once. Start at 6:26, eat at 7:30.",
    intro: [
      "Steak and lobster both cook in minutes and both suffer if they wait, so the trick is the order: the steaks rest while the lobster broils.",
      "The twice-baked potatoes are made the day before and reheat at 425 F while you prep the lobster and asparagus. The steaks sear on the stove and finish in the same oven, then the broiler takes the lobster and asparagus while the steaks rest under garlic butter.",
      "Times assume 8 oz filets about 1 1/2 inches thick, 6 oz lobster tails, and dinner at 7:30 PM for 2.",
    ],
  },
  "roast-chicken": {
    updated: "2026-12-27",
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

// The same colors as the app's chart: one per dish, and a stone gray for a step two dishes share.
const DISH_COLORS = ["#f06a1d", "#2f7dd1", "#2e9b5f", "#9b59b6", "#c99412"];
const SHARED_COLOR = "#9a8a7e";

// The cooking day as bars, the picture the app opens with: each step where it falls between
// the start and dinner, colored by its dish. The list under it says the same in words, so
// screen readers skip the picture.
function timelineFigure(chart, start, span) {
  if (!span) return "";
  const percent = (minutes) => ((minutes / span) * 100).toFixed(2);
  const step = [15, 30, 60, 120].find((each) => span / each <= 6) || 180;
  // The start is always labeled; a round time too close to it is left off.
  const ticks = [
    `<span style="left:0%">${escape(clock(start).replace(":00", ""))}</span>`,
  ];
  for (
    let at = Math.ceil(start / step) * step;
    at <= start + span;
    at += step
  ) {
    if (at - start < span * 0.12) continue;
    // Close to the start it fits a laptop's width but not a phone's.
    const near = at - start < span * 0.25 ? ' class="g-near"' : "";
    ticks.push(
      `<span${near} style="left:${percent(at - start)}%">${escape(clock(at).replace(":00", ""))}</span>`,
    );
  }
  const color = (dishId) => {
    if (!chart.dishes.length) return DISH_COLORS[0];
    const index = chart.dishes.findIndex((dish) => dish.id === dishId);
    return index < 0 ? SHARED_COLOR : DISH_COLORS[index % DISH_COLORS.length];
  };
  const rows = [...chart.steps]
    .sort((a, b) => a.startMinute - b.startMinute)
    .map(
      (item) =>
        `<li><span class="g-name">${escape(item.name)}</span><span class="g-track"><i style="left:${percent(item.startMinute)}%;width:max(6px, ${percent(item.durationMinutes)}%);background:${color(item.dish)}"></i></span></li>`,
    )
    .join("\n");
  const legend = chart.dishes.length
    ? `<p class="g-legend">${chart.dishes
        .map(
          (dish, index) =>
            `<span><i style="background:${DISH_COLORS[index % DISH_COLORS.length]}"></i>${escape(dish.name)}</span>`,
        )
        .join("")}</p>`
    : "";
  return `<figure class="gantt" aria-hidden="true">
${legend}
<div class="g-axis">${ticks.join("")}</div>
<ol>
${rows}
</ol>
</figure>`;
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
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon.ico" sizes="any">
<style>
@font-face { font-family: "Newsreader"; font-style: normal; font-weight: 400 700; font-display: swap; src: url("/fonts/newsreader-latin.woff2") format("woff2"); }
@font-face { font-family: "Source Sans 3"; font-style: normal; font-weight: 400 700; font-display: swap; src: url("/fonts/source-sans-3-latin.woff2") format("woff2"); }
:root { color-scheme: dark; --text: #f7f2eb; --muted: #c4bbb1; --line: #3a332c; --accent: #f97316; --card: #1a1714; --paper: #0c0b0a; --track: #2a2520; }
@media (prefers-color-scheme: light) { :root { color-scheme: light; --text: #1c1712; --muted: #5a5047; --line: #d9cfc1; --accent: #c2410c; --card: #fffdf9; --paper: #f7f3ec; --track: #ebe3d6; } a.cta { background: #f97316; } }
body { margin: 0; font: 17px/1.55 "Source Sans 3", system-ui, sans-serif; color: var(--text); background: var(--paper); }
main { max-width: 760px; margin: 0 auto; padding: 24px 20px 60px; }
a { color: var(--accent); }
.brand { display: flex; align-items: center; gap: 10px; font-family: "Newsreader", Georgia, serif; font-weight: 600; text-decoration: none; font-size: 1.35rem; color: var(--text); }
.brand i { width: 36px; height: 36px; background: url("/favicon.svg") center / contain no-repeat; }
h1 { font-family: "Newsreader", Georgia, serif; font-weight: 600; font-size: 2.15rem; line-height: 1.15; margin: 28px 0 12px; letter-spacing: -0.03em; }
@media (max-width: 600px) { h1 { font-size: 1.65rem; } }
h2 { margin: 36px 0 12px; font-family: "Newsreader", Georgia, serif; font-weight: 600; font-size: 1.4rem; }
.facts { color: var(--muted); font-weight: 600; }
.cta { display: inline-block; margin: 14px 0 4px; padding: 12px 20px; border-radius: 8px; background: var(--accent); color: #1a0f08; font-weight: 700; text-decoration: none; }
.steps { list-style: none; padding: 0; margin: 0; }
.steps li { display: grid; grid-template-columns: 84px 1fr; gap: 12px; padding: 14px 0; border-top: 1px solid var(--line); }
.steps time { font-weight: 700; font-variant-numeric: tabular-nums; }
.steps h3 { margin: 0 0 4px; font-size: 1.05rem; }
.steps h3 span { font-weight: 500; color: var(--muted); font-size: 0.9rem; }
.steps p { margin: 0 0 4px; }
.adds { font-weight: 600; }
.tip { color: var(--muted); }
.prep li, .menu li { margin-bottom: 8px; }
.note { background: var(--card); border: 1px solid var(--line); border-radius: 8px; padding: 14px 16px; }
footer { margin-top: 40px; color: var(--muted); font-size: 0.9rem; }
.gantt { margin: 0 0 24px; padding: 16px; background: var(--card); border: 1px solid var(--line); border-radius: 10px; }
.gantt ol { list-style: none; margin: 0; padding: 0; }
.gantt li { display: grid; grid-template-columns: minmax(0, 15rem) 1fr; gap: 12px; align-items: center; padding: 3px 0; }
.g-name { font-size: 0.85rem; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.g-track { position: relative; height: 16px; background: var(--track); border-radius: 4px; }
.g-track i { position: absolute; top: 0; bottom: 0; border-radius: 4px; }
.g-axis { position: relative; height: 18px; margin-left: calc(min(15rem, 40%) + 12px); font-size: 0.75rem; color: var(--muted); font-variant-numeric: tabular-nums; }
.g-axis span { position: absolute; transform: translateX(-50%); white-space: nowrap; }
.g-axis span:first-child { transform: none; }
.g-axis span:last-child { transform: translateX(-100%); }
.g-legend { display: flex; flex-wrap: wrap; gap: 6px 14px; margin: 0 0 10px; font-size: 0.85rem; }
.g-legend i { display: inline-block; width: 10px; height: 10px; margin-right: 6px; border-radius: 50%; }
@media (max-width: 600px) {
  .gantt { padding: 12px; }
  .gantt li { grid-template-columns: 1fr; gap: 2px; padding: 4px 0; }
  .g-axis { margin-left: 0; }
  .g-axis .g-near { display: none; }
}
</style>
</head>
<body>
<main>
<a class="brand" href="/"><i aria-hidden="true"></i>chomptron</a>
<h1>${escape(page.heading)}</h1>
<p class="facts">${escape(chart.servings)} servings · ${escape(formatDuration(span))} of cooking · start ${escape(clock(start))}, eat ${escape(clock(serve))}</p>
${page.intro.map((line) => `<p>${escape(line)}</p>`).join("\n")}
<a class="cta" href="${open}">${slug === "roast-chicken" ? "Open the recipe and its plan" : "Open this plan in chomptron"}</a>
<p class="facts">Change the day, the time or the headcount, then cook it with a timer and a chime for every step.</p>
${menu}
<h2>Ingredients</h2>
<ul>${products}</ul>
${prep ? `<h2>Before the day</h2>\n<ul class="prep">${prep}</ul>` : ""}
<h2>The cooking day</h2>
${timelineFigure(chart, start, span)}
<ol class="steps">
${steps}
</ol>
${related(slug)}
<p class="note">Have a different menu, or a second oven? <a href="/">Plan your own</a>: paste the recipes or name the dishes, and chomptron fits them into your kitchen.</p>
<footer>chomptron plans the cook, then calls every step. <a href="/plans">More example plans</a></footer>
</main>
</body>
</html>`;
}

// A holiday page links the other holiday plans: someone planning Christmas dinner may be
// planning Christmas morning too.
function related(slug) {
  const group = PAGES[slug].group;
  if (!group) return "";
  const others = Object.entries(PAGES).filter(
    ([other, page]) => other !== slug && page.group === group,
  );
  if (!others.length) return "";
  return `<h2>More holiday plans</h2>
<ul>${others.map(([other, page]) => `<li><a href="/plans/${other}">${escape(page.heading)}</a></li>`).join("")}</ul>`;
}

// Days until a holiday's next date, counting today as 0.
function daysUntil([month, day], now) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let date = new Date(now.getFullYear(), month - 1, day);
  if (date < today) date = new Date(now.getFullYear() + 1, month - 1, day);
  return Math.round((date - today) / 86400000);
}

// The holiday that's coming leads, and the holidays lead the page only in their season: on
// Dec 26 New Year's Eve is first and Christmas is last, and in March the weeknights come first.
function plansIndex(now = new Date()) {
  const item = ([slug, page]) =>
    `<li><a href="/plans/${slug}">${escape(page.heading)}</a><p>${escape(page.description)}</p></li>`;
  const entries = Object.entries(PAGES);
  const holiday = entries
    .filter(([, page]) => page.group === "holiday")
    .sort(([, a], [, b]) => daysUntil(a.on, now) - daysUntil(b.on, now));
  const everyday = entries.filter(([, page]) => page.group !== "holiday");
  const holidays = `<h2>Holidays</h2>
<ul>
${holiday.map(item).join("\n")}
</ul>`;
  const nights = `<h2>Any night</h2>
<ul>
${everyday.map(item).join("\n")}
</ul>`;
  const soon = holiday.length && daysUntil(holiday[0][1].on, now) <= 45;
  const items = soon ? `${holidays}\n${nights}` : `${nights}\n${holidays}`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Example cooking timelines | chomptron</title>
<meta name="description" content="Hand-checked cooking timelines for holiday and weeknight dinners, timed for a home kitchen with one oven.">
<link rel="canonical" href="${SITE}/plans">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon.ico" sizes="any">
<style>
@font-face { font-family: "Newsreader"; font-style: normal; font-weight: 400 700; font-display: swap; src: url("/fonts/newsreader-latin.woff2") format("woff2"); }
@font-face { font-family: "Source Sans 3"; font-style: normal; font-weight: 400 700; font-display: swap; src: url("/fonts/source-sans-3-latin.woff2") format("woff2"); }
:root { color-scheme: dark; --text: #f7f2eb; --muted: #c4bbb1; --accent: #f97316; --paper: #0c0b0a; }
@media (prefers-color-scheme: light) { :root { color-scheme: light; --text: #1c1712; --muted: #5a5047; --accent: #c2410c; --paper: #f7f3ec; } }
body { margin: 0; font: 17px/1.55 "Source Sans 3", system-ui, sans-serif; color: var(--text); background: var(--paper); }
main { max-width: 760px; margin: 0 auto; padding: 24px 20px 60px; }
a { color: var(--accent); }
h1 { font-family: "Newsreader", Georgia, serif; font-weight: 600; letter-spacing: -0.03em; }
.brand { display: flex; align-items: center; gap: 10px; font-family: "Newsreader", Georgia, serif; font-weight: 600; text-decoration: none; font-size: 1.35rem; color: var(--text); }
.brand i { width: 36px; height: 36px; background: url("/favicon.svg") center / contain no-repeat; }
li { margin-bottom: 18px; }
li p { margin: 4px 0 0; color: var(--muted); }
</style>
</head>
<body>
<main>
<a class="brand" href="/"><i aria-hidden="true"></i>chomptron</a>
<h1>Example cooking timelines</h1>
${items}
<p><a href="/">Plan your own</a></p>
</main>
</body>
</html>`;
}

// The sitemap, built from PAGES so a new example can't be left out. The fixed pages keep
// their own dates; bump one when that page changes.
const FIXED_PAGES = [
  { path: "", updated: "2026-12-27", changefreq: "weekly", priority: "1.0" },
  {
    path: "/privacy",
    updated: "2026-12-21",
    changefreq: "yearly",
    priority: "0.3",
  },
  {
    path: "/terms",
    updated: "2026-12-21",
    changefreq: "yearly",
    priority: "0.3",
  },
  {
    path: "/llms.txt",
    updated: "2026-12-17",
    changefreq: "monthly",
    priority: "0.5",
  },
];

function sitemapXml() {
  const examples = Object.entries(PAGES).map(([slug, page]) => ({
    path: `/plans/${slug}`,
    updated: page.updated,
    changefreq: "yearly",
    priority: "0.8",
  }));
  const newest = examples
    .map((e) => e.updated)
    .sort()
    .pop();
  const urls = [
    ...FIXED_PAGES,
    { path: "/plans", updated: newest, changefreq: "monthly", priority: "0.7" },
    ...examples,
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls
  .map(
    (u) => `  <url>
    <loc>${SITE}${u.path}</loc>
    <lastmod>${u.updated}</lastmod>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>
  </url>`,
  )
  .join("\n")}
</urlset>
`;
}

module.exports = { planPage, plansIndex, sitemapXml, PAGES };
