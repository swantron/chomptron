// Test suite for Chomptron: plan the cook, then run it
console.log("Running Chomptron tests...\n");

const fs = require("fs");
const http = require("http");

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`✓ ${message}`);
    passed++;
  } else {
    console.log(`✗ ${message}`);
    failed++;
  }
}

// Static file tests
console.log("File Structure Tests:");
assert(fs.existsSync("./server.js"), "server.js exists");
assert(fs.existsSync("./index.html"), "index.html exists");
assert(fs.existsSync("./Dockerfile"), "Dockerfile exists");
assert(fs.existsSync("./cloudbuild.yaml"), "cloudbuild.yaml exists");

const appCodeForUpdate = fs.readFileSync("./app.js", "utf8");

// The copy a signed-out cook sees never calls an unkept recipe saved, draft mode has a way
// back to pasting, the logo goes home from an open recipe, and an empty Save asks for the
// recipe it saves.
{
  const app = appCodeForUpdate;
  const guideCode = fs.readFileSync("./guide.js", "utf8");
  assert(
    app.includes('r.ownerUid ? ` Saved ${saved}` : " This tab only"') &&
      app.includes("Sign in above to keep them.") &&
      !app.includes("Not saved yet") &&
      !guideCode.includes("Give me something to cook.") &&
      guideCode.includes('"Paste a recipe or a link first."') &&
      guideCode.includes("function toggleDraft()") &&
      guideCode.includes('"I have the recipe"') &&
      guideCode.includes('.querySelector(".site-header .brand")') &&
      fs
        .readFileSync("./index.html", "utf8")
        .includes('onclick="toggleDraft()"'),
    "signed out, nothing is called saved; drafting has a way back; the logo goes home; an empty Save asks for a recipe",
  );
  const notes = require("./plan").normalizeChart({
    steps: [{ id: "a", name: "Toast", startMinute: 0, durationMinutes: 3 }],
    assumptions: [
      "The cook should check that the bread is not stale.",
      "Make sure the cook has a thermometer.",
      "Cook the pasta until done.",
    ],
  }).assumptions;
  assert(
    notes.join("|") ===
      "Check that the bread is not stale.|Make sure you have a thermometer.|Cook the pasta until done." &&
      app.includes('"Sign in to keep them"') &&
      guideCode.includes("function drafting()") &&
      /function resetToStart\(\) \{[\s\S]*?\$\("ingredients"\)\.value = "";[\s\S]*?pickedKind = null;/.test(
        guideCode,
      ) &&
      /function toggleDraft\(\) \{\s*hideError\(\);/.test(guideCode),
    "notes talk to the cook as you; the banner says them for several; home after a draft starts empty; switching modes clears the error",
  );
  assert(
    /if \(session\.checking\) \{[\s\S]*?Tick what you have\. \$\{need\.length\} left to get\.[\s\S]*?return;\s*\}\s*const list = document\.createElement\("ul"\);/.test(
      guideCode,
    ),
    "checking the ingredients counts what's left instead of listing them all again above the recipe; the list comes once checking is done",
  );
  const serverForPhotos = fs.readFileSync("./server.js", "utf8");
  assert(
    guideCode.includes("function addPhotoPage()") &&
      /const earlier =\s*addingPage && session\.fromPhoto/.test(guideCode) &&
      guideCode.includes("lastPage.saved.push(") &&
      serverForPhotos.includes(
        'start a handwritten one with \\"Handwritten: \\"',
      ) === false &&
      serverForPhotos.includes(
        'start a handwritten one with "Handwritten: "',
      ) &&
      serverForPhotos.includes("add a last line OTHERS:") &&
      /if \(!text \|\| \/\^NO_RECIPE/.test(serverForPhotos),
    "a cookbook page: the next page is added to the ones read and read with them, its notes and handwriting are kept, and the other recipes on it are offered until saved",
  );
}

// "Check that you have bread" sat right above a shopping list with bread on it. A guess about
// a tool stays; one that only repeats an ingredient goes. One serving is one serving.
{
  const chart = require("./plan").normalizeChart({
    servings: 1,
    products: [{ name: "bread", amount: "2 slices" }],
    steps: [{ id: "a", name: "Toast", startMinute: 0, durationMinutes: 3 }],
    assumptions: [
      "Check that you have bread.",
      "Make sure the cook has a thermometer.",
    ],
  });
  const text = require("./plan-text").planText(chart, "https://chomptron.com/");
  assert(
    chart.assumptions.join("|") === "Make sure you have a thermometer." &&
      text.includes("1 serving ·") &&
      !text.includes("1 servings"),
    "a check that only repeats an ingredient is dropped, a tool check stays, and one serving isn't plural",
  );
}

// Live UX pass (26 Dec 2026): the New Year's Eve example opened on Mon Dec 28. A holiday
// plan opens on its holiday while its prep still fits, and on the soonest day after that.
{
  const guideSrc = fs.readFileSync("./guide.js", "utf8");
  const from = guideSrc.indexOf("const EXAMPLE_HOLIDAYS");
  const to =
    guideSrc.indexOf("\n}\n", guideSrc.indexOf("function dateExample(")) + 2;
  const dateExample = new Function(
    `const pad = (n) => String(n).padStart(2, "0");
     const localDay = (d) => \`\${d.getFullYear()}-\${pad(d.getMonth() + 1)}-\${pad(d.getDate())}\`;
     const toMinutes = (c) => { const [h, m] = c.split(":").map(Number); return h * 60 + m; };
     ${guideSrc.slice(from, to)}
     return dateExample;`,
  )();
  const nye = () => ({
    serveAt: "19:30",
    prep: [{ daysBefore: 1, time: "17:00" }],
  });
  const at = (y, m, d, h = 10) => new Date(y, m - 1, d, h);
  assert(
    dateExample(nye(), "new-years-eve", at(2026, 12, 26)).mealAt ===
      "2026-12-31T19:30" &&
      dateExample(nye(), "new-years-eve", at(2026, 12, 31)).mealAt ===
        "2027-01-01T19:30" &&
      dateExample(nye(), "enchiladas", at(2026, 12, 26)).mealAt ===
        "2026-12-27T19:30",
    "a holiday example opens on its holiday while its prep still fits, and on the soonest day after",
  );
}

// Live UX pass (27 Dec 2026): the plan pages told the day in words only. They draw it as
// bars too, one per step, in the app's dish colors, with the start labeled.
{
  const { planPage } = require("./plan-pages");
  const html = planPage("christmas-dinner");
  const figure = (html.match(/<figure class="gantt"[\s\S]*?<\/figure>/) || [
    "",
  ])[0];
  assert(
    (figure.match(/<li>/g) || []).length ===
      (html.match(/<ol class="steps">[\s\S]*?<\/ol>/)[0].match(/<li>/g) || [])
        .length &&
      figure.includes('aria-hidden="true"') &&
      figure.includes("background:#f06a1d") &&
      figure.includes(">1 PM<") &&
      html.indexOf("<h2>Ingredients</h2>") <
        html.indexOf("<h2>The cooking day</h2>"),
    "a plan page draws the cooking day as bars, one per step, and lists the ingredients before it",
  );
}

// The page's scripts share one global scope, so a second top-level function with the same
// name silently replaces the first. backup.js's base64Of(bytes) once replaced guide.js's
// base64Of(blob), and every photo of a recipe card went to the server empty.
{
  const page = fs.readFileSync("./index.html", "utf8");
  const scripts = [...page.matchAll(/<script src="([^"]+)"/g)]
    .map((m) => m[1])
    .filter((src) => !src.startsWith("vendor/") && !/^https?:/.test(src));
  const declared = {};
  for (const src of scripts) {
    const code = fs.readFileSync(`./${src}`, "utf8");
    const names = code.matchAll(
      /^(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)|^(?:const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm,
    );
    for (const m of names) {
      const name = m[1] || m[2];
      (declared[name] = declared[name] || []).push(src);
    }
  }
  const clashes = Object.entries(declared)
    .filter(([, files]) => files.length > 1)
    .map(([name, files]) => `${name} (${files.join(", ")})`);
  assert(
    scripts.length >= 8 && clashes.length === 0,
    `no two page scripts declare the same top-level name${clashes.length ? `: ${clashes.join("; ")}` : ""}`,
  );
}

// Package dependencies test
console.log("\nDependency Tests:");
const pkg = require("./package.json");
assert(pkg.dependencies.express, "express dependency exists");
assert(
  pkg.dependencies["@google/generative-ai"],
  "Gemini AI dependency exists",
);
assert(pkg.name === "chomptron", "package name is chomptron");
assert(
  pkg.description.includes("recipe"),
  "package description mentions recipes",
);

// Dockerfile validation
console.log("\nDocker Configuration Tests:");
const dockerfile = fs.readFileSync("./Dockerfile", "utf8");
assert(dockerfile.includes("FROM node"), "Dockerfile uses Node base image");
assert(dockerfile.includes("npm"), "Dockerfile installs dependencies");
assert(dockerfile.includes("EXPOSE 8080"), "Dockerfile exposes port 8080");

// Cloud Build configuration
console.log("\nCloud Build Tests:");
const cloudbuild = fs.readFileSync("./cloudbuild.yaml", "utf8");
assert(cloudbuild.includes("docker"), "cloudbuild.yaml has docker build step");
assert(cloudbuild.includes("push"), "cloudbuild.yaml has docker push step");
assert(
  cloudbuild.includes("chomptron"),
  "cloudbuild.yaml references chomptron",
);

// Server code validation
console.log("\nServer Code Tests:");
const serverCode = fs.readFileSync("./server.js", "utf8");
assert(
  !serverCode.includes('express.static(".")') &&
    serverCode.includes("const PUBLIC_FILES"),
  "only the page's own files are public, not the server code",
);
{
  // Fonts come from this site, so opening a page tells Google nothing (privacy page).
  const pages = ["index.html", "privacy.html"].map((f) =>
    fs.readFileSync(`./${f}`, "utf8"),
  );
  const css = fs.readFileSync("./styles.css", "utf8");
  assert(
    pages.every((page) => !/fonts\.(googleapis|gstatic)\.com/.test(page)) &&
      !fs.readFileSync("./sw.js", "utf8").includes("fonts.gstatic.com") &&
      css.includes('url("/fonts/newsreader-latin.woff2")') &&
      css.includes('url("/fonts/source-sans-3-latin.woff2")') &&
      fs.existsSync("./fonts/newsreader-latin.woff2") &&
      fs.existsSync("./fonts/source-sans-3-latin.woff2") &&
      serverCode.includes(
        '"/fonts/source-sans-3-latin.woff2": "fonts/source-sans-3-latin.woff2"',
      ),
    "the fonts are served from chomptron.com and cached with the app",
  );
  // The visitor's address and browser never reach the traces (privacy page).
  const at = serverCode.indexOf("const VISITOR_ATTRIBUTES");
  const blank = new Function(
    `${serverCode.slice(at, serverCode.indexOf("app.use(", at))}\nreturn blankVisitor;`,
  )();
  const saved = {};
  const span = {
    attributes: {
      "http.client_ip": "203.0.113.7",
      "http.user_agent": "Browser/1.0",
      "http.target": "/plans",
    },
    setAttribute(key, value) {
      saved[key] = value;
      return this;
    },
    setAttributes(attributes) {
      Object.assign(saved, attributes);
      return this;
    },
  };
  blank(span);
  span.setAttributes({ "net.peer.ip": "203.0.113.7", "http.status_code": 200 });
  assert(
    saved["http.client_ip"] === "" &&
      saved["http.user_agent"] === "" &&
      saved["net.peer.ip"] === "" &&
      saved["http.status_code"] === 200 &&
      !("http.target" in saved) &&
      serverCode.includes("getRPCMetadata(otelContext.active())"),
    "the request span keeps the page and status but not the visitor's address or browser",
  );
  assert(
    serverCode.includes(
      "A knife step says what it cuts in its name and leaves adds empty",
    ),
    "knife steps don't list the food that a later step adds",
  );
  assert(
    serverCode.includes(
      "Never scale an amount or a step for a different number of people; the app does that afterward.",
    ) &&
      serverCode.includes("!faithful") &&
      serverCode.includes("scaleChart(book, context.people)") &&
      serverCode.includes("never 1.75 eggs") &&
      serverCode.includes("it gets no preheat step of its own"),
    "a recipe keeps its own yield and amounts, and a headcount scales it in code (a live run doubled a one-loaf banana bread and lost the salt)",
  );
}
const guide = fs.readFileSync("./guide.js", "utf8");
{
  // Live QA (25 Dec 2026): "Check the ingredients" on the example saved a copy to Your
  // recipes. Opening the checklist keeps nothing, so it never saves.
  const at = guide.indexOf("function toggleChecking(");
  const src = guide.slice(at, guide.indexOf("\n}\n", at) + 2);
  let saves = 0;
  let rendered = 0;
  const session = { checking: false, id: null };
  const toggleChecking = new Function(
    "session",
    "rememberChart",
    "renderBook",
    `let bookEditing = 1;\n${src}\nreturn toggleChecking;`,
  )(
    session,
    () => saves++,
    () => rendered++,
  );
  toggleChecking();
  toggleChecking();
  assert(
    saves === 0 && rendered === 2 && session.checking === false,
    "opening and closing the ingredient checklist saves nothing, so the example stays unsaved",
  );
}
{
  // From the UX critique (8 Dec 2026). The first line names the next job before the day,
  // not the cooking-day start three days off.
  const fn = (name) => {
    const at = guide.indexOf(`function ${name}(`);
    return guide.slice(at, guide.indexOf("\n}\n", at) + 2);
  };
  const start = new Date("2026-12-11T13:00");
  const stub = {
    suggestedStart: () => start,
    prepAt: (chart, item) => item.at,
  };
  const nextPrep = new Function(
    "ChompPlan",
    `${fn("suggestedFrom")}\n${fn("nextPrep")}\nreturn nextPrep;`,
  )(stub);
  const prep = [
    {
      name: "Make the pots de creme",
      kind: "ahead",
      at: new Date("2026-12-10T19:00"),
    },
    { name: "Salt the roast", kind: "ahead", at: new Date("2026-12-09T18:00") },
    { name: "Buy the roast", kind: "shop", at: new Date("2026-12-09T09:00") },
  ];
  const tuesday = new Date("2026-12-08T09:00");
  assert(
    nextPrep({ prep }, tuesday).item.name === "Salt the roast" &&
      nextPrep({ prep }, new Date("2026-12-10T08:00")).item.name ===
        "Make the pots de creme" &&
      nextPrep({ prep }, new Date("2026-12-11T09:00")) === null &&
      guide.includes("line = `Next: ${item.name}, ${dayTimeLabel(at)}.`;"),
    "for a multi-day meal chomptron's first line is the next card, not the cooking-day start",
  );
  const tools = fs.readFileSync("./tools.js", "utf8");
  const styles = fs.readFileSync("./styles.css", "utf8");
  assert(
    guide.includes(
      "Starting the clock now moves every step, and dinner to about",
    ) &&
      guide.includes(", moved from ${dayTimeLabel(serve)}") &&
      !guide.includes("parts.push(`planned for ${dayTimeLabel(serve)}`)") &&
      !tools.includes('addEventListener("fullscreenchange"') &&
      styles.includes("grid-template-columns: 1fr 1fr;") &&
      styles.includes("body.big-screen #chartPanel {"),
    "starting early says dinner moves, big screen outlasts fullscreen, and the phone shows all four ways in",
  );
  // The rest of the critique: the chart folds a long wait, the first screen shows a plan,
  // and the cook isn't interrupted by browser pop-ups or header buttons.
  const html = fs.readFileSync("./index.html", "utf8");
  assert(
    guide.includes("let pickedKind = null;") &&
      html.includes('placeholder="Paste a recipe, or a link to one"') &&
      html.includes('id="exampleCard"') &&
      guide.includes("renderExampleCard();") &&
      html.includes(
        "I only plan with this gear, so the method fits your kitchen.",
      ) &&
      !/confirm\(/.test(guide) &&
      guide.includes('askInPage(\n      $("primaryAction"),') &&
      guide.includes('$("favoriteBtn").hidden = cooking;') &&
      !html.includes('id="imageBtn"') &&
      !tools.includes("saveChartImage") &&
      styles.includes("body.is-cooking .history-footer") &&
      guide.includes(
        'keys.push("Hatched breaks are long waits, drawn short.")',
      ),
    "first visit shows a recipe in use, and a cook gets in-page questions and a quiet header",
  );
}
{
  // The folded clock: a long roast's quiet middle folds; a short cook is drawn to scale.
  const { timeScale, normalizeChart: norm } = require("./plan");
  const rib = timeScale(
    norm(
      JSON.parse(fs.readFileSync("./examples/christmas-dinner.json", "utf8")),
    ),
  );
  const chicken = timeScale(
    norm(JSON.parse(fs.readFileSync("./examples/roast-chicken.json", "utf8"))),
  );
  assert(
    rib.folds.length === 1 &&
      rib.folds[0].from === 20 &&
      rib.folds[0].to === 160 &&
      rib.folded(90) &&
      !rib.folded(170) &&
      rib.at(0) === 0 &&
      rib.at(rib.span) === 1 &&
      1 - rib.at(rib.span - 60) > 0.33 &&
      rib.at(100) > rib.at(40) &&
      chicken.folds.length === 0 &&
      Math.abs(chicken.at(55) - 0.5) < 1e-9,
    "the Christmas roast's 2 hr 20 min wait folds so the last hour gets a third of the chart",
  );
  // Plan, decide, buy, cook: the shopping list sits open above the days, by aisle, and
  // ticking a thing off is saved with the plan.
  const page = fs.readFileSync("./index.html", "utf8");
  const code = fs.readFileSync("./guide.js", "utf8");
  assert(
    page.indexOf('id="needPanel"') < page.indexOf('id="prepPanel"') &&
      page.indexOf('id="needPanel"') < page.indexOf('id="timeChart"') &&
      !/<details id="needPanel"/.test(page) &&
      page.includes(">Shopping list</h3>") &&
      code.includes('let needView = "totals";') &&
      code.includes("product.have = box.checked;\n    rememberChart();") &&
      code.includes(
        'groups.push({ title: "Already on hand", items: onHand })',
      ) &&
      code.includes(
        "const toBuy = chart.products.filter((item) => !item.have);",
      ),
    "the shopping list is open above the days, by aisle, and remembers what you have",
  );
  // The examples follow the planner's own rule: only salt, pepper, oil and water start on
  // hand, so a first visitor's list isn't missing the milk and the maple syrup.
  [
    "christmas-dinner",
    "enchiladas",
    "pancake-breakfast",
    "roast-chicken",
    "spaghetti-and-meatballs",
  ].forEach((name) => {
    const example = JSON.parse(
      fs.readFileSync(`./examples/${name}.json`, "utf8"),
    );
    assert(
      example.products
        .filter((product) => product.have)
        .every((product) => /\b(salt|pepper|oil|water)$/i.test(product.name)),
      `${name} starts with only salt, pepper, oil and water on hand`,
    );
  });
}
assert(
  serverCode.includes("/api/generate-recipe"),
  "server has recipe generation endpoint",
);
assert(serverCode.includes("/health"), "server has health check endpoint");
{
  const Book = require("./book.js");
  const { normalizeChart: normChart } = require("./plan.js");
  const scaled = (line, f) => Book.scaleLine(line, f);
  assert(
    scaled("1 1/2 cups flour", 2) === "3 cups flour" &&
      scaled("1/3 cup melted butter", 2) === "2/3 cup melted butter" &&
      scaled("3 ripe bananas", 2) === "6 ripe bananas" &&
      scaled("1 egg", 1.5) === "2 eggs" &&
      scaled("1 cup rice", 2) === "2 cups rice" &&
      scaled("2 cups stock", 0.5) === "1 cup stock" &&
      scaled("1½ cups milk", 2) === "3 cups milk" &&
      scaled("0.5 lb shrimp", 2) === "1 lb shrimp" &&
      scaled("2-3 cloves garlic", 2) === "4-6 cloves garlic" &&
      scaled("200 g pasta", 1.5) === "300 g pasta" &&
      scaled("pinch of salt", 2) === "pinch of salt" &&
      scaled("1 can (15 oz) beans", 2) === "2 cans (15 oz) beans",
    "amounts scale in code by one factor, in kitchen fractions, counted things whole",
  );
  assert(
    scaled("1/4 cup broth", 0.5) === "2 tbsp broth" &&
      scaled("2 1/4 cups water", 0.5) === "1 1/8 cups water" &&
      scaled("1 tbsp oil", 0.25) === "3/4 tsp oil" &&
      scaled("1/4 tsp cumin", 0.5) === "1/8 tsp cumin" &&
      scaled("1/2 of a lemon", 2) === "1 lemon" &&
      scaled("1/2 of a lemon", 4) === "2 lemons" &&
      scaled("1 (15 oz) can black beans", 2) === "2 (15 oz) cans black beans" &&
      scaled("2 cups (120g) flour", 2) === "4 cups (240g) flour" &&
      scaled("1 cup (240 ml) milk", 0.5) === "1/2 cup (120 ml) milk" &&
      scaled("1 onion", 2) === "2 onions" &&
      scaled("1 medium onion, diced", 2) === "2 medium onions, diced" &&
      scaled("1 bay leaf", 2) === "2 bay leaves" &&
      scaled("1 small head cauliflower", 2) === "2 small heads cauliflower" &&
      scaled("1 onion and 2 carrots", 2) === "2 onions and 2 carrots" &&
      scaled("1 stick butter", 0.5) === "1/2 stick butter",
    "a half or double batch writes amounts a cook can measure: 2 tbsp not 0 cup, 1 1/8 cups not 1 cups, 2 onions, 2 (15 oz) cans, the grams in brackets scaled",
  );
  {
    const beans = Book.parseBook(
      "Skillet Beans\nIngredients\n- 1/2 of a lemon\n- 1 (15 oz) can black beans\n- 2 cups (120g) flour",
    );
    const rows = Book.glanceRows(beans, []);
    const at = (row, f) => {
      const line = Book.glanceLine(
        row.amount,
        beans[row.index].text.slice(row.span.end),
        f,
      );
      return `${line.amount}|${line.rest}`;
    };
    assert(
      at(rows[0], 2) === "1|lemon" &&
        at(rows[1], 2) === "2|(15 oz) cans black beans" &&
        at(rows[2], 0.5) === "1 cup|(60g) flour" &&
        rows.map((row) => row.name).join() === "lemon,black beans,flour",
      "the glance scales the rest of a line with its amount, and names the thing, not its bracket or its can",
    );
  }
  {
    const lines = Book.parseBook(
      "Skillet Beans\nIngredients\n- 1 onion\nSteps\n1. Cook the onion 5 minutes.\n2. Add the beans and broth and simmer 10 minutes, stirring.\n3. Bake at 350°F for 20 minutes.",
    );
    const time = Book.spansOf(lines[5]).find((span) => span.kind === "time");
    const temp = Book.spansOf(lines[6]).find((span) => span.kind === "temp");
    const marks = Book.normalizeMarks(
      [
        {
          line: 5,
          start: time.start,
          end: time.end,
          printed: time.text,
          value: "12 minutes",
          ink: "pen",
        },
        {
          line: 6,
          start: temp.start,
          end: temp.end,
          printed: temp.text,
          value: "375°F",
          ink: "pen",
        },
      ],
      lines,
    );
    const changes = Book.cookChanges(lines, marks, [
      "Mash half the beans with a fork.",
    ]);
    const raw = {
      steps: [
        {
          id: "cook-onion",
          name: "Cook onion",
          durationMinutes: 5,
          uses: "burner",
        },
        {
          id: "simmer-beans",
          name: "Simmer beans",
          nudge: "Add the beans and broth and simmer.",
          durationMinutes: 20,
          uses: "burner",
        },
        {
          id: "bake",
          name: "Bake",
          uses: "oven",
          ovenF: 350,
          durationMinutes: 20,
        },
      ],
    };
    const kept = Book.keepCookChanges(raw, changes);
    const added = Book.keepCookChanges(raw, changes, true).raw.steps.at(-1);
    const already = Book.keepCookChanges(
      { steps: [...raw.steps, { id: "mash", name: "Mash some of the beans" }] },
      changes,
    );
    assert(
      changes.times[0].minutes === 12 &&
        changes.times[0].was === 10 &&
        changes.temps[0].f === 375 &&
        kept.raw.steps.map((step) => step.durationMinutes).join() ===
          "5,12,20" &&
        kept.raw.steps[2].ovenF === 375 &&
        raw.steps[1].durationMinutes === 20 &&
        kept.missing.length === 1 &&
        added.name === "Mash half the beans with a fork" &&
        added.after[0] === "simmer-beans" &&
        added.uses === "hands" &&
        already.missing.length === 0,
      "Cook it keeps the cook's pen marks in the plan in code (simmer 12, not the model's 20) and an own step the model drops comes back after the step it follows",
    );
  }
  {
    const marks = [
      {
        id: "water",
        line: 4,
        ink: "pencil",
        kind: "book",
        value: "1 cup",
        printed: "1 1/4 cups",
      },
      {
        id: "oil",
        line: 5,
        ink: "pencil",
        kind: "book",
        value: "2 tsp",
        printed: "2 tbsp",
      },
      {
        id: "salt",
        line: 6,
        ink: "pen",
        kind: "book",
        value: "1/2 tsp",
        printed: "1 tsp",
      },
      {
        id: "read",
        line: 7,
        ink: "pencil",
        kind: "reading",
        value: "cumin",
        printed: "cumln",
      },
    ];
    const cooks = [
      { day: "2026-12-19", at: 2, timed: false },
      {
        day: "2026-12-03",
        at: 1,
        timed: true,
        verdict: "fine",
        rated: true,
        next: "More garlic.",
      },
    ];
    const rated = Book.rateCook(cooks, marks, 2, {
      verdict: "keeper",
      next: "  Start the rice   sooner ",
      keep: ["water"],
      drop: ["oil"],
    });
    const skipped = Book.rateCook(cooks, marks, 2, { skip: true });
    assert(
      Book.pencilMarks(marks)
        .map((mark) => mark.id)
        .join() === "water,oil" &&
        Book.cookToRate(cooks, "2026-12-20") === cooks[0] &&
        Book.cookToRate(cooks, "2027-01-10") === null &&
        Book.cookToRate(rated.cooks, "2026-12-20") === null &&
        Book.cookToRate(skipped.cooks, "2026-12-20") === null &&
        rated.cooks[0].verdict === "keeper" &&
        rated.cooks[0].next === "Start the rice sooner" &&
        rated.cooks[0].tried.join() === "water,oil" &&
        rated.cooks[0].kept.join() === "water" &&
        rated.cooks[0].dropped.join() === "oil" &&
        rated.marks.map((mark) => `${mark.id}:${mark.ink}`).join() ===
          "water:pen,salt:pen,read:pencil" &&
        Book.nextTime(cooks).text === "More garlic." &&
        Book.nextTime(rated.cooks).text === "Start the rice sooner" &&
        Book.nextTime(skipped.cooks).text === "More garlic." &&
        Book.verdictTally(rated.cooks).keepers === 1 &&
        Book.verdictTally(rated.cooks).rated === 2,
      "after a cook, a keeper inks the pencil marks it kept, erases the ones it dropped, and its line for next time replaces the last one",
    );
  }
  {
    const rice = Book.parseBook(
      "Coconut Rice\nServes 4\nIngredients\n- 2 cups jasmine rice, rinsed\n- 1 can coconut milk (13.5 oz)\n- 1 1/4 cups water\n- 1 tsp salt\nFor the top:\n- Salt to taste\nSteps\n1. Cook 18 minutes.",
    );
    const marks = Book.normalizeMarks(
      [
        {
          line: 5,
          start: 2,
          end: 12,
          printed: "1 1/4 cups",
          value: "1 cup",
          note: "rice cooker runs wet",
          ink: "pen",
        },
      ],
      rice,
    );
    const rows = Book.glanceRows(rice, marks);
    const water = rows.find((row) => row.name === "water");
    const ratio = Book.ratioOf(rows);
    assert(
      rows.length === 6 &&
        rows[0].amount === "2 cups" &&
        rows[0].name === "jasmine rice" &&
        water.amount === "1 cup" &&
        water.printed === "1 1/4 cups" &&
        water.notes[0].note === "rice cooker runs wet" &&
        rows[4].group === "For the top" &&
        rows[5].amount === "" &&
        rows[5].name === "Salt to taste",
      "the glance lists each ingredient with the cook's own amount, the recipe's beside it",
    );
    assert(
      ratio.family === "volume" &&
        ratio.parts.map((part) => `${part.name} ${part.ratio}`).join(" : ") ===
          "jasmine rice 2 : water 1" &&
        ratio.left.join() === "coconut milk",
      "the ratio uses the cook's amounts, drops the salt, and names what it leaves out",
    );
    const pancakes = Book.parseBook(
      "Pancakes\nIngredients\n200 g flour\n300 ml milk\n2 eggs\n150 g sugar",
    );
    const cake = Book.ratioOf(Book.glanceRows(pancakes, []));
    assert(
      cake.family === "weight" &&
        cake.parts.map((part) => part.ratio).join(":") === "1.3:1" &&
        cake.left.join() === "milk,eggs" &&
        Book.ratioOf(
          Book.glanceRows(
            Book.parseBook("Toast\nIngredients\n2 slices bread\n1 tbsp butter"),
            [],
          ),
        ) === null,
      "cups never compare with grams, and a recipe with nothing to compare has no ratio",
    );
    assert(
      Book.amountOf("2 to 3 cups").base === 120 &&
        Book.amountOf("1 lb beef").family === "weight" &&
        Book.amountOf("2 eggs").family === null &&
        Book.amountOf("pinch of salt") === null,
      "amounts read into volume, weight, or counted",
    );
  }
  assert(
    Book.niceFactor(8 / 6) === 1.5 &&
      Book.niceFactor(8 / 4) === 2 &&
      Book.niceFactor(2 / 4) === 0.5 &&
      Book.niceFactor(5 / 4) === 1.5 &&
      Book.niceFactor(4.2 / 4) === 1,
    "a headcount scales by whole and half batches",
  );
  const loaf = normChart({
    title: "Banana bread",
    servings: 8,
    steps: [
      {
        id: "mix",
        name: "Mix the batter",
        durationMinutes: 10,
        adds: ["3 ripe bananas", "1 1/2 cups flour", "pinch of salt"],
      },
      {
        id: "bake",
        name: "Bake the bread",
        durationMinutes: 58,
        after: ["mix"],
      },
    ],
    products: [
      { name: "bananas", amount: "3" },
      { name: "flour", amount: "1 1/2 cups" },
      { name: "salt", amount: "pinch" },
    ],
  });
  const asBook = Book.fromBook(loaf, loaf.servings, true);
  const sixteen = normChart(
    JSON.parse(JSON.stringify(Book.scaleChart(asBook, 16))),
  );
  const back = Book.scaleChart(sixteen, 8);
  assert(
    asBook.scale.factor === 1 &&
      !asBook.assumptions.length &&
      sixteen.servings === 16 &&
      sixteen.scale.factor === 2 &&
      sixteen.steps[0].adds.join("|") ===
        "6 ripe bananas|3 cups flour|pinch of salt" &&
      /^The recipe serves 8; the amounts are 2 times/.test(
        sixteen.assumptions[0],
      ) &&
      back.products.map((p) => p.amount).join("|") === "3|1 1/2 cups|pinch" &&
      !back.assumptions.length,
    "a plan from a book scales from the book's own amounts, survives a save, and scales back without drift",
  );
  assert(
    Book.statedServings("Banana bread\nMakes one loaf") === null &&
      Book.statedServings("Cookies\nMakes 24 cookies") === null &&
      Book.statedServings("Chili\nServes 4-6") === 4 &&
      Book.statedServings("X\nYield: 8 servings") === 8 &&
      Book.statedServings("X\n- Servings: 6") === 6,
    "a book states its servings only with a serves number, not a loaf or a count of cookies",
  );
  const guessed = Book.fromBook(loaf, 4, false);
  const forEight = normChart(
    JSON.parse(JSON.stringify(Book.scaleChart(guessed, 8))),
  );
  const doubled = Book.scaleBy(forEight, 2);
  assert(
    forEight.servings === 4 &&
      forEight.scale.factor === 1 &&
      forEight.scale.stated === false &&
      forEight.products.map((p) => p.amount).join("|") ===
        "3|1 1/2 cups|pinch" &&
      /^The recipe doesn't say how many this serves/.test(
        forEight.assumptions[0],
      ) &&
      doubled.servings === 4 &&
      doubled.products.map((p) => p.amount).join("|") === "6|3 cups|pinch" &&
      /^The amounts are 2 times the recipe's/.test(doubled.assumptions[0]) &&
      doubled.assumptions.length === 1 &&
      Book.scaleBy(doubled, 1).products[0].amount === "3",
    // "pinch of salt" keeps its salt: the shopping list's "pinch" no longer replaces it.
    normChart({
      title: "x",
      steps: [
        { id: "a", name: "Mix", durationMinutes: 5, adds: ["pinch of salt"] },
      ],
      products: [{ name: "salt", amount: "pinch" }],
    }).steps[0].adds[0] === "pinch of salt" &&
      "a book with no serves number isn't scaled on a guessed yield; the cook picks the batch",
  );
  const lines = Book.parseBook(`Banana bread
Makes one loaf
Ingredients
- 3 ripe bananas
- 1/3 cup melted butter
For the glaze:
- 1 cup sugar
Steps
1. Heat the oven to 350 F and butter a loaf pan.
2. Bake 55 to 60 minutes, until a skewer comes out clean.
CUT_OFF`);
  assert(
    lines.map((l) => l.kind).join(",") ===
      "title,yield,heading,ingredient,ingredient,group,ingredient,heading,step,step,cutoff",
    "the book's lines are read as title, yield, headings, groups, ingredients and steps",
  );
  const spans = (i) =>
    Book.spansOf(lines[i])
      .map((sp) => `${sp.kind}:${sp.text}`)
      .join(";");
  assert(
    spans(3) === "amount:3" &&
      spans(4) === "amount:1/3 cup" &&
      spans(8) === "temp:350 F" &&
      spans(9) === "time:55 to 60 minutes" &&
      Book.spansOf({ kind: "step", text: "Roast at 425°F for 1 1/2 hours" })
        .map((sp) => sp.text)
        .join(";") === "425°F;1 1/2 hours" &&
      Book.spansOf({ kind: "step", text: "Add 2 C of water" }).length === 0,
    "a cook can mark a temperature, a time, or an ingredient's amount",
  );
  assert(
    JSON.stringify(Book.minutesOf("55 to 60 minutes")) ===
      '{"low":55,"high":60}' &&
      JSON.stringify(Book.minutesOf("1 1/2 hours")) ===
        '{"low":90,"high":90}' &&
      JSON.stringify(Book.minutesOf("an hour")) === '{"low":60,"high":60}',
    "a time in the book reads as minutes",
  );
  const bake = loaf.steps[1];
  const offers = Book.proposePencils(
    lines,
    loaf,
    { notable: [{ step: bake, planned: 58, took: 72 }] },
    [],
    "2026-12-18",
    "Dec 18",
  );
  assert(
    offers.length === 1 &&
      offers[0].line === 9 &&
      offers[0].printed === "55 to 60 minutes" &&
      offers[0].value === "72 minutes" &&
      offers[0].ink === "pencil" &&
      offers[0].from === "cook" &&
      offers[0].note === "Bake the bread took 72 minutes on Dec 18." &&
      Book.proposePencils(
        lines,
        loaf,
        { notable: [{ step: bake, planned: 58, took: 59 }] },
        [],
        "2026-12-18",
      ).length === 0 &&
      Book.proposePencils(
        lines,
        loaf,
        { notable: [{ step: bake, planned: 58, took: 72 }] },
        [
          {
            line: 9,
            start: 8,
            end: 24,
            printed: "55 to 60 minutes",
            value: "65 minutes",
          },
        ],
        "2026-12-18",
      ).length === 0,
    "after a cook, a step that ran past the book's time is offered as a pencil mark on that time, unless the cook already marked it",
  );
  const marks = Book.normalizeMarks(
    [
      {
        line: 8,
        start: 19,
        end: 24,
        printed: "350 F",
        value: "325°F",
        ink: "pen",
      },
      { line: 8, start: 0, end: 3, printed: "350 F", value: "330°F" },
      {
        line: 4,
        start: 0,
        end: lines[4].text.length,
        printed: lines[4].text,
        note: "brown it first",
      },
      { line: 3, start: 2, end: 3, printed: "3", value: "" },
      { line: 99, start: 0, end: 1, value: "x" },
    ],
    lines,
  );
  assert(
    marks.length === 2 &&
      marks[0].value === "330°F" &&
      marks[0].start === 20 &&
      marks[0].ink === "pencil" &&
      marks[1].note === "brown it first" &&
      !marks[1].value,
    "marks keep their place in the book, the newest on a span wins, and an empty mark is dropped",
  );
  const marked = Book.markedText(lines, marks).split("\n");
  assert(
    marked[8] === "1. Heat the oven to 330°F and butter a loaf pan." &&
      marked[4] === "- 1/3 cup melted butter (cook's note: brown it first)" &&
      marked[10] === "CUT_OFF" &&
      lines[8].text === "1. Heat the oven to 350 F and butter a loaf pan.",
    "a re-plan reads the cook's values in place of the book's, and the book is unchanged",
  );
  const guideCode = fs.readFileSync("./guide.js", "utf8");
  const toolsCode = fs.readFileSync("./tools.js", "utf8");
  const page = fs.readFileSync("./index.html", "utf8");
  assert(
    serverCode.includes('"/book.js": "book.js"') &&
      page.indexOf('src="book.js"') > page.indexOf('src="plan.js"') &&
      page.indexOf('src="book.js"') < page.indexOf('src="guide.js"') &&
      serverCode.includes("original: out.original || null") &&
      serverCode.includes("stated || planned.servings") &&
      serverCode.includes("!NAMES_AMOUNT.test(line)") &&
      serverCode.includes("Assumptions name an ingredient, never its amount"),
    "book.js is in the app shell, loads before guide.js, and translate sends the recipe back as the book",
  );
  assert(
    /chart\.scale\) \{\s*session\.chart = ChompPlan\.normalizeChart\(\s*ChompBook\.scaleChart/.test(
      guideCode,
    ) &&
      guideCode.includes("bookMarks: session.bookMarks") &&
      /if \(key === bookKey\) return;/.test(guideCode) &&
      toolsCode.includes("ChompBook.proposePencils("),
    "a new headcount on a book's plan scales on the page, marks are saved with the plan, the clock doesn't redraw a mark being typed, and the review offers pencil marks",
  ); // A card pasted with no headings still has its ingredients found, for the pantry check.
  const card = Book.parseBook(`Coconut Rice
Serves 4
1 1/2 cups jasmine rice
2 tbsp coconut oil
Rinse the rice. Cook it in the rice cooker, 1 hr 10 min.`);
  assert(
    card.map((line) => line.kind).join(" ") ===
      "title yield ingredient ingredient step" &&
      Book.spansOf(card[4]).some(
        (span) => span.text === "1 hr 10 min" && span.kind === "time",
      ) &&
      Book.minutesOf("1 hr 10 min").low === 70 &&
      Book.minutesOf("1 hour and 5 minutes").high === 65 &&
      Book.minutesOf("20-25 minutes").high === 25,
    "an unheaded card's amount lines are ingredients, and 1 hr 10 min is one time of 70 minutes",
  );
  const appCode = fs.readFileSync("./app.js", "utf8");
  assert(
    /app\.post\("\/api\/recipe\/link"[\s\S]*?checkRestBudget\(req\)[\s\S]*?fetchRecipePage\(link\)/.test(
      serverCode,
    ) &&
      !/app\.post\("\/api\/recipe\/link"[\s\S]*?generate\w*\([\s\S]*?\n\}\);/.test(
        serverCode.slice(
          serverCode.indexOf('app.post("/api/recipe/link"'),
          serverCode.indexOf('app.post("/api/plan/translate"'),
        ),
      ) &&
      guideCode.includes('fetch("/api/recipe/link"') &&
      /if \(input\.kind === "link" \|\| input\.kind === "paste"\) \{\s*await saveBookFromBox\(input\);/.test(
        guideCode,
      ) &&
      guideCode.includes("recipe: text,") &&
      guideCode.includes("const text = plannedText();"),
    "a link or a pasted recipe is saved as it is (a link costs a page fetch, not a model call), and Cook it plans the recipe with the cook's marks and steps",
  );
  assert(
    appCode.includes('indexedDB.open("chomptron", 1)') &&
      appCode.includes("if (!saved) PhotoStore.remove(id);") &&
      appCode.includes("Cloud.photosAdded(id, images)") &&
      appCode.includes("Cloud.downloadPhotos(record)") &&
      guideCode.includes("session.pendingPhotos = images;") &&
      guideCode.includes("PhotoStore.put(session.id, photos)") &&
      page.includes('id="photoCheck"') &&
      page.includes('id="bookOriginal"'),
    "the photos a recipe was read from are kept beside it (this browser's copy, the account's original), shown before saving and on its page, and kept while it's in the trash",
  );
  assert(
    guideCode.includes('new CompressionStream("deflate-raw")') &&
      guideCode.includes("#recipe=${await packRecipe(data)}") &&
      /function openSharedRecipe\(\)[\s\S]*?from: "shared"/.test(guideCode) &&
      guideCode.includes("safeLink(data.url)") &&
      Book.normalizeMark(
        {
          line: 4,
          start: card[4].text.indexOf("1 hr 10 min"),
          end: card[4].text.indexOf("1 hr 10 min") + 11,
          value: "1 hr 20 min",
          from: "shared",
        },
        card,
      ).from === "shared" &&
      serverCode.includes('"recipe_shared"') &&
      serverCode.includes('"recipe_saved"'),
    "a shared recipe carries its text, source, marks and steps in the link, and the marks stay the sender's",
  );
  assert(
    guideCode.includes("function renderShopping(lines)") &&
      guideCode.includes('item.line.kind === "ingredient"') &&
      guideCode.includes("bookAdds: session.bookAdds") &&
      guideCode.includes("have: session.have") &&
      page.includes('onclick="addOwnStep()"') &&
      page.includes('onclick="toggleChecking()"'),
    "a recipe has a pantry check that makes the shopping list, and the cook's own steps",
  );
  const Plan = require("./plan.js");
  assert(
    Plan.stepUses({ lane: "Rice cooker" }) === "rice-cooker" &&
      serverCode.includes("air-fryer, rice-cooker, sous-vide"),
    "a rice cooker is gear the planner can use",
  );
  assert(
    toolsCode.includes("logCook({") &&
      toolsCode.includes("at: session.startedAt,") &&
      guideCode.includes("cooks: session.cooks,") &&
      guideCode.includes(
        "if (session.cooks.some((cook) => cook.at === at)) return;",
      ) &&
      page.includes('onclick="madeItToday()"') &&
      !/cooks/.test(
        guideCode.slice(
          guideCode.indexOf("async function shareRecipe()"),
          guideCode.indexOf("function safeLink("),
        ),
      ),
    "a finished cook logs itself on its recipe once, a cook by heart logs with a tap, and the log isn't shared",
  );
  assert(
    guideCode.includes("return session.cooks.length >= 2;") &&
      guideCode.includes("batch: session.batch,") &&
      page.includes('id="recipeGlance"') &&
      page.includes('onclick="showFullRecipe()"') &&
      page.includes('onclick="showGlance()"') &&
      guideCode.includes('!(session.stage === "cook" || glanceAwake)'),
    "a recipe made twice opens at a glance, keeps its batch, keeps the screen on, and the whole recipe is a tap away",
  );
  assert(
    /planFromRecipe\(\s*\{ \.\.\.body, recipe: args\.recipe, url: args\.url \},\s*\{ \.\.\.options, out \},?\s*\)/.test(
      serverCode,
    ) &&
      serverCode.includes("recipeLink({") &&
      fs.readFileSync("./server.json", "utf8").includes('"version": "3.1.0"'),
    "plan_cook on a recipe also returns the link that keeps it, and the registry version moved",
  );
}
{
  const guideSrc = fs.readFileSync("./guide.js", "utf8");
  const appSrc = fs.readFileSync("./app.js", "utf8");
  const css = fs.readFileSync("./styles.css", "utf8");
  assert(
    /resumeLiveCook\(\)/.test(guideSrc) &&
      /planStatus\(record\)\.label === "Cooking now"/.test(guideSrc),
    "a reload mid-cook goes back into the running cook",
  );
  assert(
    /session\.dishes\.length === 1\)/.test(guideSrc),
    "one queued dish and an empty box plans that dish",
  );
  assert(
    /currentRecipeId === id\) resetToStart\(\)/.test(appSrc),
    "deleting the plan on screen closes it",
  );
  assert(
    !/\.chomp-card \{[^}]*position: sticky/.test(css) &&
      /\.step-side \{\s*grid-column: 2;\s*justify-self: start;/.test(css),
    "the plan card scrolls with the page, and the phone status pill doesn't stretch",
  );
  assert(
    /"Not checked off yet"/.test(guideSrc) &&
      !/!\(cooking && item\.done\)/.test(guideSrc) &&
      /item\.detail && !item\.done/.test(guideSrc),
    "during the cook, open prep stays on screen and a checked one stays, short, so it can be unticked",
  );
}
assert(serverCode.includes("/ready"), "server has readiness check endpoint");
assert(serverCode.includes("GoogleGenerativeAI"), "server uses Gemini AI");

// MCP tool exposure
console.log("\nMCP Server Tests:");
assert(
  pkg.dependencies["@modelcontextprotocol/server"],
  "MCP server dependency exists",
);
assert(
  pkg.dependencies["@modelcontextprotocol/node"],
  "MCP node transport dependency exists",
);
assert(serverCode.includes('app.post("/mcp"'), "server has MCP endpoint");
assert(
  serverCode.includes('"plan_cook"') &&
    !serverCode.includes('"generate_recipe"') &&
    serverCode.includes("planFromGoal({ ...body, goal: args.meal }, options)"),
  "the MCP tool plans a cook with the same planner as the website",
);
assert(
  serverCode.includes("async function generateRecipe("),
  "recipe generation logic is a shared function, not duplicated",
);
assert(
  serverCode.includes("MCP_DAILY_RECIPE_LIMIT"),
  "MCP path has its own daily budget guard",
);
assert(
  serverCode.includes("MCP_BUDGET_FILE") &&
    serverCode.includes("REST_HOURLY_RECIPE_LIMIT"),
  "MCP budget is file-persisted and the website has a server-side hourly cap",
);
assert(
  serverCode.indexOf('error.reason === "rate_limited"') <
    serverCode.indexOf(
      "if (isQuotaError(error)) {\n    usageStats.quotaErrors++;\n    const retryDelay = extractRetryDelay(error);\n    const retrySeconds = retryDelay ? Math.ceil(retryDelay / 1000) : null;\n    const wait",
    ) &&
    serverCode.includes('console.warn("Rate limited:"') &&
    !serverCode.includes("Hourly recipe limit"),
  "the site's own hourly limit says so plainly, below ERROR, never as the model's quota",
);
assert(fs.existsSync("./server.json"), "MCP registry manifest exists");

// HTML content validation
console.log("\nFrontend Tests:");
const html = fs.readFileSync("./index.html", "utf8");
const css = fs.existsSync("./styles.css")
  ? fs.readFileSync("./styles.css", "utf8")
  : "";
const js = fs.existsSync("./app.js") ? fs.readFileSync("./app.js", "utf8") : "";

assert(html.includes("Chomptron"), "HTML includes Chomptron branding");
assert(html.includes("recipe"), "HTML mentions recipes");
assert(
  html.includes("styles.css") || css.length > 0,
  "HTML links to styles.css or CSS is present",
);
assert(
  html.includes("app.js") || js.length > 0,
  "HTML links to app.js or JS is present",
);
assert(
  html.includes("/api/generate-recipe") || js.includes("/api/generate-recipe"),
  "App calls recipe API",
);
assert(html.includes("ingredients"), "HTML has ingredients input");

// Recipe History & Favorites feature tests
console.log("\nRecipe History & Favorites Tests:");
assert(
  html.includes("RecipeManager") || js.includes("RecipeManager"),
  "App includes RecipeManager object",
);
assert(
  html.includes("getRecipes") || js.includes("getRecipes"),
  "App has getRecipes function",
);
assert(
  html.includes("saveRecipe") || js.includes("saveRecipe"),
  "App has saveRecipe function",
);
assert(
  html.includes("toggleFavorite") || js.includes("toggleFavorite"),
  "App has toggleFavorite function",
);
assert(
  html.includes("clearAll") || js.includes("clearAll"),
  "App has clearAll function",
);
assert(
  html.includes("extractRecipeName") || js.includes("extractRecipeName"),
  "App has recipe name extraction",
);
assert(
  html.includes("renderHistory") || js.includes("renderHistory"),
  "App has renderHistory function",
);
assert(
  html.includes("filterHistory") || js.includes("filterHistory"),
  "App has filterHistory function",
);
assert(
  html.includes("showFavorites") || js.includes("showFavorites"),
  "App has showFavorites function",
);
assert(
  html.includes("showAllHistory") || js.includes("showAllHistory"),
  "App has showAllHistory function",
);
assert(
  html.includes("loadRecipe") || js.includes("loadRecipe"),
  "App has loadRecipe function",
);
assert(
  html.includes("updateFavoriteButton") || js.includes("updateFavoriteButton"),
  "App has updateFavoriteButton function",
);

// UI Component tests
console.log("\nHistory UI Component Tests:");
assert(
  html.includes('class="history-toggle"'),
  "HTML has history toggle button",
);
assert(html.includes('id="historyPanel"'), "HTML has history panel element");
assert(html.includes('id="historySearch"'), "HTML has history search input");
assert(html.includes('id="historyList"'), "HTML has history list container");
assert(html.includes('id="favoriteBtn"'), "HTML has favorite toggle button");
assert(
  html.includes("toggleHistory") || js.includes("toggleHistory"),
  "App has toggleHistory function",
);
{
  const guideCode = fs.readFileSync("./guide.js", "utf8");
  const serverCode = fs.readFileSync("./server.js", "utf8");
  const { normalizeChart: normal } = require("./plan.js");
  const step = normal({
    steps: [
      {
        name: "Mash half the beans.",
        doneTest: "It's thick.",
        durationMinutes: 2,
      },
    ],
  }).steps[0];
  assert(
    guideCode.includes('window.addEventListener("hashchange", () => {') &&
      guideCode.includes(
        "if (!(chart.scale && chart.scale.stated === false)) chart.servings = people;",
      ) &&
      guideCode.includes("yieldText(chart) ||") &&
      serverCode.includes(
        "const chart = { ...scaled, ask: { ...scaled.ask, people: false } };",
      ) &&
      serverCode.includes("context.changes || null") &&
      guideCode.includes("        changes,\n") &&
      step.name === "Mash half the beans" &&
      guideCode.includes('renderVerdict("cookVerdict");') &&
      fs
        .readFileSync("./tools.js", "utf8")
        .includes('renderVerdict("reviewVerdict");') &&
      html.includes(
        '<div id="cookVerdict" class="cook-verdict" hidden></div>',
      ) &&
      html.includes('<p id="nextTime" class="next-time" hidden></p>') &&
      step.doneTest === "It's thick",
    "a share link opens in a tab already open, a recipe's yield isn't asked for or overwritten by a headcount, and a step's own full stop isn't doubled",
  );
}
assert(
  html.includes('onclick="backUpRecipes()"') &&
    html.includes('onchange="restoreRecipes(this)"') &&
    html.includes('<script src="backup.js" defer></script>') &&
    !html.includes("exportJSON()") &&
    fs
      .readFileSync("./server.js", "utf8")
      .includes('"/backup.js": "backup.js"'),
  "Your recipes backs up to one zip and restores from it, and backup.js ships with the app",
);

// The backup: a zip by hand, the text copy, and a restore that only adds.
const backupChecks = (async () => {
  const Backup = require("./backup.js");
  const BookModule = require("./book.js");
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  assert(
    Backup.crc32(encoder.encode("123456789")) === 0xcbf43926,
    "the backup's zip checksum is CRC-32",
  );
  const photoBytes = new Uint8Array([255, 216, 255, 224, 0, 16, 1, 2, 3]);
  const zipped = Backup.zipFiles([
    { name: "recipes/crème.txt", bytes: encoder.encode("hello") },
    { name: "photos/a-1.jpg", bytes: photoBytes },
  ]);
  const unzipped = await Backup.unzipFiles(zipped);
  assert(
    unzipped.length === 2 &&
      unzipped[0].name === "recipes/crème.txt" &&
      decoder.decode(unzipped[0].bytes) === "hello" &&
      unzipped[1].bytes.join() === photoBytes.join(),
    "a backup zip reads back byte for byte, names in UTF-8",
  );
  // A zip another tool re-saved deflates its entries.
  {
    const zlib = require("zlib");
    const body = encoder.encode("deflated text ".repeat(20));
    const packed = zlib.deflateRawSync(body);
    const stored = Backup.zipFiles([{ name: "x.txt", bytes: body }]);
    const nameLength = 5;
    const out = new Uint8Array(stored.length - body.length + packed.length);
    out.set(stored.subarray(0, 30 + nameLength));
    out.set(packed, 30 + nameLength);
    const central = stored.subarray(30 + nameLength + body.length);
    out.set(central, 30 + nameLength + packed.length);
    const fix = new DataView(out.buffer);
    fix.setUint16(8, 8, true);
    fix.setUint32(18, packed.length, true);
    const c = 30 + nameLength + packed.length;
    fix.setUint16(c + 10, 8, true);
    fix.setUint32(c + 20, packed.length, true);
    fix.setUint32(out.length - 6, c, true);
    const read = await Backup.unzipFiles(out);
    assert(
      decoder.decode(read[0].bytes) === decoder.decode(body),
      "restore reads a deflated zip too",
    );
  }
  const record = {
    id: "1765000000000",
    ingredients: "https://example.com/coconut-rice",
    recipe: "**Recipe Name:** Coconut Rice",
    recipeName: "Coconut Rice",
    timestamp: "2026-12-03T18:00:00.000Z",
    favorite: true,
    chart: null,
    guideStage: null,
    book: {
      kind: "link",
      text: "Coconut Rice\nServes 4\nIngredients\n- 2 cups jasmine rice, rinsed\n- 1 can coconut milk (13.5 oz)\n- 1 1/4 cups water\n- 2 tbsp coconut oil\nSteps\n1. Cook 18 minutes.",
      url: "https://example.com/coconut-rice",
      savedAt: "2026-12-03",
    },
    bookMarks: [
      {
        line: 5,
        start: 2,
        end: 12,
        printed: "1 1/4 cups",
        value: "1 cup",
        note: "rice cooker runs wet",
        ink: "pen",
      },
      {
        line: 6,
        start: 2,
        end: 8,
        printed: "2 tbsp",
        value: "2 tsp",
        ink: "pencil",
      },
    ],
    bookAdds: ["Rice in the rice cooker, white rice setting"],
    cooks: [
      { day: "2026-12-10", timed: false, at: 2 },
      { day: "2026-12-03", timed: true, late: 0, people: 4, at: 1 },
    ],
    batch: 2,
  };
  const copy = Backup.recipeText(record, 0, BookModule);
  assert(
    copy.startsWith(
      "Coconut Rice\nFrom example.com on Dec 3, 2026: https://example.com/coconut-rice\n\nServes 4",
    ) &&
      copy.includes(
        "- 1 1/4 cups [we use: 1 cup] water\n    Note: rice cooker runs wet",
      ) &&
      copy.includes("- 2 tbsp [trying: 2 tsp] coconut oil") &&
      copy.includes(
        "Our own steps (not in the recipe):\n- Rice in the rice cooker",
      ) &&
      copy.includes(
        "Made twice:\n- Dec 10, 2026, made by heart.\n- Dec 3, 2026, for 4, timed with chomptron, dinner on time.",
      ),
    "the text copy cites the source, puts each mark beside the printed value, and keeps the steps and cooks",
  );
  globalThis.ChompBook = BookModule;
  const photo = {
    mimeType: "image/jpeg",
    data: Buffer.from(photoBytes).toString("base64"),
  };
  const card = {
    ...record,
    id: "1765000000001",
    recipeName: "Grandma's Card",
    book: {
      kind: "photo",
      text: "Grandma's Card\n1 cup sugar",
      url: "javascript:alert(1)",
      savedAt: "2026-12-01",
    },
    guideStage: "cook",
    startedAt: 5,
  };
  const files = Backup.backupFiles(
    [record, card],
    new Map([[card.id, [photo]]]),
  );
  const manifest = JSON.parse(decoder.decode(files[0].bytes));
  assert(
    files.map((file) => file.name).join() ===
      "recipes.json,recipes/coconut-rice.txt,photos/grandma-s-card-1.jpg,recipes/grandma-s-card.txt" &&
      manifest.schema === 1 &&
      manifest.recipes[1].photos[0].path === "photos/grandma-s-card-1.jpg" &&
      decoder
        .decode(files[3].bytes)
        .includes("The photo is in the photos folder."),
    "a backup is recipes.json, a text copy of each recipe, and the photos beside them",
  );
  const restored = await Backup.readBackup(Backup.zipFiles(files));
  const back = restored.records[1];
  assert(
    restored.records.length === 2 &&
      restored.records[0].bookMarks.length === 2 &&
      restored.records[0].batch === 2 &&
      restored.records[0].favorite === true &&
      back.book.url === null &&
      back.guideStage === null &&
      back.startedAt === null &&
      restored.photos.get(card.id)[0].data === photo.data,
    "a restore brings back the marks, steps, cooks and photos, drops a bad link and never resumes a cook",
  );
  const legacy = await Backup.readBackup(
    encoder.encode(
      JSON.stringify([
        {
          id: "1700",
          recipe: "Old soup",
          recipeName: "Old soup",
          ingredients: "soup",
          timestamp: "2025-01-01T00:00:00.000Z",
        },
        { nope: 1 },
      ]),
    ),
  );
  assert(
    legacy.records.length === 1 && legacy.records[0].recipe === "Old soup",
    "a JSON file from the old export still restores",
  );
  const here = [
    { ...record, timestamp: "2026-12-05T00:00:00.000Z" },
    {
      id: "9",
      book: { text: card.book.text },
      timestamp: "2026-11-01T00:00:00.000Z",
    },
  ];
  const merged = Backup.mergeRecords(
    here,
    restored.records.concat(legacy.records),
  );
  const full = Backup.mergeRecords(here, legacy.records, 2);
  assert(
    merged.added.length === 1 &&
      merged.added[0].id === "1700" &&
      merged.same === 2 &&
      merged.list.length === 3 &&
      merged.list[0].timestamp === "2026-12-05T00:00:00.000Z" &&
      full.added.length === 0 &&
      full.over === 1,
    "restoring only adds: a recipe already here (same id or same text) stays as it is, and a limit holds when one is given",
  );
  let refused = "";
  try {
    await Backup.readBackup(
      encoder.encode(
        JSON.stringify({ app: "chomptron", schema: 9, recipes: [] }),
      ),
    );
  } catch (error) {
    refused = error.message;
  }
  assert(
    refused.includes("newer chomptron"),
    "a backup from a newer schema is refused, not half read",
  );
})().catch((error) => assert(false, `the backup checks ran (${error.stack})`));
assert(
  html.includes("clearHistory") || js.includes("clearHistory"),
  "App has clearHistory function",
);

// CSS styling tests
console.log("\nHistory Styling Tests:");
assert(
  html.includes(".history-toggle") || css.includes(".history-toggle"),
  "App has history toggle button styles",
);
assert(
  html.includes(".history-panel") || css.includes(".history-panel"),
  "App has history panel styles",
);
assert(
  html.includes(".recipe-item") || css.includes(".recipe-item"),
  "App has recipe item styles",
);
assert(
  html.includes(".favorite-btn") || css.includes(".favorite-btn"),
  "App has favorite button styles",
);
assert(
  html.includes(".empty-history") || css.includes(".empty-history"),
  "App has empty state styles",
);
assert(
  html.includes(".history-panel.open") || css.includes(".history-panel.open"),
  "App has open panel state styles",
);
assert(
  html.includes(".favorite-toggle-btn") || css.includes(".favorite-toggle-btn"),
  "App has favorite toggle styles",
);

// Mobile responsive tests
console.log("\nMobile Responsive Tests:");
assert(
  html.includes("@media (max-width: 768px)") ||
    css.includes("@media (max-width: 768px)"),
  "App has tablet breakpoint",
);
assert(
  html.includes("@media (max-width: 600px)") ||
    css.includes("@media (max-width: 600px)"),
  "App has mobile breakpoint",
);

// Accounts and storage: a record split into the stored model and put back together.
console.log("\nAccount storage tests:");
{
  const CloudModel = require("./cloud.js");
  const cloudCode = fs.readFileSync("./cloud.js", "utf8");
  const record = {
    id: "1734700000000",
    ingredients: "https://example.com/biscuits",
    recipe: "**Recipe Name:** Biscuits\n\n",
    recipeName: "Grandma's Biscuits",
    timestamp: "2026-12-20T18:00:00.000Z",
    favorite: true,
    rating: 0,
    servingSize: null,
    dietaryPreferences: {},
    book: {
      kind: "link",
      text: "Biscuits\n2 cups flour\n1 cup buttermilk",
      url: "https://www.example.com/biscuits",
      savedAt: "2026-12-20",
    },
    bookMarks: [
      {
        id: "m2-0-6",
        line: 2,
        start: 0,
        end: 5,
        printed: "1 cup",
        value: "3/4 cup",
        note: "too wet",
        ink: "pen",
        kind: "book",
        from: "you",
        at: "2026-12-20",
      },
      {
        id: "m1-0-6",
        line: 1,
        start: 0,
        end: 6,
        printed: "2 cups",
        value: "2 1/4 cups",
        note: "",
        ink: "pencil",
        kind: "book",
        from: "you",
        at: null,
      },
    ],
    bookAdds: ["Chill the dough 20 minutes"],
    cooks: [
      { day: "2026-12-20", timed: false, at: 1734720000000, verdict: "keeper" },
      {
        day: "2026-12-01",
        timed: true,
        at: 1733000000000,
        steps: [{ name: "Bake", planned: 15, took: 18 }],
      },
    ],
    have: [1],
    batch: 2,
    chart: { title: "Biscuits", steps: [{ id: "a", grid: [[1, 2], [3]] }] },
    guideStage: "cook",
    startedAt: 1734720000000,
    marks: { a: "done" },
    log: {},
    marksPlanned: "x",
    request: { kind: "recipe", payload: { tweaks: "for 6" } },
    leftAt: null,
  };
  const doc = CloudModel.recipeDoc(record, "ann");
  const plan = { state: CloudModel.planState(record) };
  const back = CloudModel.toRecord(record.id, doc, plan, "ann");
  // Shelves: kept with the recipe, apart from its text, and left alone by older copies of
  // the app, which send their changes field by field and never name it.
  const shelved = CloudModel.recipeDoc(
    { ...record, shelf: "Mom's cookbook" },
    "ann",
  );
  const olderCopy = { ...CloudModel.liveFields(record, "ann") };
  delete olderCopy.shelf;
  const shelfMoves = CloudModel.diff(olderCopy, {
    ...olderCopy,
    batch: 2,
  }).map(([path]) => path.join("."));
  assert(
    shelved.shelf === "Mom's cookbook" &&
      CloudModel.toRecord(record.id, shelved, null, "ann").shelf ===
        "Mom's cookbook" &&
      CloudModel.toRecord(
        record.id,
        { ...shelved, shelf: undefined },
        null,
        "ann",
      ).shelf === "" &&
      !shelfMoves.some((path) => path.startsWith("shelf")) &&
      require("./backup.js").cleanRecord({ ...record, shelf: "Mom's cookbook" })
        .shelf === "Mom's cookbook",
    "a recipe's shelf is stored, read back and backed up, and an older copy of the app never clears it",
  );
  const appForShelves = fs.readFileSync("./app.js", "utf8");
  const bookPage = new Function(
    `${appForShelves.match(/function bookPage\(record\) \{[\s\S]*?\n\}/)[0]}; return bookPage;`,
  )();
  const atPage = (text) => bookPage({ book: { text } });
  assert(
    atPage("Cake\nSteps\n1. Bake.\nNotes\nPages 112-113") === 112 &&
      atPage("Bars\nNotes\nHandwritten: Dad's favorite\nPage 58") === 58 &&
      atPage("Cake\nSteps\n1. Bake 2 pages of cookies.") === null &&
      atPage("Bread\nIngredients\n- 3 cups flour") === null &&
      /cleanShelf\(r\.shelf\) === shelfFilter/.test(appForShelves) &&
      /bookPage\(a\) \?\? Infinity/.test(appForShelves),
    "a shelf lists its recipes in the book's page order, from the photo reader's page note",
  );
  // Home, signed in: the cook under way, then the next meal, then the newest saved, five at most.
  const homeRecipes = new Function(
    `const HOME_RECENT = 5;\n${appForShelves.match(/function homeRecipes\([\s\S]*?\n\}/)[0]}; return homeRecipes;`,
  )();
  const labels = {
    cook: "Cooking now",
    soon: "Planned for Sat 6:00 PM",
    later: "Planned for Mon 6:00 PM",
  };
  const homeRow = (id, timestamp, kind, meal) => ({
    id,
    timestamp,
    kind,
    chart: meal ? { meal } : null,
  });
  const homeOrder = homeRecipes(
    [
      homeRow("new", "2026-12-27T10:00:00Z"),
      homeRow("later", "2026-12-01T10:00:00Z", "later", 300),
      homeRow("old", "2026-12-02T10:00:00Z"),
      homeRow("cook", "2026-11-01T10:00:00Z", "cook"),
      homeRow("soon", "2026-11-02T10:00:00Z", "soon", 200),
      homeRow("mid", "2026-12-10T10:00:00Z"),
      homeRow("oldest", "2026-10-10T10:00:00Z"),
    ],
    (r) => ({ label: labels[r.kind] || "Recipe" }),
    (chart) => chart.meal,
  ).map((r) => r.id);
  assert(
    homeOrder.join() === "cook,soon,later,new,mid" &&
      /renderAccount\(\);\n\s*renderHome\(\);/.test(appForShelves),
    "home shows the cook under way, the next meals soonest first, then the newest saved, five at most",
  );
  // Same content, whatever order the keys come back in.
  const canon = (value) =>
    JSON.stringify(value, (key, v) =>
      v && typeof v === "object" && !Array.isArray(v)
        ? Object.fromEntries(
            Object.entries(v).sort(([a], [b]) => a.localeCompare(b)),
          )
        : v,
    );
  const keys = [
    "id",
    "ingredients",
    "recipe",
    "recipeName",
    "timestamp",
    "favorite",
    "book",
    "bookAdds",
    "cooks",
    "have",
    "batch",
    "chart",
    "guideStage",
    "startedAt",
    "marks",
    "marksPlanned",
    "request",
  ];
  assert(
    keys.every((key) => canon(back[key]) === canon(record[key])) &&
      JSON.stringify(back.bookMarks.map((m) => m.id)) ===
        JSON.stringify(["m1-0-6", "m2-0-6"]) &&
      back.bookMarks[1].value === "3/4 cup" &&
      back.ownerUid === "ann",
    "a recipe stored in the account opens exactly as it was saved: book, marks, steps, cook log, pantry, star and the plan under way",
  );
  assert(
    doc.schema === 1 &&
      doc.original.kind === "page" &&
      doc.original.text === record.book.text &&
      doc.original.cite.url === record.book.url &&
      doc.original.cite.site === "example.com" &&
      doc.original.capturedBy === "ann" &&
      doc.original.capturedAt === "2026-12-20" &&
      doc.deleted === null &&
      doc.marks["m2-0-6"].by === "ann" &&
      doc.marks["m2-0-6"].readingHash ===
        CloudModel.textHash(record.book.text) &&
      doc.cooks["1734720000000"].verdict === "keeper" &&
      doc.starredBy.ann === true &&
      typeof plan.state === "string",
    "the stored recipe follows the model: an original with its citation, each mark and cook under its own key with its author, a personal star, and the plan as one string",
  );
  const photoBook = {
    ...record,
    book: {
      kind: "photo",
      text: "Read from the card",
      url: null,
      savedAt: "2026-12-20",
    },
  };
  const photoDoc = CloudModel.recipeDoc(photoBook, "ann", [
    { mimeType: "image/jpeg", data: "AAAA" },
    { mimeType: "image/jpeg", data: "BBBB" },
  ]);
  const draft = CloudModel.recipeDoc({ ...record, book: null }, "ann");
  assert(
    photoDoc.original.kind === "photo" &&
      photoDoc.original.text === "" &&
      photoDoc.reading.text === "Read from the card" &&
      JSON.stringify(photoDoc.original.photos.map((p) => p.path)) ===
        JSON.stringify([
          "boxes/ann/recipes/1734700000000/original/0.jpg",
          "boxes/ann/recipes/1734700000000/original/1.jpg",
        ]) &&
      CloudModel.toRecord(record.id, photoDoc, null, "ann").book.text ===
        "Read from the card" &&
      draft.original.kind === "draft" &&
      CloudModel.toRecord(record.id, draft, null, "ann").book === null &&
      CloudModel.planState({ ...record, chart: null }) === null,
    "a photo's original is its pictures (named at creation) with the reading beside it; a drafted meal is a draft with no book; no plan, no plan document",
  );
  const before = CloudModel.liveFields(record, "ann");
  const edited = {
    ...record,
    recipeName: "Grandma's",
    favorite: false,
    bookMarks: [{ ...record.bookMarks[0], value: "2/3 cup" }],
  };
  const changes = CloudModel.diff(before, CloudModel.liveFields(edited, "ann"));
  const paths = changes
    .map(
      ([path, value]) =>
        `${path.join(".")}=${value === undefined ? "deleted" : "set"}`,
    )
    .sort();
  assert(
    JSON.stringify(paths) ===
      JSON.stringify([
        "marks.m1-0-6=deleted",
        "marks.m2-0-6=set",
        "name=set",
        "starredBy.ann=deleted",
        "stats=set",
      ]) &&
      CloudModel.diff(before, CloudModel.liveFields(record, "ann")).length ===
        0,
    "a save sends only what changed: one field per mark, cook or star touched, so another device's notes are left alone",
  );
  assert(
    cloudCode.includes("persistentLocalCache") &&
      cloudCode.includes("persistentMultipleTabManager") &&
      cloudCode.includes('"recipes",') &&
      cloudCode.includes("ReCaptchaEnterpriseProvider") &&
      cloudCode.includes("connectFirestoreEmulator") &&
      /if \(!LOCAL\) \{\s*try \{\s*fb\.initializeAppCheck/.test(cloudCode) &&
      !/await fb\.(setDoc|updateDoc)/.test(cloudCode),
    "the account works offline (Firestore's cache, every tab), writes never wait on the network, App Check guards the real database and local copies use the emulators",
  );
  assert(
    !js.includes("localStorage.setItem(this.storageKey") &&
      !js.includes('"chomptron_recipes"') &&
      js.includes("this.trash.unshift(recipe);") &&
      js.includes("Cloud.trash(id);") &&
      js.includes("Cloud.trash(id, true);") &&
      html.includes('id="googleSignInBtn"') &&
      html.includes('id="emailSignInForm"') &&
      html.includes('id="keepNote"') &&
      html.includes('id="trashBtn"') &&
      js.includes('window.addEventListener("beforeunload"') &&
      html.indexOf('src="vendor/firebase.js"') <
        html.indexOf('src="cloud.js"') &&
      html.indexOf('src="cloud.js"') < html.indexOf('src="app.js"'),
    "saving needs an account: nothing is kept in this browser's storage, signed-out work is flagged and guarded on leaving, sign-in is Google or an email link, and deleting goes to a trash you can bring recipes back from",
  );
  assert(
    serverCode.includes('"/cloud.js": "cloud.js"') &&
      serverCode.includes('"/vendor/firebase.js": "vendor/firebase.js"') &&
      serverCode.includes('res.set("Content-Encoding", "gzip")') &&
      fs
        .readFileSync("./vendor/firebase.js", "utf8")
        .startsWith(
          `/* Firebase JS SDK ${require("./node_modules/firebase/package.json").version},`,
        ),
    "the Firebase SDK is bundled from the installed version, served gzipped, and cached with the app shell",
  );
}

// Recipe save integration
console.log("\nRecipe Save Integration Tests:");
assert(
  (html.includes("RecipeManager.saveRecipe") ||
    js.includes("RecipeManager.saveRecipe")) &&
    (html.includes("ingredients") || js.includes("ingredients")) &&
    (html.includes("data.recipe") || js.includes("data.recipe")),
  "App auto-saves recipes on generation",
);
assert(
  html.includes("RecipeManager.currentRecipeId") ||
    js.includes("RecipeManager.currentRecipeId"),
  "App tracks current recipe ID",
);

// Parser, scaling, and share-link behavior
console.log("\nRecipe behavior tests:");
const vm = require("vm");
const domNode = () => ({
  value: "",
  textContent: "",
  disabled: false,
  checked: false,
  classList: {
    add() {},
    remove() {},
    toggle() {},
    contains() {
      return false;
    },
  },
  setAttribute() {},
  addEventListener() {},
  focus() {},
});
const recipeSandbox = {
  console,
  localStorage: {
    getItem() {
      return null;
    },
    setItem() {},
    removeItem() {},
  },
  document: {
    body: domNode(),
    querySelector: () => domNode(),
    querySelectorAll: () => [],
    getElementById: () => domNode(),
    addEventListener() {},
  },
  window: {
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener() {},
    location: { origin: "https://chomptron.com", pathname: "/" },
  },
  navigator: {},
  TextEncoder,
  TextDecoder,
  btoa,
  atob,
  setTimeout,
  clearTimeout,
};
vm.createContext(recipeSandbox);
vm.runInContext(js, recipeSandbox, { filename: "app.js" });

const sampleRecipe = `**Recipe Name:** Rustic Garlic-Tomato Braised Chicken

**Serving Size:** 2 servings

**Prep Time:** 10 minutes

**Ingredients:**
- 2 medium chicken breasts (or 4 boneless thighs)
- 1/2 yellow onion, finely diced

**Instructions:**
1. **Prep the chicken:** Pat dry.
2. **Sear:** Heat the oil for 4–5 minutes.

**Tips:**
- Add a kick: red pepper.
`;
const parsedRecipe = recipeSandbox.parseRecipe(sampleRecipe);
assert(
  parsedRecipe.name === "Rustic Garlic-Tomato Braised Chicken",
  "parser drops the Recipe Name label",
);
assert(parsedRecipe.servingSize === 2, "parser reads a bold serving size");
assert(
  parsedRecipe.ingredients.length === 2,
  "parser reads a bold Ingredients header",
);
assert(
  parsedRecipe.instructions.length === 2,
  "parser reads numbered steps under a bold header",
);
assert(parsedRecipe.tips.length === 1, "parser keeps tips as separate lines");
assert(
  recipeSandbox
    .scaleIngredientText(parsedRecipe.ingredients[0], 1.5)
    .startsWith("3 medium"),
  "1.5x scales the chicken amount",
);
assert(
  recipeSandbox.scaleIngredientText("1/2 yellow onion", 1.5) ===
    "3/4 yellow onion",
  "1.5x scales a fraction",
);
const shared = recipeSandbox.decodeSharePayload(
  recipeSandbox.encodeSharePayload({
    name: parsedRecipe.name,
    ingredients: "chicken",
    recipe: sampleRecipe,
  }),
);
assert(shared.recipe.includes("4–5"), "share links round-trip an en dash");
assert(
  !js.includes('e.key === "Enter" && !e.shiftKey'),
  "Enter in the ingredient box does not submit",
);
assert(
  /class="history-toggle"[\s\S]{0,200}Your recipes/.test(html),
  "history button has a name",
);
assert(html.includes("<h1"), "page has an h1");
assert(html.includes("inert"), "closed history panel is inert");
assert(
  html.includes('class="dark-mode"') &&
    html.includes('matchMedia("(prefers-color-scheme: light)")') &&
    js.includes('lightScheme.addEventListener("change", followScheme)') &&
    !html.includes("theme-toggle"),
  "light or dark follows the phone, dark when it has no setting",
);

console.log("\nCook chart tests:");
const {
  normalizeChart,
  stepStatus,
  dueNudges,
  activeTip,
  activeCues,
  axisTick,
  replanLate,
  slackOf,
  kitchenRows,
  calendarFile,
  reviewOf,
  spanMinutes,
  suggestedStart,
  formatDuration,
  prepAt,
  serveDate,
  statusIn,
  blockedBy,
  normalizeKitchen,
  describeKitchen,
  saysWhen,
  saysTime,
  resolveDay,
  saysPeople,
  checkSchedule,
  addPreheats,
  addPrepTime,
  flowOf,
  shortIngredient,
} = require("./plan");

const dinner = normalizeChart({
  title: "Dinner",
  serveAt: "16:00",
  servings: 8,
  products: ["turkey", "onion", "onion"],
  steps: [
    {
      id: "turkey",
      lane: "Oven",
      name: "Roast turkey",
      startMinute: 0,
      durationMinutes: 195,
      doneTest: "165 F in the thigh",
      nudge: "Turkey in.",
      tip: "Use a thermometer.",
      handsOn: true,
    },
    {
      id: "water",
      lane: "Pot",
      name: "Potato water",
      startMinute: 150,
      durationMinutes: 18,
      doneTest: "Rolling boil",
      nudge: "Potato water on.",
      tip: "",
      handsOn: true,
    },
    {
      id: "onion",
      lane: "Hands",
      name: "Dice onion",
      startMinute: 150,
      durationMinutes: 6,
      doneTest: "Quarter inch",
      nudge: "Dice the onion.",
      tip: "Keep the pieces even.",
      handsOn: true,
    },
    {
      id: "rest",
      lane: "Oven",
      name: "Rest",
      startMinute: 195,
      durationMinutes: 40,
      doneTest: "40 minutes elapsed",
      nudge: "Let the turkey rest.",
      tip: "",
      handsOn: false,
    },
  ],
});

assert(dinner.products.length === 2, "duplicate products collapse");
assert(spanMinutes(dinner) === 235, "span runs through the rest");
assert(
  stepStatus(dinner.steps[0], -1, undefined) === "waiting",
  "future step waits",
);
assert(
  stepStatus(dinner.steps[0], 0, undefined) === "due",
  "a step is due at its start",
);
assert(
  stepStatus(dinner.steps[0], 10, "running") === "running",
  "a started step is running",
);
assert(
  stepStatus(dinner.steps[0], 200, "running") === "late",
  "a step past its duration is late",
);
assert(stepStatus(dinner.steps[0], 200, "done") === "done", "done stays done");
const parallel = dueNudges(dinner, 150, { turkey: "done" });
assert(
  parallel.includes("Potato water on."),
  "water nudge fires with the onion",
);
assert(
  parallel.includes("Dice the onion."),
  "onion nudge fires with the water",
);
assert(
  activeTip(dinner, 151, {
    turkey: "done",
    onion: "running",
    water: "running",
  }) === "Keep the pieces even.",
  "the tip hangs on the hands step",
);
assert(
  activeTip(dinner, 20, { turkey: "running" }) === "",
  "a long roast stays quiet while it runs",
);
assert(
  activeTip(dinner, 190, { turkey: "running" }) === "Use a thermometer.",
  "the tip returns when the done test is close",
);
const egg = normalizeChart({
  title: "Fried egg",
  steps: [
    {
      id: "thaw",
      name: "Thaw the turkey",
      startMinute: 0,
      durationMinutes: 4 * 1440,
      doneTest: "No ice in the cavity",
      nudge: "Turkey in the fridge.",
      handsOn: true,
    },
    {
      id: "egg",
      name: "Fry the egg",
      startMinute: 4 * 1440,
      durationMinutes: 3,
      doneTest: "Yolk still loose",
      nudge: "Egg in the pan.",
      cues: [
        { afterMinutes: 1.5, text: "Flip. The white is set." },
        { afterMinutes: 9, text: "This cue is clamped." },
      ],
    },
  ],
});
assert(formatDuration(4 * 1440) === "4 days", "a thaw reads in days");
assert(
  egg.steps[1].cues[0].afterMinutes === 1.5,
  "a flip keeps its half minute",
);
assert(egg.steps[1].cues[1].afterMinutes === 3, "a cue stays inside its step");
assert(
  activeCues(egg, 4 * 1440 + 1.4, { egg: "running" }).length === 0,
  "a flip stays quiet before its moment",
);
assert(
  activeCues(egg, 4 * 1440 + 1.5, { egg: "running" })[0] ===
    "Flip. The white is set.",
  "a flip is spoken when its moment arrives",
);
assert(
  activeCues(egg, 4 * 1440 + 1.5, {}).length === 0,
  "a flip waits until the step is started",
);
assert(axisTick(4 * 1440) === 1440, "a multi-day chart ticks by day");
assert(axisTick(235) === 60, "a dinner chart ticks by hour");
const slipped = replanLate(dinner, 210, { turkey: "running" });
assert(
  slipped.chart.steps.find((step) => step.id === "rest").startMinute === 215 &&
    slipped.moved.map((step) => step.id).join() === "rest" &&
    slipped.delay === 20,
  "a late turkey pushes the rest behind it, and dinner by the overrun",
);
assert(
  slipped.chart.steps.find((step) => step.id === "water").startMinute === 150,
  "a step that doesn't wait on the late one does not move",
);
const kept = replanLate(dinner, 210, { turkey: "done", rest: "done" });
assert(
  kept.chart === dinner && !kept.late.length,
  "nothing late, nothing moves",
);

console.log("\nSolver tests:");
{
  const Solve = require("./solve.js");
  const Plan = require("./plan.js");
  const fullKitchen = {
    items: Plan.KITCHEN.map((item) => item.id).filter(
      (id) => id !== "second-oven",
    ),
    burners: 4,
  };
  // The re-plan mid-cook: same answers as the old push-back where it was right.
  const late = Solve.replan(dinner, 210, { turkey: "running" }, fullKitchen);
  assert(
    late.chart.steps.find((step) => step.id === "rest").startMinute === 215 &&
      late.moved.map((step) => step.id).join() === "rest" &&
      late.delay === 20,
    "the solver's re-plan moves the rest behind a late turkey, and dinner by the overrun",
  );
  assert(
    late.chart.steps.find((step) => step.id === "water").startMinute === 150,
    "a due step that doesn't wait on the late one stays put",
  );
  assert(
    late.heldUntil.turkey === 215 &&
      Object.keys(late.heldUntil).join() === "turkey",
    "the re-plan says how long it gave the late step, so the card stops calling it late",
  );
  const calm = Solve.replan(
    dinner,
    210,
    { turkey: "done", rest: "done" },
    fullKitchen,
  );
  assert(
    calm.chart === dinner && !calm.late.length,
    "nothing late, no re-plan",
  );
  // A late ham in a one-oven kitchen: the oven still has to climb to 400 F afterward.
  const ham = JSON.parse(
    fs.readFileSync("examples/christmas-ham.json", "utf8"),
  );
  const hamMarks = {};
  ham.steps.forEach((step) => {
    if (step.startMinute + step.durationMinutes <= 115)
      hamMarks[step.id] = "done";
  });
  hamMarks["bake-ham"] = "running";
  const hamLate = Solve.replan(ham, 125, hamMarks, fullKitchen);
  const heat = hamLate.chart.steps.find((step) => step.id === "heat-oven-400");
  assert(
    hamLate.delay === 10 &&
      heat.startMinute === 130 &&
      !Plan.checkTiming(hamLate.chart, fullKitchen).length,
    "a late ham re-plans with the oven heat after it, and the plan still fits",
  );
  // Every example plan, re-timed, still fits the kitchen and gets no longer by much.
  fs.readdirSync("examples").forEach((file) => {
    const chart = JSON.parse(fs.readFileSync(`examples/${file}`, "utf8"));
    const solved = Solve.solveChart(chart, fullKitchen);
    assert(
      solved.solved &&
        !Plan.checkTiming(solved.chart, fullKitchen).length &&
        Plan.spanMinutes(solved.chart) <= Plan.spanMinutes(chart) + 6,
      `the solver re-times ${file} to fit, about as short`,
    );
  });
  const twice = [1, 2].map((run) =>
    JSON.stringify(Solve.solveChart(ham, fullKitchen).chart.steps, null, run),
  );
  assert(
    twice[0].replace(/\s/g, "") === twice[1].replace(/\s/g, ""),
    "the solver gives the same plan every time",
  );
  // A menu's cooking belongs to a dish: one step for two dishes goes back to the model.
  const merged = {
    dishes: [
      { id: "stuffing", name: "Stuffing" },
      { id: "casserole", name: "Green bean casserole" },
    ],
    steps: [
      {
        id: "mix",
        name: "Mix the stuffing",
        startMinute: 0,
        durationMinutes: 10,
        uses: "hands",
        dish: "stuffing",
      },
      {
        id: "beans",
        name: "Assemble the casserole",
        startMinute: 10,
        durationMinutes: 10,
        uses: "hands",
        dish: "casserole",
      },
      {
        id: "both",
        name: "Bake stuffing and casserole",
        startMinute: 20,
        durationMinutes: 30,
        uses: "oven",
        ovenF: 350,
        after: ["mix", "beans"],
      },
      {
        id: "water",
        name: "Bring a pot of water to a boil",
        startMinute: 0,
        durationMinutes: 12,
        uses: "burner",
      },
      {
        id: "plate",
        name: "Plate the meal",
        startMinute: 50,
        durationMinutes: 5,
        uses: "hands",
      },
    ],
  };
  assert(
    Plan.mergedSteps(merged)
      .map((step) => step.id)
      .join() === "both" &&
      Plan.checkSchedule(merged, fullKitchen).some((line) =>
        line.startsWith('"Bake stuffing and casserole" cooks for no dish'),
      ),
    "a menu step that cooks two dishes at once goes back to be split; water and plating don't",
  );
  // Links that only queue one dish behind another for the oven are dropped, so dishes at
  // one temperature bake together; a link that carries food (gravy after the turkey) stays.
  const queued = Solve.solveChart(
    {
      dishes: [
        { id: "casserole", name: "Casserole" },
        { id: "bacon", name: "Bacon" },
        { id: "turkey", name: "Turkey" },
        { id: "gravy", name: "Gravy" },
      ],
      steps: [
        {
          id: "bake-casserole",
          name: "Bake the casserole",
          startMinute: 0,
          durationMinutes: 45,
          uses: "oven",
          ovenF: 350,
          dish: "casserole",
        },
        {
          id: "bake-bacon",
          name: "Bake the bacon",
          startMinute: 45,
          durationMinutes: 20,
          uses: "oven",
          ovenF: 350,
          dish: "bacon",
          after: ["bake-casserole"],
        },
        {
          id: "roast-turkey",
          name: "Roast the turkey",
          startMinute: 0,
          durationMinutes: 60,
          uses: "oven",
          ovenF: 350,
          dish: "turkey",
        },
        {
          id: "make-gravy",
          name: "Make the gravy",
          startMinute: 60,
          durationMinutes: 10,
          uses: "burner",
          dish: "gravy",
          after: ["roast-turkey"],
        },
      ],
    },
    fullKitchen,
  ).chart.steps;
  const at = (id) => queued.find((step) => step.id === id);
  assert(
    at("bake-bacon").startMinute < at("bake-casserole").startMinute + 45 &&
      !at("bake-bacon").after.includes("bake-casserole") &&
      at("make-gravy").after.includes("roast-turkey") &&
      at("make-gravy").startMinute >= at("roast-turkey").startMinute + 60,
    "dishes queued for the oven bake together, and the gravy still waits for the turkey",
  );
  // A broiler heats in minutes: no 10-minute climb before it.
  const broil = Solve.solveChart(
    {
      steps: [
        {
          id: "roast",
          name: "Roast the potatoes",
          startMinute: 0,
          durationMinutes: 30,
          uses: "oven",
          ovenF: 400,
        },
        {
          id: "broil",
          name: "Broil the fish",
          startMinute: 30,
          durationMinutes: 6,
          uses: "oven",
          ovenF: 550,
          after: ["roast"],
        },
      ],
    },
    fullKitchen,
  ).chart.steps;
  assert(
    broil.find((step) => step.id === "heat-broiler").durationMinutes === 5,
    "the broiler gets a 5-minute preheat",
  );
  // Random plans: whatever the steps, the solved plan breaks no hard kitchen rule: order, the
  // oven's temperatures and load, burners, one-at-a-time gear, one cook's hands.
  let seed = 11;
  const random = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  const pick = (list) => list[Math.floor(random() * list.length)];
  let broken = 0;
  let slowest = 0;
  for (let round = 0; round < 150; round++) {
    const twoOvens = random() < 0.2;
    const kitchen = {
      items: [
        "oven",
        "stovetop",
        "air-fryer",
        ...(twoOvens ? ["second-oven"] : []),
      ],
      burners: 1 + Math.floor(random() * 4),
    };
    const count = 3 + Math.floor(random() * 18);
    const dishes = Math.floor(random() * 4);
    const steps = [];
    for (let i = 0; i < count; i++) {
      const uses = pick([
        "oven",
        "oven",
        "burner",
        "burner",
        "hands",
        "hands",
        "none",
        "air-fryer",
      ]);
      steps.push({
        id: `s${i}`,
        name: `Step ${i}`,
        startMinute: Math.floor(random() * 120),
        durationMinutes: 2 + Math.floor(random() * 60),
        uses,
        attended: uses === "burner" && random() < 0.5,
        ovenF: uses === "oven" ? pick([325, 350, 375, 400, 425, 450]) : null,
        dish: dishes > 1 ? `d${Math.floor(random() * dishes)}` : "",
        after: steps
          .filter(() => random() < 0.15)
          .map((other) => other.id)
          .slice(0, 3),
      });
    }
    const chart = {
      title: "Random",
      dishes:
        dishes > 1
          ? [...Array(dishes)].map((_, k) => ({
              id: `d${k}`,
              name: `Dish ${k}`,
            }))
          : [],
      steps,
    };
    const solved = Solve.solveChart(chart, kitchen);
    slowest = Math.max(slowest, solved.ms);
    // Waits are soft: a random plan can force food to sit. Everything else is a hard rule.
    const problems = Plan.checkTiming(solved.chart, kitchen).filter(
      (line) => !/going cold|nothing keeps it warm/.test(line),
    );
    if (!solved.solved || problems.length) {
      broken++;
      if (broken === 1) console.log(problems);
    }
  }
  assert(
    broken === 0,
    `150 random plans all solve to fit their kitchen (${broken} broke)`,
  );
  assert(slowest < 500, `the slowest random solve is quick (${slowest} ms)`);
}

const morning = new Date(2026, 10, 26, 9, 0, 0);
const start = suggestedStart(dinner, morning);
assert(start.getHours() === 12, "a 4:00 plate starts at noon");
assert(start.getMinutes() === 5, "noon start includes the 3 hr 55 min span");

// The burger night: buns, frozen beef and potatoes on hand, seven people, one gluten
// allergy, three days out.
const burgers = normalizeChart({
  title: "Burgers and oven fries for 7",
  mealAt: "2026-12-07T17:30",
  serveAt: "12:00",
  servings: 7,
  products: [
    { name: "ground beef", amount: "3 lb", section: "Meat", have: true },
    { name: "lettuce", amount: "1 head", section: "produce" },
    {
      name: "gluten-free buns",
      amount: "1 pack",
      section: "Bakery",
      have: false,
    },
    { name: "salt", section: "Spices", have: true },
  ],
  prep: [
    { name: "Shop", daysBefore: 1, time: "10:00", kind: "shop" },
    {
      name: "Move the beef to the fridge",
      daysBefore: 2,
      time: "20:00",
      kind: "thaw",
    },
    { name: "", daysBefore: 1 },
  ],
  dietNotes: ["The gluten-free burger cooks first, on a clean pan."],
  assumptions: ["Assumes 3 lb of beef. Check the package."],
  steps: [
    {
      id: "fries",
      name: "Oven fries",
      startMinute: 0,
      durationMinutes: 45,
      doneTest: "Crisp",
    },
    {
      id: "patties",
      name: "Cook patties",
      startMinute: 30,
      durationMinutes: 15,
      doneTest: "160 F",
    },
  ],
});
assert(burgers.mealAt === "2026-12-07T17:30", "a picked meal time is kept");
assert(
  burgers.serveAt === "17:30",
  "a picked meal time beats the model's serveAt",
);
assert(burgers.products[0].have === true, "on-hand beef is had");
assert(
  burgers.products[1].have === false,
  "a product without have:true is to buy",
);
assert(
  burgers.products[1].section === "Produce",
  "sections are matched without case",
);
assert(
  burgers.products[3].section === "Other",
  "an unknown section falls to Other",
);
assert(burgers.products[0].amount === "3 lb", "products keep their amounts");
assert(burgers.prep.length === 2, "a prep item without a name is dropped");
assert(burgers.prep[0].kind === "thaw", "the earliest prep comes first");
const thawAt = prepAt(burgers, burgers.prep[0]);
assert(
  thawAt.getDate() === 5 && thawAt.getHours() === 20,
  "the thaw lands two nights before the meal",
);
const burgerStart = suggestedStart(burgers, new Date(2026, 11, 4, 22, 8));
assert(
  burgerStart.getDate() === 7 &&
    burgerStart.getHours() === 16 &&
    burgerStart.getMinutes() === 45,
  "the cook starts 45 minutes before a dated meal",
);
assert(
  burgers.dietNotes.length === 1 && burgers.assumptions.length === 1,
  "notes are kept",
);
const legacy = normalizeChart({ products: ["onion"], steps: dinner.steps });
assert(
  legacy.products[0].have === true,
  "a saved chart's plain products stay had",
);

// A chart longer than a day, aimed at 4:00 with no date, never starts in the past.
const longCook = normalizeChart({
  serveAt: "16:00",
  steps: [
    {
      id: "thaw",
      name: "Thaw",
      startMinute: 0,
      durationMinutes: 4320,
      doneTest: "Thawed",
    },
    {
      id: "roast",
      name: "Roast",
      startMinute: 4320,
      durationMinutes: 240,
      doneTest: "165 F",
    },
  ],
});
const friday = new Date(2026, 11, 4, 22, 8);
const longStart = suggestedStart(longCook, friday);
assert(
  longStart >= friday,
  "a multi-day chart starts now or later, not in the past",
);
assert(
  serveDate(longCook, friday) - longStart === (4320 + 240) * 60000,
  "the start sits a whole chart before the meal",
);

const oddSpan = normalizeChart({
  mealAt: "2026-12-10T16:00",
  steps: [{ id: "roast", lane: "Oven", startMinute: 0, durationMinutes: 241 }],
});
assert(
  suggestedStart(oddSpan, new Date(2026, 11, 5, 9, 0)).getMinutes() === 55,
  "a start lands on a round 5 minutes (11:55, not 11:59)",
);
assert(
  formatDuration(195) === "3 hr 15 min",
  "durations read in hours and minutes",
);
assert(
  serverCode.includes('app.post("/api/plan/build"'),
  "a goal can be built into a chart",
);
assert(
  serverCode.includes('app.post("/api/plan/translate"'),
  "a recipe post can be translated into a chart",
);
assert(
  serverCode.includes('app.post("/api/plan/menu"') &&
    !serverCode.includes('app.post("/api/plan/shift"') &&
    guide.includes("ChompPlan.replanLate("),
  "a menu plans in one call, and a late cook re-plans on the phone",
);
assert(
  guide.includes("ChompSolve.replan(") &&
    guide.includes("session.held = { ...session.held") &&
    guide.includes('status === "late" && !isHeld(step, minute)') &&
    html.indexOf('src="plan.js"') < html.indexOf('src="solve.js"') &&
    html.indexOf('src="solve.js"') < html.indexOf('src="guide.js"') &&
    serverCode.includes('"/solve.js": "solve.js"'),
  "cook mode re-plans with the solver, loaded after plan.js and cached for offline",
);
assert(
  serverCode.includes("solveChart(addPrepTime(raw), kitchen)") &&
    serverCode.includes('process.env.PLANNER === "legacy"'),
  "drafts are timed by the solver unless PLANNER=legacy",
);
assert(
  serverCode.includes("${REPAIR_HOW}") &&
    serverCode.includes("Add or split steps where a dish needs more of them") &&
    serverCode.includes("don't move steps to fix timing"),
  "with the solver, a repair fixes the steps and leaves the times to code",
);
assert(
  !html.includes('id="mealDayInput"') &&
    !html.includes('id="haveInput"') &&
    !html.includes('type="datetime-local"') &&
    /Start with one you already cook/.test(html) &&
    !html.includes("I read links"),
  "chomptron asks for the details in one box instead of a form",
);
assert(html.includes('id="prepPanel"'), "the plan has a before-the-day list");
assert(html.includes('id="dietBanner"'), "the plan shows allergies and diets");
assert(
  serverCode.includes("An allergy is strict"),
  "the planner prompt handles allergies",
);
assert(html.includes('id="timeChart"'), "the page has a time chart");
assert(html.includes('id="liveSteps"'), "the cook screen lists what needs you");
assert(
  !html.includes('name="startMode"') &&
    !html.includes('data-kind="link"') &&
    html.includes('placeholder="Paste a recipe, or a link to one"'),
  "one box takes a link, a pasted recipe or a description, with no buttons to pick which",
);
assert(
  guide.includes("function looksLikeRecipe") &&
    serverCode.includes("Read the details from the person's own words"),
  "a pasted recipe is detected, and the planner reads details from free text",
);
assert(
  !html.includes("Guide me through it"),
  "the duplicate guide mode is gone",
);
assert(
  serverCode.includes("Kosher changes the food and the tools") &&
    serverCode.includes("name the dish for what it is now"),
  "the planner can make a kosher version: no meat with dairy, separate tools, honest title",
);
assert(
  html.includes('id="tweaksInput"') &&
    guide.includes("payload.tweaks = tweaks") &&
    serverCode.includes("Tweaks the person wants on this plan"),
  "an optional tweaks line (kosher, extra spicy, no mushrooms) rides along with any input",
);
assert(
  serverCode.includes("Tweaks win over the recipe") &&
    serverCode.includes('never "X or Y"') &&
    serverCode.includes(
      "except where the person's tweaks or own words change them",
    ),
  "a swap or 'spicy' changes the steps and timing, not just the ingredient list",
);
assert(
  normalizeChart({
    steps: [{ name: "Rub", adds: ["2 tsp paprika", "", "1 tsp oregano"] }],
  }).steps[0].adds.join("|") === "2 tsp paprika|1 tsp oregano" &&
    serverCode.includes("adds lists what goes in at that step") &&
    !serverCode.includes("Amounts are what a store sells") &&
    guide.includes("function addsList"),
  "each step carries what goes in and how much, in cooking amounts, shown on the cook card",
);
{
  // The start screen: everyday meals, one holiday at most and only in its season, and /plans.
  const seasonal = (name) =>
    new RegExp(
      `data-season="[0-9-]+"\\s+hidden\\s+onclick="openExample\\('${name}'\\)"`,
    ).test(html);
  const sandbox = {};
  vm.runInNewContext(
    guide.slice(
      guide.indexOf("function inSeason"),
      guide.indexOf("// The start screen shows"),
    ) + "this.inSeason = inSeason;",
    sandbox,
  );
  const on = (season, month, day) =>
    sandbox.inSeason(season, new Date(2026, month - 1, day));
  assert(
    seasonal("christmas-dinner") &&
      seasonal("new-years-eve") &&
      !html.includes("openExample('christmas-ham')") &&
      !html.includes("openExample('christmas-morning')") &&
      html.includes('href="/plans">All plans</a>') &&
      on("1201-1225", 12, 20) &&
      !on("1201-1225", 12, 26) &&
      !on("1201-1225", 3, 1) &&
      on("1226-0101", 12, 31) &&
      on("1226-0101", 1, 1) &&
      !on("1226-0101", 1, 2) &&
      guide.includes("showSeasonal();"),
    "the start screen shows one holiday meal at most, in its season, and links all plans",
  );
}
const EXAMPLE_NAMES = [
  "roast-chicken",
  "christmas-dinner",
  "enchiladas",
  "spaghetti-and-meatballs",
  "pancake-breakfast",
  "christmas-ham",
  "christmas-morning",
  "new-years-eve",
];
for (const name of EXAMPLE_NAMES) {
  const example = JSON.parse(
    fs.readFileSync(`./examples/${name}.json`, "utf8"),
  );
  // Each example's own gear: the enchiladas' rice is in the Instant Pot.
  const gear = [
    ...new Set(["oven", "stovetop", ...example.steps.map((s) => s.uses)]),
  ].filter((id) => !["burner", "hands", "none"].includes(id));
  assert(
    checkSchedule(example, { items: gear, burners: 4 }).length === 0 &&
      new RegExp(`"?${name}"?:\\s*"Example: `).test(guide) &&
      require("./plan-pages").sitemapXml().includes(`/plans/${name}<`) &&
      normalizeChart(example).steps.every(
        (step) =>
          step.after.length ===
          (example.steps.find((s) => s.id === step.id).after || []).length,
      ) &&
      require("./plan-pages")
        .planPage(name)
        .includes(`href="/?example=${name}"`),
    `the ${name} example passes the schedule checker and opens from its page`,
  );
}
assert(
  serverCode.includes('app.post("/api/event"') &&
    serverCode.includes('req.headers["x-synthetic-run-id"]') &&
    guide.includes('track("cook_started")') &&
    guide.includes('track("cook_finished")'),
  "plans, cooks started and cooks finished are counted, without synthetic probes",
);
{
  const Book = require("./book.js");
  const lines = Book.parseBook(
    "Bread\n2 cups flour\nMix for 30 seconds.\nKnead 10 minutes.\nBake 55 to 60 minutes, then rest 15 minutes.",
  );
  const asks = Book.timesToAsk(lines, []);
  const [knead, bake, rest] = asks;
  const marks = Book.normalizeMarks(
    Book.tookMarks(
      lines,
      [],
      { [knead.id]: "10", [bake.id]: "70", [rest.id]: "" },
      "2026-12-27",
      "Dec 27",
    ),
    lines,
  );
  assert(
    asks.length === 3 &&
      asks.map((ask) => ask.before).join("|") ===
        "Knead |Bake |Bake 55 to 60 minutes, then rest " &&
      Book.timesToAsk(
        Book.parseBook("Pie\n1 cup flour\n2. Bake 40 min. Rest it 15 min."),
        [],
      )[1].before === "Rest it " &&
      marks.length === 1 &&
      marks[0].value === "70 minutes" &&
      marks[0].ink === "pencil" &&
      marks[0].note === "Took 70 minutes on Dec 27." &&
      Book.markedText(lines, marks).includes("Bake 70 minutes, then rest") &&
      Book.timesToAsk(lines, marks)
        .map((ask) => ask.says)
        .join() === `${knead.printed},70 minutes,${rest.printed}` &&
      Book.tookMarks(lines, [], { [bake.id]: "57" }).length === 0 &&
      Book.tookMarks(lines, [], { [bake.id]: "-5", [knead.id]: "x" }).length ===
        0,
    "a cook made without the clock can say what ran long, and the next plan reads it",
  );
  const pen = marks.map((mark) => ({ ...mark, ink: "pen" }));
  const again = (from, minutes) =>
    Book.normalizeMarks(
      [
        ...from,
        ...Book.tookMarks(lines, from, { [bake.id]: minutes }, "2026-12-30"),
      ],
      lines,
    );
  const shorter = again(pen, "62");
  const third = again(shorter, "64");
  const cooks = [{ day: "2026-12-30", at: 1, timed: false }];
  const id = third[0].id;
  const back = Book.rateCook(cooks, third, 1, { drop: [id] }).marks;
  const kept = Book.rateCook(cooks, third, 1, { keep: [id] }).marks;
  const reading = marks.map((mark) => ({ ...mark, kind: "reading" }));
  const note = Book.normalizeMarks(
    [{ line: lines.length - 1, start: 0, end: 4, note: "Use the steel" }],
    lines,
  );
  assert(
    again(pen, "70")[0].ink === "pen" &&
      shorter.length === 1 &&
      shorter[0].value === "62 minutes" &&
      shorter[0].ink === "pencil" &&
      shorter[0].prev.value === "70 minutes" &&
      third[0].value === "64 minutes" &&
      third[0].prev.value === "70 minutes" &&
      back[0].value === "70 minutes" &&
      back[0].ink === "pen" &&
      !back[0].prev &&
      kept[0].value === "64 minutes" &&
      kept[0].ink === "pen" &&
      !kept[0].prev &&
      Book.timesToAsk(lines, reading).length === 2 &&
      Book.timesToAsk(lines, note).length === 3,
    "a marked time is asked about again, and turning the new one down brings the pen mark back",
  );
}
{
  const roast = JSON.parse(
    fs.readFileSync("./examples/roast-chicken.json", "utf8"),
  ).steps.find((step) => step.name === "Roast the chicken");
  assert(
    roast.startMinute === 15 &&
      roast.durationMinutes === 75 &&
      html.includes("chicken in at 4:25, out at 5:40") &&
      guide.includes('openRecipeExample("plan")'),
    "the home page's next-plan line is the example's own plan, and its page opens that plan",
  );
}
assert(
  serverCode.includes("if (!hasFood(drafted)) throw notFoodError(") &&
    serverCode.includes('"notFood": false,') &&
    !/turkey|chicken|<[a-z]/i.test(
      serverCode.slice(
        serverCode.indexOf("const CHART_SHAPE"),
        serverCode.indexOf("The strings above describe"),
      ),
    ) &&
    serverCode.includes("parseModelJson(answer).food !== false") &&
    serverCode.includes("if (!food) throw notFoodError(") &&
    serverCode.includes('error.reason = "not_food";') &&
    serverCode.includes("app.use((error, req, res, next) => {") &&
    serverCode.includes("!/GoogleGenerativeAI/i.test(error.message)"),
  "words with nothing to cook in them are turned away, and no error page shows the stack",
);
assert(
  serverCode.includes(": MAIN_TIMEOUT_MS * 2,") &&
    serverCode.indexOf("if (onFallback && isQuotaError(error)") > 0 &&
    serverCode.indexOf("if (onFallback && isQuotaError(error)") <
      serverCode.indexOf("if (onFallback && !isBusyError(error)"),
  "every model call has a time limit, and a rate-limited fallback isn't turned off for good",
);
assert(
  serverCode.includes('"recipe_cooked"') &&
    serverCode.includes("chomptron_own=1") &&
    fs
      .readFileSync("./scripts/usage.sh", "utf8")
      .includes("NOT jsonPayload.own=true") &&
    guide.includes('track("recipe_cooked"'),
  "repeat cooks are counted, and the owner's own browsers are left out",
);
assert(
  guide.includes('window.addEventListener("pagehide", trackLeft)') &&
    guide.includes('track("cook_left", { progress })') &&
    /function serveNow\(\)[\s\S]*?session\.marks\[step\.id\] = "done"/.test(
      guide,
    ) &&
    !/function serveNow\(\)[\s\S]*?session\.log\[/.test(
      guide.slice(
        guide.indexOf("function serveNow()"),
        guide.indexOf("function markDone("),
      ),
    ) &&
    html.includes('onclick="serveNow()"'),
  "a cook can call it done once the last step starts, and untimed steps stay out of the review",
);
assert(
  serverCode.includes("reason: failureReason(error)") &&
    serverCode.split("reason: failureReason(error)").length === 8 &&
    serverCode.includes("text: assistantError(error)") &&
    serverCode.includes("call plan_cook again with recipe set to") &&
    fs.readFileSync("./recipe-page.js", "utf8").includes('"site_blocked"') &&
    fs.readFileSync("./recipe-page.js", "utf8").includes('"no_recipe"'),
  "every failed plan logs why, and an assistant is told the call that will work",
);
assert(
  /async function planFromGoal[\s\S]*?it is a menu: \$\{MENU_BODY\}/.test(
    serverCode,
  ) &&
    serverCode.includes(
      "const MENU_RULES = `This is a menu of several dishes for one meal. ${MENU_BODY}`",
    ),
  "a named meal of several dishes is planned as a menu, so a thin plan is caught",
);
assert(
  guide.includes("has passed. I penciled in tomorrow"),
  "a meal time that already passed is called out instead of offered as today",
);
{
  const { planText, shareLink } = require("./plan-text");
  const roast = normalizeChart({
    ...JSON.parse(fs.readFileSync("./examples/roast-chicken.json", "utf8")),
    mealAt: "2026-12-07T18:00",
  });
  const link = shareLink(roast);
  const decoded = JSON.parse(
    Buffer.from(decodeURIComponent(link.split("#plan=")[1]), "base64").toString(
      "utf8",
    ),
  );
  assert(
    link.startsWith("https://chomptron.com/#plan=") &&
      decoded.title === roast.title,
    "the MCP link opens the same plan on chomptron.com",
  );
  const text = planText(roast, link);
  assert(
    text.includes("Eat Mon 6:00 PM. Start cooking Mon 4:10 PM.") &&
      text.includes("- 4:10 PM, Oven: Preheat the oven to 425 F") &&
      text.includes("Add: one 4 lb chicken, 2 tbsp olive oil") &&
      text.includes("- Sun 7:00 PM: Dry-brine the chicken.") &&
      !text.includes("Still needed"),
    "a dated plan reads with clock times, what goes in, and the night-before work",
  );
  const open = planText(
    normalizeChart({
      ...roast,
      mealAt: null,
      ask: { when: true, people: true },
    }),
    link,
  );
  assert(
    open.includes("Still needed: when they eat") &&
      open.includes("how many people (pass people)") &&
      open.includes("- Start, Oven: Preheat") &&
      open.includes("(assumed)"),
    "an undated plan tells the assistant what to ask, and times steps from the start",
  );
}
// Menus: several dishes in one kitchen.
{
  const xmas = normalizeChart(
    JSON.parse(fs.readFileSync("./examples/christmas-dinner.json", "utf8")),
  );
  assert(
    xmas.dishes.length === 5 &&
      xmas.steps.find((s) => s.id === "roast-rib").dish === "prime-rib" &&
      xmas.steps.find((s) => s.id === "carve").dish === "" &&
      xmas.dishes.find((d) => d.id === "cheese-board").before === 60,
    "a menu keeps its dishes, each step's dish, and a course served early",
  );
  const single = normalizeChart({
    dishes: [{ id: "only", name: "Only" }],
    steps: [{ name: "A", dish: "only" }],
  });
  assert(
    single.dishes.length === 0 && single.steps[0].dish === "",
    "one dish is not a menu",
  );
  const slack = slackOf(xmas);
  assert(
    ["heat-oven-250", "roast-rib", "rest-rib", "sear-rib", "carve"].every(
      (id) => slack[id] === 0,
    ) &&
      slack.horseradish > 0 &&
      slack["trim-sprouts"] === 15,
    "the chain that sets dinner time has no slack; the rest can slip",
  );
  assert(
    kitchenRows(xmas)
      .map((row) => row.label)
      .join() === "Oven,Burner,You",
    "the kitchen strip has a row for the oven, the stove and the cook",
  );
  const early = JSON.parse(
    fs.readFileSync("./examples/christmas-dinner.json", "utf8"),
  );
  early.steps.find((s) => s.id === "cheese-board").startMinute = 240;
  assert(
    checkSchedule(early, { items: ["oven", "stovetop"], burners: 4 }).some(
      (p) => p.includes("after its course is served"),
    ),
    "a dish served early has to be ready by its own course time",
  );
  const many = normalizeChart({
    steps: Array.from({ length: 40 }, (_, i) => ({ name: `Step ${i}` })),
  });
  assert(many.steps.length === 28, "a menu has room for 28 steps");
}

// One cook: one pair of hands, even when a plan or a kitchen still says two.
{
  const twoHands = {
    cooks: 2,
    steps: [
      {
        id: "a",
        name: "Chop",
        startMinute: 0,
        durationMinutes: 20,
        uses: "hands",
        cook: 1,
      },
      {
        id: "b",
        name: "Peel",
        startMinute: 0,
        durationMinutes: 20,
        uses: "hands",
        cook: 2,
      },
    ],
  };
  assert(
    checkSchedule(twoHands, {
      items: ["oven", "stovetop"],
      burners: 4,
      cooks: 2,
    }).some((p) => p.includes("one cook")),
    "a kitchen saved with two cooks still plans for one pair of hands",
  );
  const old = normalizeChart(twoHands);
  assert(
    !("cooks" in old) &&
      old.steps.every((step) => !("cook" in step)) &&
      !("cooks" in normalizeKitchen({ items: [], cooks: 2 })) &&
      kitchenRows(old)
        .map((row) => row.label)
        .join() === "You",
    "an older two-cook plan opens as one cook's plan",
  );
  assert(
    !html.includes("cooksInput") &&
      !html.includes("cookViewRow") &&
      !guide.includes("cookView") &&
      !/cooks === 2|two cooks/i.test(serverCode),
    "there's no two-cook setting, cook switch or two-cook prompt",
  );
}

// The calendar file: the days before, the start, the meal, at local times.
{
  const roast = normalizeChart({
    ...JSON.parse(fs.readFileSync("./examples/roast-chicken.json", "utf8")),
    mealAt: "2026-12-07T18:00",
  });
  const ics = calendarFile(roast, "20261205T120000Z");
  assert(
    ics.startsWith("BEGIN:VCALENDAR") &&
      ics.includes(
        "DTSTART:20261206T190000\r\nDTEND:20261206T191500\r\nSUMMARY:Dry-brine the chicken",
      ) &&
      ics.includes("DTSTART:20261207T161000") &&
      ics.includes("SUMMARY:Roast Chicken Dinner") &&
      ics.includes("Pat it dry\\, rub") &&
      ics.split("\r\n").every((line) => line.length <= 75),
    "the calendar file dates the brine, the start and the meal, escaped and folded",
  );
  assert(
    calendarFile({ ...roast, mealAt: null }, "x") === null,
    "no meal time, no calendar file",
  );
}

// The review: planned against what happened, and what the kitchen taught.
{
  const roast = normalizeChart(
    JSON.parse(fs.readFileSync("./examples/roast-chicken.json", "utf8")),
  );
  const review = reviewOf(roast, {
    preheat: { start: 0, done: 15 },
    "roast-chicken": { start: 15, done: 110 },
    "roast-potatoes": { start: 50, done: 100 },
    carve: { start: 125, done: 130 },
  });
  assert(
    review.late === 20 &&
      review.notable[0].step.id === "roast-chicken" &&
      review.notable[0].off === 20 &&
      review.lessons.length === 1 &&
      review.lessons[0].uses === "oven" &&
      review.lessons[0].percent === 19,
    "the review finds the long roast and notes the oven runs slow",
  );
  assert(
    serverCode.includes("In this kitchen's last cook") &&
      guide.includes("history: readLessons()"),
    "the next plan hears what the last cook taught",
  );
}

// MCP menus and the browser wiring.
{
  const { planText, shareLink } = require("./plan-text");
  const xmas = normalizeChart({
    ...JSON.parse(fs.readFileSync("./examples/christmas-dinner.json", "utf8")),
    mealAt: "2026-12-25T18:00",
  });
  const text = planText(xmas, shareLink(xmas));
  assert(
    text.includes("Menu:") &&
      text.includes(
        "- Cheese board (out 1 hr before the meal). Out with drinks",
      ) &&
      text.includes(
        "Oven: Prime rib with horseradish cream: Slow-roast the prime rib",
      ) &&
      text.includes("Start cooking Fri 1:00 PM"),
    "a menu reads as a menu, with each step's dish",
  );
  assert(
    serverCode.includes(
      "planFromMenu({ ...body, dishes: args.dishes }, options)",
    ) && serverCode.includes(".min(2)"),
    "the MCP tool plans menus too",
  );
  const tools = fs.readFileSync("./tools.js", "utf8");
  assert(
    [
      "function addToCalendar",
      "function toggleBigScreen",
      "function toggleVoice",
      "function renderReview",
      "function cookAgain",
    ].every((name) => tools.includes(name)) &&
      html.includes('<script src="tools.js" defer></script>') &&
      serverCode.includes('"/tools.js": "tools.js"'),
    "the calendar, big screen, voice and review ship with the app",
  );
  assert(
    guide.includes("function addDish") &&
      guide.includes('"/api/plan/menu"') &&
      html.includes('id="dishList"') &&
      guide.includes("a.startMinute - b.startMinute") &&
      !html.includes('id="kitchenStrip"'),
    "the start screen builds a menu and the plan reads in time order",
  );
}

{
  const { planPage, plansIndex } = require("./plan-pages");
  const page = planPage("christmas-dinner");
  assert(
    page.includes(
      "<title>Christmas prime rib dinner: a timeline for one oven",
    ) &&
      page.includes(
        '<link rel="canonical" href="https://chomptron.com/plans/christmas-dinner">',
      ) &&
      page.includes("<time>1:00 PM</time>") &&
      page.includes("<time>5:50 PM</time>") &&
      page.includes('href="/?example=christmas-dinner"') &&
      page.includes("The day before, 7:00 PM") &&
      planPage("../server") === null &&
      plansIndex().includes('href="/plans/roast-chicken"') &&
      require("./plan-pages")
        .sitemapXml()
        .includes("/plans/christmas-dinner") &&
      serverCode.includes('app.get("/plans/:slug"'),
    "the example plans have public pages with the timeline in the HTML",
  );
}
{
  const cooling = {
    steps: [
      {
        id: "boil",
        name: "Boil potatoes",
        uses: "burner",
        startMinute: 150,
        durationMinutes: 30,
        dish: "m",
      },
      {
        id: "mash",
        name: "Mash potatoes",
        uses: "burner",
        startMinute: 225,
        durationMinutes: 15,
        after: ["boil"],
        dish: "m",
      },
    ],
  };
  const kitchen = { items: ["oven", "stovetop"], burners: 4 };
  assert(
    checkSchedule(cooling, kitchen).some((p) => p.includes("going cold")),
    "boiled potatoes can't sit 45 minutes before they're mashed",
  );
  cooling.steps[1].startMinute = 185;
  assert(
    !checkSchedule(cooling, kitchen).some((p) => p.includes("going cold")),
    "back to back is fine",
  );
  const rested = normalizeChart({
    steps: [
      {
        name: "Rest roast",
        lane: "Hands",
        uses: "hands",
        startMinute: 0,
        durationMinutes: 45,
      },
      {
        name: "Chop onions",
        lane: "Prep",
        uses: "none",
        startMinute: 0,
        durationMinutes: 10,
      },
    ],
  });
  assert(
    rested.steps[0].uses === "none" && rested.steps[1].uses === "hands",
    "a rest only waits; chopping is still the cook's hands",
  );
  assert(
    serverCode.includes("Expect 3 to 6 steps per dish"),
    "a menu breaks every dish into the steps a cook actually does",
  );
}
{
  const filled = normalizeChart({
    products: [
      { name: "basmati rice", amount: "1.5 cups" },
      { name: "whole chicken", amount: "one 4 lb chicken" },
      { name: "olive oil", amount: "4 tbsp" },
    ],
    steps: [
      {
        id: "a",
        name: "Rice",
        startMinute: 0,
        adds: ["basmati rice", "olive oil"],
      },
      {
        id: "b",
        name: "Chicken",
        startMinute: 5,
        adds: ["whole chicken", "olive oil", "salt to taste"],
      },
    ],
  });
  assert(
    filled.steps[0].adds.join("|") === "1.5 cups basmati rice|olive oil" &&
      filled.steps[1].adds.join("|") ===
        "one 4 lb chicken|olive oil|salt to taste",
    "a bare ingredient gets its amount; one split across steps stays as written",
  );
  const lumpy = {
    serveAt: "18:00",
    dishes: [
      { id: "a", name: "Prime rib" },
      { id: "b", name: "Potatoes" },
    ],
    prep: [
      { name: "Prepare shrimp", daysBefore: 0, time: "16:00", kind: "ahead" },
    ],
    steps: [
      {
        id: "r",
        name: "Roast",
        dish: "a",
        uses: "oven",
        ovenF: 325,
        startMinute: 0,
        durationMinutes: 200,
      },
      {
        id: "p",
        name: "Potatoes",
        dish: "b",
        uses: "burner",
        startMinute: 180,
        durationMinutes: 30,
      },
    ],
  };
  const found = checkSchedule(lumpy, {
    items: ["oven", "stovetop"],
    burners: 4,
  });
  assert(
    found.some((p) => p.includes("too few for 2 dishes")) &&
      found.some((p) => p.includes('"Prepare shrimp" is set for 16:00')),
    "a menu in big lumps, or day-of prep during the cook, goes back to be fixed",
  );
  assert(
    /function looksLikeRecipe[\s\S]*steps\|method\|directions\|instructions/.test(
      guide,
    ) &&
      guide.includes('getData("text/plain")') &&
      guide.includes("data.cutOff") &&
      serverCode.includes("CUT_OFF"),
    "a short photo card still reads as a recipe, pasted text stays text, and a cut-off photo says so",
  );
  assert(
    serverCode.includes("GEMINI_FALLBACK_MODEL") &&
      /const isBusyError[\s\S]*503[\s\S]*high demand/.test(serverCode) &&
      /isQuotaError\(error\) \|\| isBusyError\(error\)\) throw error/.test(
        serverCode,
      ) &&
      serverCode.includes("turning the fallback off"),
    "a busy model falls back to another, a broken fallback is dropped, and the JSON retry skips busy errors",
  );
  assert(
    serverCode.includes("MODEL_BUSY_MESSAGE") &&
      !/error: error\.message \|\| "The plan could not be built\."/.test(
        serverCode,
      ),
    "the cook sees chomptron's words for a model failure, never the SDK's error text",
  );
  assert(
    /\? MAIN_TIMEOUT_MS\s*: MAIN_TIMEOUT_MS \* 2/.test(serverCode) &&
      /current === model && fallbackModel/.test(serverCode),
    "a slow main model hands the call to the fallback; without one it gets twice as long",
  );
  {
    // The chart's clock: marks on round times, short labels, one row per step with its time.
    const pick = (name) => {
      const at = guide.indexOf(`function ${name}(`);
      return guide.slice(at, guide.indexOf("\n}\n", at) + 2);
    };
    const clockLabel = (date) => date.toISOString();
    const clock = new Function(
      "clockLabel",
      `${pick("clockMarks")}\n${pick("axisTime")}\nreturn { clockMarks, axisTime };`,
    )(clockLabel);
    const start = new Date(2026, 11, 7, 16, 10);
    const marks = clock.clockMarks(start, 110);
    const at = (mark) =>
      clock.axisTime(new Date(start.getTime() + mark * 60000), 110);
    assert(
      marks.join() === "20,50,80,110" &&
        marks.map(at).join() === "4:30,5 PM,5:30,6 PM",
      "the chart's lines and labels sit on round clock times, short enough for a phone",
    );
    assert(
      guide.includes('time.className = "step-at"') &&
        guide.includes("function stepState") &&
        guide.includes('style.setProperty("--progress"') &&
        guide.includes("step-cues") &&
        guide.includes("function stationLabel") &&
        !html.includes('id="stepList"') &&
        !html.includes('id="kitchenStrip"') &&
        !guide.includes("renderStepList") &&
        !guide.includes("Kitchen at a glance"),
      "each row shows its time, station and bar, in time order, and a tap shows the checks",
    );
    assert(
      !guide.includes("Plan queued") &&
        guide.includes("Here's the plan") &&
        guide.includes('if (!minute) return "Start"') &&
        guide.includes("function axisMarks") &&
        html.indexOf('id="whenPanel"') < html.indexOf('id="needPanel"') &&
        html.indexOf('id="whenPanel"') < html.indexOf('id="timeChart"'),
      "an undated plan counts minutes from the start, and the questions sit above the list and chart",
    );
  }
  {
    // Prep and water are on the clock (the ramen plan from foxandbriar.com, as the model wrote it).
    const ramen = {
      steps: [
        {
          id: "boil-noodles",
          lane: "Stovetop",
          name: "Boil fresh yakisoba noodles",
          startMinute: 0,
          durationMinutes: 3,
          uses: "burner",
          nudge: "Bring a pot of water to a boil for the noodles.",
          adds: ["1-2 packages fresh yakisoba noodles"],
        },
        {
          id: "soup",
          lane: "Pressure Cooker",
          name: "Prepare soup in Instant Pot",
          startMinute: 0,
          durationMinutes: 18,
          uses: "pressure-cooker",
          adds: [
            "onion",
            "1 tablespoon fresh grated ginger root",
            "4 garlic cloves",
            "1 tablespoon chili garlic sauce",
            "4 ounces shiitake mushrooms",
            "1 pound boneless, skinless chicken thighs",
          ],
        },
        {
          id: "shred",
          lane: "Hands",
          name: "Shred chicken",
          startMinute: 18,
          durationMinutes: 2,
          uses: "hands",
          after: ["soup"],
        },
        {
          id: "assemble",
          lane: "Hands",
          name: "Assemble ramen bowls",
          startMinute: 21,
          durationMinutes: 3,
          uses: "hands",
          after: ["boil-noodles", "shred"],
          adds: [
            "sliced green onion",
            "to taste cilantro",
            "to taste lime wedges",
          ],
        },
      ],
    };
    const fixed = normalizeChart(
      addPrepTime(JSON.parse(JSON.stringify(ramen))),
    );
    const at = (id) => fixed.steps.find((step) => step.id === id);
    const prep = at("prep");
    const water = fixed.steps.find((step) => /water to a boil/.test(step.name));
    const noodles = at("boil-noodles");
    const soup = at("soup");
    assert(
      prep &&
        prep.startMinute === 0 &&
        prep.uses === "hands" &&
        /onion/.test(prep.name) &&
        /garlic/.test(prep.name) &&
        !/lime/.test(prep.name) &&
        /green onion/.test(at("prep-later").name) &&
        /lime/.test(at("prep-later").name) &&
        at("prep-later").startMinute === soup.startMinute &&
        at("assemble").after.includes("prep-later") &&
        !/chili|chicken/.test(prep.name) &&
        soup.startMinute === prep.durationMinutes &&
        soup.after.includes("prep"),
      "knife work is a step of its own before the onion and garlic go in; garnishes are cut while the soup cooks",
    );
    assert(
      water &&
        water.durationMinutes === 12 &&
        water.handsOn === false &&
        water.startMinute + 12 === noodles.startMinute &&
        noodles.startMinute + noodles.durationMinutes ===
          at("assemble").startMinute &&
        noodles.nudge === "Boil fresh yakisoba noodles." &&
        checkSchedule(fixed, {
          items: ["stovetop", "pressure-cooker"],
          burners: 4,
        }).length === 0,
      "water gets the 12 minutes a pot takes to boil, and the noodles finish as the bowls go together",
    );
    const quick = normalizeChart(
      addPrepTime({
        steps: [
          {
            id: "water",
            name: "Boil water",
            startMinute: 0,
            durationMinutes: 3,
            uses: "burner",
          },
          {
            id: "pasta",
            name: "Cook the spaghetti",
            startMinute: 3,
            durationMinutes: 10,
            uses: "burner",
            after: ["water"],
          },
          {
            id: "toss",
            name: "Toss with sauce",
            startMinute: 13,
            durationMinutes: 3,
            uses: "hands",
          },
        ],
      }),
    );
    const step = (id) => quick.steps.find((s) => s.id === id);
    assert(
      step("water").durationMinutes === 12 &&
        step("water").startMinute === 0 &&
        step("pasta").startMinute === 12 &&
        quick.steps.length === 3,
      "a three-minute pot of water becomes twelve, and everything after it moves back",
    );
    // From a live run (a three-step tomato pasta, its boil marked 10 to 12): the model's water
    // step and its pasta step ran in the same 12 minutes, the pasta step still said to bring
    // the water to a boil, and the knife work said to slice the can of tomatoes.
    const weeknight = require("./solve.js").solveChart(
      addPrepTime({
        steps: [
          {
            id: "water",
            name: "Bring a pot of water to a boil",
            startMinute: 0,
            durationMinutes: 12,
            uses: "burner",
          },
          {
            id: "pasta",
            name: "Cook spaghetti",
            startMinute: 0,
            durationMinutes: 12,
            uses: "burner",
            nudge:
              "Bring a pot of salted water to a boil and add the spaghetti.",
            adds: ["8 oz spaghetti"],
          },
          {
            id: "sauce",
            name: "Simmer the sauce",
            startMinute: 0,
            durationMinutes: 10,
            uses: "burner",
            adds: [
              "1 can (14 oz) crushed tomatoes",
              "2 cloves garlic, sliced",
              "1 jar roasted red peppers",
            ],
          },
          {
            id: "toss",
            name: "Toss the pasta with the sauce",
            startMinute: 12,
            durationMinutes: 2,
            uses: "hands",
            after: ["pasta", "sauce"],
          },
        ],
      }),
      require("./plan").DEFAULT_KITCHEN,
    ).chart;
    const wk = (id) => weeknight.steps.find((s) => s.id === id);
    const knife = weeknight.steps.filter(
      (s) => s.uses === "hands" && s.id !== "toss",
    );
    assert(
      wk("pasta").startMinute >= wk("water").startMinute + 12 &&
        wk("pasta").after.includes("water") &&
        wk("pasta").nudge === "Add the spaghetti." &&
        weeknight.steps.filter((s) => /water to a boil/.test(s.name)).length ===
          1 &&
        knife.length === 1 &&
        /garlic/.test(`${knife[0].name} ${knife[0].nudge}`) &&
        !/tomato|can\b|pepper/i.test(`${knife[0].name} ${knife[0].nudge}`),
      "pasta waits for its pot of water and stops saying to boil it, and nothing from a can or a jar is sliced",
    );
    // From the next live run: the model called its pot "Heat the water", so code didn't see it
    // and added a second, identical pot, and taking "boiling water" out of "Add the 8 oz
    // spaghetti to the boiling water" left "Add the 8 oz spaghetti to".
    const pipeline = (steps) =>
      require("./solve.js").solveChart(
        addPrepTime({ steps }),
        require("./plan").DEFAULT_KITCHEN,
      ).chart;
    const pastaSauce = () => ({
      id: "sauce",
      name: "Simmer the sauce",
      startMinute: 0,
      durationMinutes: 10,
      uses: "burner",
      adds: ["1 can (14 oz) crushed tomatoes", "1/2 cup reserved pasta water"],
    });
    const pastaToss = () => ({
      id: "toss",
      name: "Combine pasta and sauce",
      startMinute: 12,
      durationMinutes: 2,
      uses: "burner",
      after: ["pasta", "sauce"],
    });
    const named = pipeline([
      {
        id: "heat",
        name: "Heat the water",
        startMinute: 0,
        durationMinutes: 12,
        uses: "burner",
        nudge: "Bring a large pot of salted water to a boil.",
        adds: ["1 tbsp salt"],
      },
      {
        id: "pasta",
        name: "Cook spaghetti",
        startMinute: 0,
        durationMinutes: 12,
        uses: "burner",
        nudge:
          "Add the 8 oz spaghetti to the boiling water and cook 12 minutes.",
        adds: ["8 oz spaghetti"],
      },
      pastaSauce(),
      pastaToss(),
    ]);
    const bare = pipeline([
      {
        id: "pasta",
        name: "Cook spaghetti",
        startMinute: 0,
        durationMinutes: 12,
        uses: "burner",
        nudge: "Bring a pot of salted water to a boil, then add the spaghetti.",
        adds: ["8 oz spaghetti"],
      },
      pastaSauce(),
      pastaToss(),
    ]);
    const potsIn = (chart) =>
      chart.steps.filter(
        (s) => /water/i.test(s.name) && /boil|heat/i.test(s.name),
      );
    const of = (chart, id) => chart.steps.find((s) => s.id === id);
    assert(
      potsIn(named).length === 1 &&
        of(named, "pasta").after.includes("heat") &&
        of(named, "pasta").startMinute >= 12 &&
        of(named, "pasta").nudge ===
          "Add the 8 oz spaghetti to the boiling water and cook 12 minutes." &&
        potsIn(bare).length === 1 &&
        of(bare, "pasta").nudge === "Add the spaghetti." &&
        of(bare, "sauce").startMinute + of(bare, "sauce").durationMinutes ===
          of(bare, "pasta").startMinute + of(bare, "pasta").durationMinutes &&
        checkSchedule(named, require("./plan").DEFAULT_KITCHEN).length === 0 &&
        checkSchedule(bare, require("./plan").DEFAULT_KITCHEN).length === 0,
      "one pot of water whatever the model calls it, the pasta step keeps its own words, reserved pasta water doesn't make a sauce pasta, and the sauce is done with the pasta",
    );
    const twoPots = pipeline([
      {
        id: "w1",
        name: "Boil water for pasta",
        startMinute: 0,
        durationMinutes: 12,
        uses: "burner",
      },
      {
        id: "pasta",
        name: "Cook spaghetti",
        startMinute: 12,
        durationMinutes: 10,
        uses: "burner",
        after: ["w1"],
        adds: ["8 oz spaghetti"],
      },
      {
        id: "w2",
        name: "Boil water for potatoes",
        startMinute: 0,
        durationMinutes: 12,
        uses: "burner",
      },
      {
        id: "potatoes",
        name: "Boil potatoes",
        startMinute: 12,
        durationMinutes: 15,
        uses: "burner",
        after: ["w2"],
        adds: ["1 lb potatoes"],
      },
    ]);
    const extraPot = {
      ...twoPots,
      steps: [
        ...twoPots.steps,
        {
          ...of(twoPots, "w1"),
          id: "w3",
          name: "Bring a pot of water to a boil",
        },
      ],
    };
    assert(
      checkSchedule(twoPots, require("./plan").DEFAULT_KITCHEN).length === 0 &&
        checkSchedule(extraPot, require("./plan").DEFAULT_KITCHEN).some((p) =>
          /no step uses/.test(p),
        ),
      "a pot for the potatoes is fine; a pot nothing uses, next to the pasta's, goes back to the model as a problem",
    );
    // From a live run: the model made the broth wait on the noodles, so the noodles were
    // cooked first and sat for 20 minutes.
    const stuck = normalizeChart(
      addPrepTime({
        steps: [
          {
            id: "noodles",
            name: "Prepare noodles",
            startMinute: 0,
            durationMinutes: 5,
            uses: "burner",
            nudge: "Boil water for noodles.",
            adds: ["1 package yakisoba noodles"],
          },
          {
            id: "broth",
            name: "Cook ramen broth",
            startMinute: 5,
            durationMinutes: 18,
            uses: "pressure-cooker",
            after: ["noodles"],
            adds: ["4 cups chicken broth"],
          },
          {
            id: "serve",
            name: "Serve ramen",
            startMinute: 23,
            durationMinutes: 3,
            uses: "hands",
            after: ["broth", "noodles"],
          },
        ],
      }),
    );
    const stuckAt = (id) => stuck.steps.find((s) => s.id === id);
    assert(
      stuckAt("noodles").startMinute + 5 === stuckAt("serve").startMinute &&
        !stuckAt("broth").after.includes("noodles") &&
        stuckAt("serve").after.includes("noodles") &&
        stuckAt("noodles").nudge === "Prepare noodles." &&
        Math.min(...stuck.steps.map((s) => s.startMinute)) === 0,
      "a broth the model made wait on the noodles doesn't stop the noodles from cooking last",
    );
    // The live foxandbriar plan: knife work was participles on "add everything",
    // garnishes waited until the bowl, and ramen eggs were listed as an ingredient.
    const fox = normalizeChart(
      addPrepTime({
        products: [
          { name: "onion", amount: "1" },
          { name: "ramen egg", amount: "4" },
        ],
        assumptions: [],
        steps: [
          {
            id: "boil",
            name: "Boil water for noodles",
            startMinute: 0,
            durationMinutes: 5,
            uses: "burner",
            nudge: "Start boiling water for the noodles.",
            adds: [],
          },
          {
            id: "noodles",
            name: "Cook noodles",
            startMinute: 5,
            durationMinutes: 3,
            uses: "burner",
            nudge: "Add noodles to boiling water.",
            adds: ["1-2 packages fresh yakisoba noodles"],
          },
          {
            id: "soup",
            name: "Prepare soup base in Instant Pot",
            startMinute: 5,
            durationMinutes: 10,
            uses: "pressure-cooker",
            nudge:
              "Add all ingredients except noodles and bok choy to the Instant Pot.",
            adds: [
              "1 onion, sliced",
              "1 tablespoon fresh grated ginger root",
              "4 garlic cloves, pressed or finely minced",
              "4 ounces shiitake mushrooms, stems removed and sliced",
              "1 pound boneless skinless chicken thighs",
            ],
          },
          {
            id: "pressure",
            name: "Cook soup in Instant Pot",
            startMinute: 15,
            durationMinutes: 8,
            uses: "pressure-cooker",
            nudge: "Set Instant Pot to manual, high pressure for 8 minutes.",
          },
          {
            id: "rinse",
            name: "Prepare noodles",
            startMinute: 8,
            durationMinutes: 1,
            uses: "hands",
            nudge: "Strain and rinse the cooked noodles with cold water.",
          },
          {
            id: "shred",
            name: "Shred chicken and add bok choy",
            startMinute: 23,
            durationMinutes: 5,
            uses: "hands",
            adds: [
              "½ - ¾ pounds baby bok choy, both white and green parts diced",
            ],
          },
          {
            id: "serve",
            name: "Serve ramen",
            startMinute: 28,
            durationMinutes: 5,
            uses: "hands",
            nudge: "Assemble the ramen bowls.",
            adds: [
              "4 ramen egg",
              "to taste sliced green onion",
              "to taste cilantro",
              "to taste lime wedges",
            ],
          },
        ],
      }),
    );
    const foxAt = (id) => fox.steps.find((step) => step.id === id);
    const foxPrep = foxAt("prep");
    const foxLater = foxAt("prep-later");
    assert(
      foxPrep &&
        /Slice 1 onion/.test(foxPrep.nudge) &&
        /Grate 1 tablespoon ginger/.test(foxPrep.nudge) &&
        /Mince 4 garlic cloves/.test(foxPrep.nudge) &&
        /shiitake mushrooms/.test(foxPrep.nudge) &&
        !/bok choy|lime|green onion/.test(foxPrep.name) &&
        foxLater &&
        /bok choy/.test(foxLater.name) &&
        /green onion/.test(foxLater.name) &&
        /lime/.test(foxLater.name) &&
        /While that cooks/.test(foxLater.nudge) &&
        /Dice/.test(foxLater.nudge) &&
        foxLater.startMinute >= foxAt("soup").startMinute &&
        foxLater.startMinute + foxLater.durationMinutes <=
          foxAt("shred").startMinute &&
        foxAt("boil").startMinute + foxAt("boil").durationMinutes ===
          foxAt("noodles").startMinute &&
        foxAt("noodles").startMinute + foxAt("noodles").durationMinutes ===
          foxAt("rinse").startMinute &&
        foxAt("rinse").startMinute + foxAt("rinse").durationMinutes ===
          foxAt("serve").startMinute &&
        !fox.products.some((item) => /ramen egg/i.test(item.name)) &&
        fox.steps.every(
          (step) => !step.adds.some((add) => /ramen egg/i.test(add)),
        ) &&
        fox.assumptions.some((line) =>
          /optional and not in this plan/i.test(line),
        ),
      "the ramen plan cuts the soup vegetables first, the garnishes while it cooks, and leaves the ramen eggs out",
    );
    const same = (name) => {
      const raw = JSON.parse(
        fs.readFileSync(`./examples/${name}.json`, "utf8"),
      );
      const shape = (chart) =>
        JSON.stringify(
          chart.steps.map((s) => [s.id, s.startMinute, s.durationMinutes]),
        );
      return (
        shape(normalizeChart(raw)) === shape(normalizeChart(addPrepTime(raw)))
      );
    };
    assert(
      [
        "christmas-dinner",
        "roast-chicken",
        "enchiladas",
        "spaghetti-and-meatballs",
        "pancake-breakfast",
      ].every(same) &&
        serverCode.includes("Prep is on the clock") &&
        serverCode.includes("optional and not in this plan") &&
        /addPrepTime\(\s*addPreheats\(/.test(serverCode),
      "a plan that already preps and boils water properly is left alone, and the planner is told prep is on the clock",
    );
  }
  {
    // The flowchart reading of a plan: food goes from step to step, dead ends join the plate,
    // and the last step of a dish is where it leaves (Joe's roast chicken flowchart).
    const chicken = normalizeChart(
      JSON.parse(fs.readFileSync("./examples/roast-chicken.json", "utf8")),
    );
    const flow = flowOf(chicken);
    const has = (from, to, join) =>
      flow.edges.some((e) => e.from === from && e.to === to && e.join === join);
    assert(
      has("preheat", "roast-chicken", false) &&
        has("season-chicken", "roast-chicken", false) &&
        has("roast-chicken", "gravy", false) &&
        has("rest-chicken", "carve", false) &&
        has("gravy", "carve", true) &&
        has("roast-potatoes", "carve", true) &&
        has("beans", "carve", true) &&
        flow.edges.length === 10 &&
        Object.keys(flow.exits).join() === "carve",
      "roast chicken flows like its flowchart: gravy, potatoes and beans join the carved chicken on the plate",
    );
    const xmas = flowOf(
      normalizeChart(
        JSON.parse(fs.readFileSync("./examples/christmas-dinner.json", "utf8")),
      ),
    );
    assert(
      xmas.exits.carve === "Prime rib with horseradish cream" &&
        xmas.exits["cheese-board"] === "Cheese board" &&
        Object.keys(xmas.exits).length === 4 &&
        xmas.dishes.carve === "prime-rib" &&
        !xmas.dishes["heat-oven-475"] &&
        !xmas.edges.some((e) => e.join && e.from === "heat-oven-475"),
      "on a menu each dish leaves from its own last step, and carving the rib belongs to the rib",
    );
    assert(
      shortIngredient("one 4 lb chicken") === "chicken" &&
        shortIngredient("2 tbsp olive oil") === "olive oil" &&
        shortIngredient("1 lemon, halved") === "lemon" &&
        shortIngredient(
          "½ - ¾ pounds baby bok choy ( both white and green parts diced)",
        ) === "baby bok choy" &&
        shortIngredient("to taste sliced green onion") === "green onion" &&
        shortIngredient("salt") === "salt" &&
        shortIngredient("juice of 2 limes") === "lime juice" &&
        shortIngredient("juice of 1 orange") === "orange juice" &&
        shortIngredient("1 pound 93% lean ground turkey") ===
          "93% lean ground turkey",
      "an ingredient line shortens to its name, without the measuring",
    );
    assert(
      shortIngredient("0.5 lb, peeled and deveined shrimp") === "shrimp" &&
        shortIngredient("4 cloves, minced garlic") === "garlic" &&
        shortIngredient("1 tbsp, chopped parsley") === "parsley" &&
        shortIngredient("1 cup jasmine rice, rinsed") === "jasmine rice" &&
        shortIngredient("salt, to taste") === "salt",
      "a measure before the comma comes off, so the chart names the food, not 'lb'",
    );
    assert(
      normalizeChart({
        title: "x",
        steps: [{ id: "a", name: "Roast", durationMinutes: 30 }],
        prep: [
          {
            name: "Brine the chicken",
            daysBefore: 1,
            kind: "ahead",
            done: true,
          },
          { name: "Thaw", daysBefore: 2, kind: "thaw", done: "yes" },
        ],
      })
        .prep.map((item) => item.done)
        .join() === "false,true",
      "a prep item keeps a check-off only when it's really true",
    );
    assert(
      /intoLine\(step, flow\.exits\[step\.id\]\)/.test(guide) &&
        guide.includes('svg.setAttribute("class", "flow-links")') &&
        /new ResizeObserver\(\(\) => drawFlow\(\)\)/.test(guide) &&
        /\.flow-link\.is-join\s*{\s*stroke-dasharray/.test(css),
      "the chart draws the food's path, says what goes in and what leaves, and redraws on reflow",
    );
  }
  {
    // Ingredients by step: an ingredient split across steps shows at each, with its total.
    const pickFn = (name) => {
      const at = guide.indexOf(`function ${name}(`);
      return guide.slice(at, guide.indexOf("\n}\n", at) + 2);
    };
    const view = new Function(
      "ChompPlan",
      `${pickFn("splitAdd")}\n${pickFn("stepIngredientGroups")}\nreturn { stepIngredientGroups, splitAdd };`,
    )(require("./plan"));
    const tacos = normalizeChart(
      JSON.parse(fs.readFileSync("./examples/enchiladas.json", "utf8")),
    );
    const { groups, stepsOf } = view.stepIngredientGroups(tacos);
    const oil = tacos.products.find((p) => p.name === "olive oil");
    const limes = tacos.products.find((p) => p.name === "limes");
    const glaze = view.splitAdd("1 small clove garlic (minced)", {
      name: "garlic",
      amount: "3 cloves",
    });
    assert(
      groups[0].step.id === "dice-onion" &&
        stepsOf
          .get(oil)
          .map((s) => s.id)
          .join() === "filling,dressing" &&
        stepsOf
          .get(limes)
          .map((s) => s.id)
          .join() === "dressing,fluff-rice" &&
        glaze.amount === "1 small clove" &&
        view.splitAdd("1 teaspoon fresh minced ginger", {
          name: "fresh ginger",
        }).amount === "1 teaspoon" &&
        glaze.name === "garlic (minced)" &&
        html.includes('id="stepIngredients"') &&
        html.includes("setNeedView('totals')"),
      "the by-step view finds oil and lime used at two steps at both",
    );
    const recipePage = require("./recipe-page");
    const card = `<script type="application/ld+json">${JSON.stringify({
      "@type": "Recipe",
      name: "Glazed meatballs",
      recipeIngredient: [
        "1 tbsp soy sauce",
        "1 tbsp honey",
        "1 lb ground turkey",
        "2 tbsp soy sauce",
        "scallion greens",
      ],
      recipeInstructions: [
        "Mix the glaze.",
        "Mix and bake the meatballs.",
        "Glaze and garnish.",
      ],
    })}</script><style>.wprm-recipe-ingredients-container{}</style>
    <div class="wprm-recipe-ingredients-container"><h3>Ingredients</h3>
    <div class="wprm-recipe-ingredient-group"><h4 class="wprm-recipe-group-name">For the glaze:</h4><ul><li>a</li><li>b</li></ul></div>
    <div class="wprm-recipe-ingredient-group"><h4 class="wprm-recipe-group-name">For the meatballs:</h4><ul><li>c</li><li>d</li></ul></div>
    <div class="wprm-recipe-ingredient-group"><h4 class="wprm-recipe-group-name">For garnish</h4><ul><li>e</li></ul></div></div>
    <div class="wprm-recipe-instructions-container"><ul><li>x</li></ul></div>`;
    const text = recipePage.recipeFromHtml(card).text;
    const lopsided = recipePage.recipeFromHtml(
      card.replace("<li>e</li>", "<li>e</li><li>f</li>"),
    ).text;
    assert(
      /For the glaze:\n- 1 tbsp soy sauce\n- 1 tbsp honey\nFor the meatballs:\n- 1 lb ground turkey\n- 2 tbsp soy sauce\nFor garnish:\n- scallion greens/.test(
        text,
      ) &&
        !lopsided.includes("For the glaze:") &&
        serverCode.includes(
          "an ingredient in two groups goes in at both steps",
        ) &&
        serverCode.includes("are options, not changes"),
      "a recipe card's ingredient groups reach the planner, and only when they line up with the list",
    );
    // From a live run of the meatball recipe: glaze and meatballs merged into one step, and the
    // egg never added. Both go back to the planner to fix.
    const merged = checkSchedule(
      {
        products: [
          { name: "reduced sodium soy sauce", amount: "3 tbsp" },
          { name: "ground turkey", amount: "1 lb" },
          { name: "large egg", amount: "1" },
          { name: "heavy cream", amount: "1 cup" },
        ],
        prep: [
          {
            name: "Make the custard",
            detail: "Heat the cream.",
            daysBefore: 1,
            time: "18:00",
          },
        ],
        steps: [
          {
            id: "mix",
            name: "Mince and mix",
            startMinute: 0,
            durationMinutes: 10,
            uses: "hands",
            adds: [
              "1 tbsp reduced sodium soy sauce",
              "1 lb ground turkey",
              "2 tbsp reduced sodium soy sauce",
            ],
          },
          {
            id: "bake",
            name: "Bake",
            startMinute: 10,
            durationMinutes: 20,
            uses: "oven",
            ovenF: 400,
            after: ["mix"],
          },
        ],
      },
      { items: ["oven"], burners: 4 },
    );
    assert(
      merged.some((p) =>
        /"Mince and mix" adds reduced sodium soy sauce 2 times/.test(p),
      ) &&
        merged.some(
          (p) =>
            p ===
            "No step adds large egg. Put each in the adds of the step where it goes in.",
        ) &&
        !merged.some((p) => /heavy cream|ground turkey/.test(p)),
      "two parts merged into one step and an ingredient no step adds both go back to the planner",
    );
    // From a live run: the glaze and the meatball mix in one step with the soy sauce added up
    // to one line, so no step listed it twice. The recipe card's own groups catch it.
    const grouped = [
      "Turkey Meatballs",
      "",
      "Ingredients",
      "For the Gochujang Glaze:",
      "- 1 tablespoon reduced sodium soy sauce",
      "- 1 tablespoon gochujang",
      "For the meatballs:",
      "- 1 lb ground turkey",
      "- 2 tbsp reduced sodium soy sauce",
      "",
      "Instructions",
      "1. Mix the glaze.",
    ].join("\n");
    const summed = {
      products: [
        { name: "reduced sodium soy sauce", amount: "3 tbsp" },
        { name: "gochujang", amount: "1 tbsp" },
        { name: "ground turkey", amount: "1 lb" },
      ],
      steps: [
        {
          id: "mix",
          name: "Mix glaze and meatballs",
          startMinute: 0,
          durationMinutes: 10,
          uses: "hands",
          adds: [
            "3 tbsp reduced sodium soy sauce",
            "1 tbsp gochujang",
            "1 lb ground turkey",
          ],
        },
        {
          id: "bake",
          name: "Bake",
          startMinute: 10,
          durationMinutes: 20,
          uses: "oven",
          ovenF: 400,
          after: ["mix"],
        },
      ],
    };
    const split = {
      ...summed,
      steps: [
        {
          id: "glaze",
          name: "Mix the glaze",
          startMinute: 0,
          durationMinutes: 5,
          uses: "hands",
          adds: ["1 tbsp reduced sodium soy sauce", "1 tbsp gochujang"],
        },
        {
          id: "mix",
          name: "Mix the meatballs",
          startMinute: 5,
          durationMinutes: 5,
          uses: "hands",
          adds: ["2 tbsp reduced sodium soy sauce", "1 lb ground turkey"],
        },
        {
          id: "bake",
          name: "Bake",
          startMinute: 10,
          durationMinutes: 20,
          uses: "oven",
          ovenF: 400,
          after: ["mix"],
        },
      ],
    };
    const oven = { items: ["oven"], burners: 4 };
    assert(
      checkSchedule(summed, oven).length === 0 &&
        checkSchedule(summed, oven, grouped).some((p) =>
          p.startsWith("The recipe uses reduced sodium soy sauce in 2 parts"),
        ) &&
        checkSchedule(split, oven, grouped).length === 0 &&
        serverCode.includes("checkSchedule(draft, kitchen, source)"),
      "a recipe card's groups catch two parts merged with their amounts added up",
    );
  }
}
assert(
  html.includes("Start with one you already cook.") &&
    guide.includes('"Start with one you already cook."') &&
    html.includes("<h1>Cook it once. Next time, it knows your kitchen.</h1>") &&
    !/language model|solver/i.test(
      html.slice(
        html.indexOf('class="start-hero"'),
        html.indexOf('class="bot-say"'),
      ),
    ) &&
    html.indexOf('class="start-hero"') < html.indexOf('class="bot-say"') &&
    html.indexOf('data-kind="photo"') < html.indexOf('id="generateBtn"') &&
    !html.includes('data-kind="paste"') &&
    guide.includes(
      '$("addDishBtn").hidden = input.kind === "empty" && !queued',
    ) &&
    !html.includes('data-kind="describe"') &&
    html.includes("No recipe? I'll draft one"),
  "the start page leads with the card, a photo is the one button, and drafting a meal or a second dish is a side door",
);
assert(!/We'll|we'll/.test(html), "the page speaks as chomptron, not 'we'");
assert(
  html.includes('id="kitchenList"'),
  "the start screen asks about the kitchen",
);
assert(
  serverCode.includes("Kitchen:") &&
    serverCode.includes("Dishes finish together") &&
    serverCode.includes('never "a clean side"') &&
    serverCode.includes("never leave a gap".replace("never", "Never")),
  "the planner prompt covers kitchen, timing, cross-contact and named gaps",
);

// A step on a station waits for the step before it on that station.
const curry = normalizeChart({
  title: "Curry",
  steps: [
    {
      id: "rice",
      lane: "Pot",
      name: "Cook rice",
      startMinute: 0,
      durationMinutes: 20,
    },
    {
      id: "brown",
      lane: "Pot",
      name: "Brown chicken",
      startMinute: 0,
      durationMinutes: 10,
    },
    {
      id: "aromatics",
      lane: "Pot",
      name: "Cook aromatics",
      startMinute: 10,
      durationMinutes: 7,
    },
    {
      id: "simmer",
      lane: "Pot",
      name: "Simmer",
      startMinute: 17,
      durationMinutes: 15,
    },
  ],
});
const simmer = curry.steps[3];
assert(
  statusIn(curry, simmer, 25, { rice: "done", brown: "done" }) === "waiting" &&
    blockedBy(curry, simmer, { rice: "done", brown: "done" }).id ===
      "aromatics",
  "the simmer waits while the aromatics aren't done",
);
assert(
  statusIn(curry, simmer, 25, { brown: "done", aromatics: "done" }) === "due",
  "an overlapping step on the same station doesn't block (two pots)",
);
const wedges = normalizeChart({
  steps: [
    {
      id: "cut",
      lane: "Hands",
      name: "Cut",
      startMinute: 0,
      durationMinutes: 15,
    },
    {
      id: "roast",
      lane: "Oven",
      name: "Roast",
      startMinute: 15,
      durationMinutes: 45,
      after: ["cut", "nope", "roast"],
    },
  ],
});
assert(
  wedges.steps[1].after.join() === "cut" &&
    statusIn(wedges, wedges.steps[1], 20, {}) === "waiting" &&
    statusIn(wedges, wedges.steps[1], 20, { cut: "done" }) === "due",
  "a step waits for the steps it names in after, on any station",
);
assert(
  normalizeKitchen({
    items: ["oven", "smoker", "jetpack"],
    burners: 12,
  }).items.join() === "oven,smoker" &&
    normalizeKitchen({ items: [], burners: 12 }).burners === 8,
  "the kitchen keeps known gear and a sane burner count",
);
assert(
  describeKitchen({ items: ["stovetop", "air-fryer"], burners: 2 }) ===
    "stovetop with 2 burners, air fryer",
  "the kitchen reads as a plain list for the planner",
);

// Minimal input: no invented day, time or headcount
console.log("\nMinimal input Tests:");
assert(
  !saysWhen("pulled pork sandwiches with tater tots") &&
    !saysPeople("pulled pork sandwiches with tater tots"),
  "a bare meal names no day, time or headcount",
);
assert(
  [
    "tacos tonight",
    "burgers Sunday at 5:30",
    "dinner at 6",
    "lunch tomorrow",
    "ribs 7pm",
    "Thanksgiving dinner",
    "party on 12/20",
    "brunch Dec 14",
  ].every(saysWhen),
  "days and times are recognized in plain words",
);
assert(
  [
    "burgers for 7",
    "feeds 12",
    "8 people",
    "dinner for two",
    "family of four",
    "6 guests",
  ].every(saysPeople),
  "headcounts are recognized in plain words",
);
assert(
  !saysWhen("sunflower seed bread") &&
    !saysWhen("a wedding cake") &&
    !saysWhen("sun-dried tomato pasta"),
  "words that only contain a day name don't count",
);
assert(
  resolveDay("vegan chili next Saturday", "2026-12-04T22:25") ===
    "2026-12-05" &&
    resolveDay("tacos tonight", "2026-12-04T15:00") === "2026-12-04" &&
    resolveDay("brunch tomorrow", "2026-12-31T09:00") === "2027-01-01" &&
    resolveDay("ribs on friday", "2026-12-04T09:00") === "2026-12-04" &&
    resolveDay("next friday", "2026-12-04T09:00") === "2026-12-11" &&
    resolveDay("sun-dried tomato pasta", "2026-12-04T09:00") === null,
  "days are worked out from the calendar, not by the model",
);
assert(
  saysTime("dinner at 6") && saysTime("ribs 7pm") && !saysTime("next Saturday"),
  "a named day without a clock time is told apart from a time",
);
const late = normalizeChart({
  steps: [
    { id: "chili", lane: "Pot", startMinute: 35, durationMinutes: 145 },
    {
      id: "batter",
      lane: "Hands",
      startMinute: 140,
      durationMinutes: 15,
      after: ["chili"],
    },
  ],
});
assert(
  late.steps[1].after.length === 0,
  "an 'after' the schedule contradicts is dropped instead of stalling the cook",
);
const queued = normalizeChart({
  serveAt: "18:00",
  ask: { when: true, people: true },
  steps: [{ id: "a", startMinute: 0, durationMinutes: 30 }],
});
assert(
  queued.ask.when && queued.ask.people,
  "a plan keeps what chomptron still has to ask",
);
assert(
  !normalizeChart({ mealAt: "2026-12-20T18:00", ask: { when: true } }).ask.when,
  "a picked day answers the when question",
);
assert(
  serverCode.includes("const clock = timeNamed ? parsed.serveAt : null") &&
    serverCode.includes("Never invent a day, a time or a headcount"),
  "the server drops a day or time the person didn't give",
);

// Schedule checker: what code verifies before a plan reaches the cook
console.log("\nSchedule checker Tests:");
const oneOven = { items: ["oven", "stovetop"], burners: 2 };
const step = (id, uses, start, length, extra = {}) => ({
  id,
  name: id,
  lane: uses,
  uses,
  startMinute: start,
  durationMinutes: length,
  ...extra,
});
const clean = checkSchedule(
  {
    steps: [
      step("rub", "hands", 0, 10),
      step("roast", "oven", 10, 120, { ovenF: 300, after: ["rub"] }),
      step("tots", "oven", 100, 30, { ovenF: 300 }),
      step("sauce", "burner", 110, 20),
    ],
  },
  oneOven,
);
assert(clean.length === 0, "a plan that fits the kitchen passes");
const pork = checkSchedule(
  {
    steps: [
      step("roast", "oven", 0, 330, { ovenF: 300, tip: "Keep it covered." }),
      step("tots", "oven", 300, 30, { ovenF: 425 }),
    ],
  },
  oneOven,
);
assert(
  pork.some(
    (p) =>
      /different temperatures/.test(p) && /300 F/.test(p) && /425 F/.test(p),
  ),
  "one oven can't be at 300 F and 425 F at once",
);
assert(
  checkSchedule(
    {
      steps: [
        step("roast", "oven", 0, 60, { ovenF: 300 }),
        step("tots", "oven", 0, 60, { ovenF: 425 }),
      ],
    },
    { items: ["oven", "second-oven"], burners: 4 },
  ).length === 0,
  "two ovens can run two temperatures",
);
assert(
  checkSchedule(
    {
      steps: [
        step("pasta", "burner", 0, 20),
        step("sauce", "burner", 0, 20),
        step("veg", "burner", 5, 10),
      ],
    },
    oneOven,
  ).some((p) => /3 steps need a burner/.test(p)),
  "more pans than burners is caught",
);
assert(
  checkSchedule(
    { steps: [step("chop", "hands", 0, 20), step("season", "hands", 0, 15)] },
    oneOven,
  ).some((p) => /one cook/.test(p)),
  "one cook can't run two hands-on steps at once",
);
assert(
  checkSchedule(
    {
      steps: [
        step("chili", "burner", 35, 145),
        step("batter", "hands", 140, 15, { after: ["chili"] }),
      ],
    },
    oneOven,
  ).some((p) => /waits on "chili"/.test(p)),
  "a step that waits on unfinished work is caught (the chili and cornbread bug)",
);
assert(
  checkSchedule({ steps: [step("brisket", "smoker", 0, 300)] }, oneOven).some(
    (p) => /no smoker/.test(p),
  ),
  "gear the kitchen doesn't have is caught",
);
assert(
  checkSchedule(
    {
      steps: [
        step("fries", "air-fryer", 0, 20),
        step("wings", "air-fryer", 10, 20),
      ],
    },
    { items: ["air-fryer"], burners: 4 },
  ).some((p) => /air fryer is needed for two things/i.test(p)),
  "one air fryer runs one batch at a time",
);
const early = checkSchedule(
  {
    steps: [
      step("rice", "burner", 0, 20),
      step("roast", "oven", 0, 120, { ovenF: 400 }),
    ],
  },
  oneOven,
);
assert(
  early.some((p) => /"rice" is done at minute 20/.test(p)),
  "a dish done long before the meal with nothing keeping it warm is caught",
);
assert(
  checkSchedule(
    {
      steps: [
        step("rice", "burner", 0, 20, { tip: "Keep it covered off the heat." }),
        step("roast", "oven", 0, 120, { ovenF: 400 }),
      ],
    },
    oneOven,
  ).length === 0,
  "an early dish with a way to hold it is fine",
);
assert(
  normalizeChart({
    steps: [
      { lane: "Pan", name: "Sear" },
      { lane: "Oven", name: "Bake at 425 F" },
    ],
  })
    .steps.map((s) => `${s.uses}:${s.ovenF}`)
    .join() === "burner:null,oven:425",
  "older plans get their equipment and oven temperature from the lane and text",
);
assert(
  checkSchedule(
    {
      steps: [
        step("roast", "oven", 15, 240, { ovenF: 300, tip: "Keep it covered." }),
        step("tots", "oven", 255, 20, { ovenF: 425 }),
      ],
    },
    oneOven,
  ).some((p) => /no time to heat up/.test(p)),
  "one oven can't jump from 300 F to 425 F the minute the roast comes out",
);
const livePork = {
  steps: [
    step("rub", "hands", 0, 10),
    step("roast", "oven", 10, 240, { ovenF: 300, tip: "Keep it covered." }),
    step("tots", "oven", 250, 30, { ovenF: 425 }),
    step("shred", "hands", 250, 10, { after: ["roast"] }),
    step("assemble", "hands", 280, 5, { after: ["shred", "tots"] }),
  ],
};
const preheated = addPreheats(livePork, oneOven);
const at = (id) => preheated.steps.find((s) => s.id === id);
assert(
  at("heat-oven-425").startMinute === 250 &&
    at("tots").startMinute === 260 &&
    at("assemble").startMinute === 290 &&
    at("roast").startMinute === 10,
  "code adds the preheat and moves the rest back (the live pulled pork plan)",
);
assert(
  checkSchedule(preheated, oneOven).length === 0,
  "the preheated plan passes the checker without another model call",
);
assert(
  addPreheats(livePork, { items: ["oven", "second-oven"], burners: 4 }) ===
    livePork,
  "two ovens need no preheat step",
);
const broiled = addPreheats(
  {
    steps: [
      step("bake", "oven", 0, 20, { ovenF: 400 }),
      step("broil-meatballs", "oven", 20, 3, { ovenF: 500, after: ["bake"] }),
    ],
  },
  oneOven,
);
assert(
  broiled.steps.length === 2 &&
    broiled.steps.find((s) => s.id === "broil-meatballs").startMinute === 20,
  "the broiler gets no 10-minute oven reheat (the live meatball plan waited for one)",
);
assert(
  saysPeople("vegan chili for a party of 12") && saysPeople("a crowd of 20"),
  "a party or a crowd of N is a headcount",
);
assert(
  normalizeChart({
    steps: [
      { lane: "Hands", uses: "none", name: "Chop" },
      { lane: "Hands", name: "Shred", nudge: "Set the oven to 200F" },
    ],
  })
    .steps.map((s) => `${s.uses}:${s.ovenF}`)
    .join() === "hands:null,hands:null",
  "chopping labelled 'none' is still the cook's hands, and only oven steps carry a temperature",
);
assert(
  serverCode.includes("async function checkedPlan") &&
    serverCode.includes("It breaks these rules:") &&
    serverCode.includes("left.length < problems.length"),
  "a failing plan goes back to the model once, and the fix is kept only if it's better",
);

// Reading a recipe link
console.log("\nRecipe link Tests:");
const {
  recipeFromHtml,
  isPrivateAddress,
  parseLink,
} = require("./recipe-page");
const samplePage = `<html><head>
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[
 {"@type":"WebSite","name":"Site"},
 {"@type":["Recipe"],"name":"Chicken Ramen Bowl &amp; Eggs","recipeYield":["4","4 bowls"],
  "prepTime":"PT20M","cookTime":"PT1H10M",
  "recipeIngredient":["2 eggs","4 cups chicken broth","2 (3 ounce) packages ramen noodles"],
  "recipeInstructions":[{"@type":"HowToSection","name":"Eggs","itemListElement":[{"@type":"HowToStep","text":"Boil the eggs 6 minutes."}]},
   {"@type":"HowToStep","text":"Simmer the broth 10 minutes."},"Add the noodles."]}
]}</script></head><body>Story</body></html>`;
const sample = recipeFromHtml(samplePage);
assert(
  sample &&
    sample.title === "Chicken Ramen Bowl & Eggs" &&
    sample.text.includes("- 4 cups chicken broth") &&
    sample.text.includes("Eggs:") &&
    sample.text.includes("1. Boil the eggs 6 minutes.") &&
    sample.text.includes("3. Add the noodles.") &&
    sample.text.includes("Prep 20 minutes. Cook 70 minutes"),
  "a recipe page's JSON-LD becomes ingredients and numbered steps",
);
assert(
  recipeFromHtml("<html><body>No recipe here</body></html>") === null,
  "a page without recipe data reads as no recipe, not a guess",
);
{
  const { yieldLine } = require("./recipe-page");
  const { statedServings: servesOf } = require("./book.js");
  const page = (recipeYield) =>
    recipeFromHtml(
      `<script type="application/ld+json">${JSON.stringify({
        "@type": "Recipe",
        name: "Banana Bread",
        recipeYield,
        recipeIngredient: ["3 ripe bananas"],
        recipeInstructions: ["Bake 60 minutes."],
      })}</script>`,
    ).text.split("\n")[1];
  assert(
    page(["18", "1 loaf"]) === "Makes 1 loaf" &&
      servesOf(page(["18", "1 loaf"])) === null &&
      yieldLine(["36", "36 cookies"]) === "Makes 36 cookies" &&
      yieldLine(["4", "4 bowls"]) === "Serves 4" &&
      yieldLine("6 servings") === "Serves 6" &&
      yieldLine("Yield: 12 muffins") === "Makes 12 muffins" &&
      yieldLine(8) === "Serves 8" &&
      sample.text.includes("\nServes 4\n"),
    'a page\'s yield is read by its words: King Arthur\'s ["18", "1 loaf"] makes a loaf, it doesn\'t serve 18',
  );
}
assert(
  isPrivateAddress("127.0.0.1") &&
    isPrivateAddress("10.2.3.4") &&
    isPrivateAddress("169.254.169.254") &&
    isPrivateAddress("192.168.1.5") &&
    isPrivateAddress("::1") &&
    isPrivateAddress("::ffff:10.0.0.1") &&
    !isPrivateAddress("151.101.1.1"),
  "links can't reach private or metadata addresses",
);
let rejected = false;
try {
  parseLink("file:///etc/passwd");
} catch (error) {
  rejected = error.status === 400;
}
assert(rejected, "only http and https links are read");
assert(
  /That's a link/.test(serverCode) &&
    serverCode.includes("fetchRecipePage(link)"),
  "a link is read from the page, never planned from its words",
);

// A photo or screenshot of a recipe
console.log("\nRecipe photo Tests:");
assert(
  serverCode.includes('express.json({ limit: "17mb" })') &&
    serverCode.includes("req.path === READ_PATH ? next() : jsonBody"),
  "photos get a bigger body limit; every other route keeps the default",
);
assert(
  serverCode.includes("inlineData: { mimeType, data }") &&
    serverCode.includes("NO_RECIPE"),
  "photos go to Gemini as images, and a photo with no recipe says so",
);
assert(
  /if \(!IMAGE_TYPES\.has[\s\S]*?spend\(\);/.test(serverCode),
  "a photo is checked before it spends the hourly budget",
);
assert(
  html.includes('data-kind="photo"') &&
    html.includes('id="photoInput"') &&
    html.includes('accept="image/*"'),
  "the start screen offers a photo of a recipe",
);
assert(
  guide.includes('canvas.toBlob(resolve, "image/jpeg", 0.85)') &&
    guide.includes("2000 / Math.max(bitmap.width, bitmap.height)"),
  "photos shrink on the phone before they're sent",
);
assert(
  /\$\("ingredients"\)\.value = data\.recipe;/.test(guide) &&
    !/recipe\/read[\s\S]{0,800}receiveChart/.test(guide),
  "the recipe read from a photo goes in the box to check, not straight into a plan",
);
assert(
  guide.includes('addEventListener("paste"') &&
    guide.includes('addEventListener("drop"'),
  "a screenshot pasted or dropped into the box is read too",
);

// Installable app (PWA)
console.log("\nPWA Tests:");
const manifest = JSON.parse(fs.readFileSync("./manifest.json", "utf8"));
assert(html.includes('rel="manifest"'), "the page links the manifest");
assert(
  manifest.id === "/" && manifest.start_url === "/" && manifest.scope === "/",
  "manifest sets id, start_url and scope",
);
assert(manifest.display === "standalone", "manifest opens standalone");
assert(
  manifest.icons.some((i) => i.sizes === "192x192") &&
    manifest.icons.some((i) => i.sizes === "512x512" && i.purpose === "any"),
  "manifest has 192 and 512 icons",
);
assert(
  manifest.icons.some((i) => i.purpose === "maskable"),
  "manifest has a maskable icon",
);
assert(
  manifest.icons.every((i) => fs.existsSync("." + i.src)),
  "every manifest icon file exists",
);
assert(
  fs.existsSync("./icons/apple-touch-icon.png") &&
    html.includes("/icons/apple-touch-icon.png"),
  "the page has an opaque apple-touch-icon",
);
assert(
  js.includes('register("/sw.js")'),
  "app.js registers the service worker",
);
assert(
  fs.existsSync("./privacy.html") &&
    serverCode.includes('app.get("/privacy"') &&
    html.includes('href="/privacy"') &&
    require("./plan-pages").sitemapXml().includes("/privacy"),
  "the public site has a privacy page",
);
{
  const terms = fs.readFileSync("./terms.html", "utf8");
  assert(
    serverCode.includes('app.get("/terms"') &&
      html.includes('href="/terms"') &&
      html.includes('class="account-terms"') &&
      require("./plan-pages").sitemapXml().includes("/terms") &&
      terms.includes(
        '<link rel="canonical" href="https://chomptron.com/terms"',
      ) &&
      terms.includes("Back up all") &&
      terms.includes("with a thermometer"),
    "the public site has a terms page, linked from the footer and from sign-in",
  );
}
{
  // Line breaks move when the words around them change; the sentences are what's checked.
  const privacy = fs
    .readFileSync("./privacy.html", "utf8")
    .replace(/\s+/g, " ");
  assert(
    privacy.includes("No other user can read them") &&
      privacy.includes("Without an account nothing is") &&
      privacy.includes("Delete my account") &&
      privacy.includes("reCAPTCHA") &&
      !privacy.includes("There's no account") &&
      !privacy.includes("up to 100") &&
      serverCode.includes("db.recursiveDelete(db.doc(`boxes/${uid}`))") &&
      serverCode.includes("auth.deleteUser(uid)") &&
      serverCode.includes("deleteFiles({ prefix: `boxes/${uid}/` })") &&
      serverCode.includes("user.auth_time > 30 * 60"),
    "the privacy page says what the account keeps, who can read it and how it's deleted, and Delete my account removes it all after a recent sign-in",
  );
}

// Node.js version check
console.log("\nEnvironment Tests:");
const nodeVersion = parseInt(process.version.slice(1).split(".")[0]);
assert(
  nodeVersion >= 18,
  `Node.js version >= 18 (current: ${process.version})`,
);

// Health check endpoint test
console.log("\nHealth Check Tests:");
// Port 0: the system picks a free one, so a chomptron already running on 8080 can't answer
// in its place.
process.env.PORT = "0";
const server = require("./server.js");
const port = () => server.address().port;

setTimeout(() => {
  const options = {
    hostname: "localhost",
    port: port(),
    path: "/health",
    method: "GET",
  };

  const healthReq = http.request(options, (res) => {
    let data = "";
    res.on("data", (chunk) => {
      data += chunk;
    });
    res.on("end", () => {
      try {
        const json = JSON.parse(data);
        assert(res.statusCode === 200, "/health endpoint returns 200");
        assert(
          json.status === "healthy",
          "/health endpoint returns healthy status",
        );
        assert(
          json.service === "chomptron",
          "/health endpoint identifies as chomptron",
        );
      } catch {
        assert(false, "/health endpoint returns valid JSON");
      }

      // Test readiness endpoint
      const readyOptions = { ...options, path: "/ready" };
      const readyReq = http.request(readyOptions, (res) => {
        let data = "";
        res.on("data", (chunk) => {
          data += chunk;
        });
        res.on("end", () => {
          try {
            const json = JSON.parse(data);
            assert(
              [200, 503].includes(res.statusCode),
              "/ready endpoint returns 200 or 503",
            );
            assert(json.status !== undefined, "/ready endpoint returns status");
          } catch {
            assert(false, "/ready endpoint returns valid JSON");
          }

          // The worker is served with its version and shell list filled in
          const swReq = http.request({ ...options, path: "/sw.js" }, (res) => {
            let body = "";
            res.on("data", (chunk) => {
              body += chunk;
            });
            res.on("end", () => {
              assert(res.statusCode === 200, "/sw.js returns 200");
              assert(
                /^const VERSION = "[0-9a-f]{12}";/.test(body),
                "/sw.js carries a content-hash version",
              );
              assert(
                /const SHELL = \[.*"\/app\.js".*\];/.test(body),
                "/sw.js lists the app shell",
              );
              assert(
                res.headers["cache-control"] === "no-cache",
                "/sw.js is never served from HTTP cache",
              );
              photoChecks(() => pageAndEventChecks(finish));
            });
          });
          swReq.on("error", () => {
            assert(false, "/sw.js is accessible");
            finish();
          });
          swReq.end();
        });
      });

      function post(path, body, done) {
        const req = http.request(
          {
            ...options,
            path,
            method: "POST",
            headers: { "Content-Type": "application/json" },
          },
          (res) => {
            let text = "";
            res.on("data", (chunk) => {
              text += chunk;
            });
            res.on("end", () => done(res.statusCode, text));
          },
        );
        req.on("error", () => done(0, ""));
        req.end(body);
      }

      // A photo bigger than express's 100 kB default reaches the route and is checked there;
      // any other route still turns away a body that size.
      function photoChecks(done) {
        const big = "A".repeat(300 * 1024);
        post(
          "/api/recipe/read",
          JSON.stringify({ images: [{ mimeType: "text/plain", data: big }] }),
          (status, text) => {
            assert(
              status === 400 && text.includes("isn't a photo"),
              "/api/recipe/read takes a 300 kB photo and turns away a non-image",
            );
            post(
              "/api/plan/translate",
              JSON.stringify({ recipe: big }),
              (status) => {
                assert(
                  status === 413,
                  "other routes still refuse a 300 kB body",
                );
                done();
              },
            );
          },
        );
      }

      // The generated sitemap and the holiday pages, served; and a left cook is counted with
      // how far it got, and nothing else.
      async function pageAndEventChecks(done) {
        const base = `http://localhost:${port()}`;
        try {
          const map = await fetch(`${base}/sitemap.xml`);
          const xml = await map.text();
          assert(
            map.status === 200 &&
              map.headers.get("content-type").includes("xml") &&
              xml.includes(
                "<loc>https://chomptron.com/plans/new-years-eve</loc>",
              ) &&
              xml.includes("<lastmod>2026-12-27</lastmod>"),
            "/sitemap.xml is built from the example pages, with their dates",
          );
          const noToken = await fetch(`${base}/api/account/delete`, {
            method: "POST",
          });
          const bundle = await fetch(`${base}/vendor/firebase.js`, {
            headers: { "Accept-Encoding": "gzip" },
          });
          assert(
            noToken.status === 401 &&
              bundle.status === 200 &&
              bundle.headers.get("content-type").includes("javascript"),
            "deleting an account needs a sign-in, and the Firebase bundle is served",
          );
          const live = await (await fetch(`${base}/api/version`)).json();
          const worker = await (await fetch(`${base}/sw.js`)).text();
          assert(
            /^[0-9a-f]{12}$/.test(live.version) &&
              worker.startsWith(
                `const VERSION = ${JSON.stringify(live.version)};`,
              ) &&
              worker.includes('event.data === "version"') &&
              appCodeForUpdate.includes("async function checkForUpdate(") &&
              appCodeForUpdate.includes('fetch("/api/version"') &&
              appCodeForUpdate.includes("registration.update()"),
            "a page compares its worker's build with the live one, and a page a build behind updates at once",
          );
          const purgeBare = await fetch(`${base}/api/jobs/purge-trash`, {
            method: "POST",
          });
          const purgeForged = await fetch(`${base}/api/jobs/purge-trash`, {
            method: "POST",
            headers: { Authorization: "Bearer not-a-google-token" },
          });
          assert(
            purgeBare.status === 401 &&
              purgeForged.status === 401 &&
              require("./trash").TRASH_DAYS === 30,
            "emptying the trash takes only the jobs account's token, and keeps a deleted recipe 30 days (the emulator test runs the purge itself)",
          );
          const ham = await (await fetch(`${base}/plans/christmas-ham`)).text();
          const index = await (await fetch(`${base}/plans`)).text();
          assert(
            ham.includes("<h2>More holiday plans</h2>") &&
              ham.includes('href="/plans/christmas-morning"') &&
              !ham.includes('href="/plans/christmas-ham"') &&
              index.indexOf("<h2>Holidays</h2>") <
                index.indexOf("<h2>Any night</h2>"),
            "holiday plans link each other, and /plans lists them first",
          );
          const logged = [];
          const log = console.log;
          console.log = (line) => logged.push(String(line));
          const left = (progress) =>
            fetch(`${base}/api/event`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ type: "cook_left", progress }),
            });
          const good = await left("50-75");
          const odd = await left("<script>");
          console.log = log;
          const lines = logged
            .filter((line) => line.includes('"cook_left"'))
            .map((line) => JSON.parse(line));
          assert(
            good.status === 204 &&
              odd.status === 204 &&
              lines.length === 2 &&
              lines[0].progress === "50-75" &&
              !("progress" in lines[1]),
            "a left cook is counted with how far it got, and an odd value is dropped",
          );
          const failLog = [];
          console.log = (line) => failLog.push(String(line));
          const failure = (where, code) =>
            fetch(`${base}/api/event`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ type: "save_failed", where, code }),
            });
          const real = await failure("photo", "storage/unauthorized");
          const junk = await failure("Grandma's biscuits", "<b>bad code</b>");
          console.log = log;
          const fails = failLog
            .filter((line) => line.includes('"save_failed"'))
            .map((line) => JSON.parse(line));
          assert(
            real.status === 204 &&
              junk.status === 204 &&
              fails.length === 2 &&
              fails.every((line) => line.severity === "WARNING") &&
              fails[0].where === "photo" &&
              fails[0].code === "storage/unauthorized" &&
              fails[1].where === "other" &&
              fails[1].code === "other",
            "a failed save is logged at WARNING with where and its code, and anything else becomes 'other'",
          );
          // An assistant's own steps are timed with no model call.
          const call = await fetch(`${base}/mcp`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Accept: "application/json, text/event-stream",
              "x-synthetic-run-id": "test",
            },
            body: JSON.stringify({
              jsonrpc: "2.0",
              id: 1,
              method: "tools/call",
              params: {
                name: "plan_cook",
                arguments: {
                  title: "Steak and potatoes",
                  people: 2,
                  steps: [
                    {
                      id: "scrub",
                      name: "Scrub the potatoes",
                      durationMinutes: 5,
                      uses: "hands",
                      dish: "potatoes",
                    },
                    {
                      id: "bake",
                      name: "Bake the potatoes",
                      durationMinutes: 60,
                      uses: "oven",
                      ovenF: 425,
                      dish: "potatoes",
                      after: ["scrub"],
                    },
                    {
                      id: "sear",
                      name: "Sear the steaks",
                      durationMinutes: 8,
                      uses: "burner",
                      attended: true,
                      dish: "steak",
                    },
                    {
                      id: "rest",
                      name: "Rest the steaks",
                      durationMinutes: 8,
                      uses: "none",
                      dish: "steak",
                      after: ["sear"],
                    },
                    {
                      id: "plate",
                      name: "Plate dinner",
                      durationMinutes: 4,
                      uses: "hands",
                      after: ["bake", "rest"],
                    },
                  ],
                },
              },
            }),
          });
          const reply = await call.text();
          const message = JSON.parse(
            reply.includes("data: ")
              ? reply.split("data: ")[1].split("\n")[0]
              : reply,
          );
          const text = message.result.content[0].text;
          assert(
            !message.result.isError &&
              text.includes("Heat the oven to 425 F") &&
              text.indexOf("Sear the steaks") <
                text.indexOf("Rest the steaks") &&
              text.indexOf("Rest the steaks") < text.indexOf("Plate dinner") &&
              text.includes("Waiting: steak: Rest the steaks") &&
              text.includes("Stove: steak: Sear the steaks") &&
              !text.includes("still doesn't fit"),
            "plan_cook times an assistant's own steps, adding the oven heat",
          );
          // save_recipe: no model call, a link that carries the recipe, its source and steps.
          const mcpCall = async (id, method, params) => {
            const response = await fetch(`${base}/mcp`, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Accept: "application/json, text/event-stream",
                "x-synthetic-run-id": "test",
              },
              body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
            });
            const body = await response.text();
            return JSON.parse(
              body.includes("data: ")
                ? body.split("data: ")[1].split("\n")[0]
                : body,
            );
          };
          const listed = await mcpCall(2, "tools/list", {});
          const saved = await mcpCall(3, "tools/call", {
            name: "save_recipe",
            arguments: {
              recipe:
                "Coconut Rice\nServes 4\n1 1/2 cups jasmine rice\n2 tbsp coconut oil",
              source: "https://example.com/coconut-rice",
              addedSteps: ["Rice in the rice cooker, white rice setting"],
            },
          });
          // Hold each request open so they overlap: a server shared between them answers one and 500s the rest.
          const {
            NodeStreamableHTTPServerTransport: McpTransport,
          } = require("@modelcontextprotocol/node");
          const handleRequest = McpTransport.prototype.handleRequest;
          McpTransport.prototype.handleRequest = async function (...args) {
            await new Promise((resolve) => setTimeout(resolve, 100));
            return handleRequest.apply(this, args);
          };
          const overlapping = await Promise.all(
            [11, 12, 13].map((id) =>
              mcpCall(id, "tools/list", {}).catch(() => null),
            ),
          );
          McpTransport.prototype.handleRequest = handleRequest;
          assert(
            overlapping.every(
              (reply, i) => reply?.id === 11 + i && reply.result?.tools.length,
            ),
            "overlapping MCP requests each get their own answer",
          );
          const both = await mcpCall(4, "tools/call", {
            name: "save_recipe",
            arguments: { recipe: "x", url: "https://example.com/" },
          });
          const savedText = saved.result.content[0].text;
          const packed = savedText.match(/#recipe=z([A-Za-z0-9_-]+)/);
          const carried =
            packed &&
            JSON.parse(
              require("zlib")
                .inflateRawSync(
                  Buffer.from(
                    packed[1].replace(/-/g, "+").replace(/_/g, "/"),
                    "base64",
                  ),
                )
                .toString(),
            );
          assert(
            listed.result.tools.map((tool) => tool.name).join(",") ===
              "save_recipe,plan_cook" &&
              !saved.result.isError &&
              savedText.startsWith(
                "Coconut Rice, from https://example.com/coconut-rice.",
              ) &&
              carried.text.startsWith("Coconut Rice\nServes 4") &&
              carried.url === "https://example.com/coconut-rice" &&
              carried.kind === "link" &&
              carried.adds[0] ===
                "Rice in the rice cooker, white rice setting" &&
              both.result.isError,
            "save_recipe returns a link that carries the recipe, its source and the cook's steps",
          );
        } catch (error) {
          assert(
            false,
            `the sitemap, holiday pages, events and steps answer (${error.message})`,
          );
        }
        done();
      }

      async function finish() {
        await backupChecks;
        // Summary
        console.log(`\n${"=".repeat(50)}`);
        console.log(`✓ ${passed} passed | ✗ ${failed} failed`);
        console.log(`${"=".repeat(50)}`);

        server.close();

        if (failed > 0) {
          process.exit(1);
        }
        console.log("\n✓ All Chomptron tests passed!");
      }

      readyReq.on("error", () => {
        assert(false, "/ready endpoint is accessible");
        server.close();
        process.exit(1);
      });

      readyReq.end();
    });
  });

  healthReq.on("error", () => {
    assert(false, "/health endpoint is accessible");
    server.close();
    process.exit(1);
  });

  healthReq.end();
}, 1000);
