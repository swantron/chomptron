// Test suite for Chomptron AI Recipe Generator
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
  serverCode.includes("/api/generate-recipe"),
  "server has recipe generation endpoint",
);
assert(serverCode.includes("/health"), "server has health check endpoint");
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
  serverCode.includes('registerTool(\n  "generate_recipe"') ||
    serverCode.includes("generate_recipe"),
  "MCP server registers generate_recipe tool",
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
  html.includes("chomptron_recipes") || js.includes("chomptron_recipes"),
  "App defines recipe storage key",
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
  html.includes("exportToJSON") || js.includes("exportToJSON"),
  "App has exportToJSON function",
);
assert(
  html.includes("exportToText") || js.includes("exportToText"),
  "App has exportToText function",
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
assert(
  html.includes("exportJSON") || js.includes("exportJSON"),
  "App has exportJSON function",
);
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

// localStorage integration tests
console.log("\nLocalStorage Integration Tests:");
assert(
  html.includes("localStorage.getItem") || js.includes("localStorage.getItem"),
  "App uses localStorage.getItem",
);
assert(
  html.includes("localStorage.setItem") || js.includes("localStorage.setItem"),
  "App uses localStorage.setItem",
);
assert(
  html.includes("localStorage.removeItem") ||
    js.includes("localStorage.removeItem"),
  "App uses localStorage.removeItem",
);
assert(
  html.includes("JSON.parse") || js.includes("JSON.parse"),
  "App parses stored JSON",
);
assert(
  html.includes("JSON.stringify") || js.includes("JSON.stringify"),
  "App stringifies data for storage",
);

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
assert(
  html.match(/if\s*\(\s*recipes\.length\s*>\s*100\s*\)/) ||
    js.match(/if\s*\(\s*recipes\.length\s*>\s*100\s*\)/),
  "App limits history to 100 recipes",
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
  html.includes('aria-label="Recipe history"'),
  "history button has a name",
);
assert(html.includes("<h1"), "page has an h1");
assert(html.includes("inert"), "closed history panel is inert");
assert(
  js.includes("prefers-color-scheme: dark"),
  "theme follows the operating system when no choice is saved",
);

console.log("\nCook chart tests:");
const {
  normalizeChart,
  stepStatus,
  dueNudges,
  activeTip,
  activeCues,
  axisTick,
  shiftRemaining,
  spanMinutes,
  suggestedStart,
  formatDuration,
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
const slipped = shiftRemaining(dinner, 210, { turkey: "running" });
assert(
  slipped.steps.find((step) => step.id === "rest").startMinute === 210,
  "a late turkey pushes the rest",
);
assert(
  slipped.steps.find((step) => step.id === "water").startMinute === 150,
  "a step already on the clock does not move",
);
const kept = shiftRemaining(dinner, 210, { turkey: "done", rest: "done" });
assert(
  kept.steps.find((step) => step.id === "rest").startMinute === 195,
  "a finished bar stays put",
);
const morning = new Date(2026, 10, 26, 9, 0, 0);
const start = suggestedStart(dinner, morning);
assert(start.getHours() === 12, "a 4:00 plate starts at noon");
assert(start.getMinutes() === 5, "noon start includes the 3 hr 55 min span");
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
  serverCode.includes('app.post("/api/plan/shift"'),
  "a late cook can shift the remaining bars",
);
assert(html.includes('id="timeChart"'), "the page has a time chart");
assert(html.includes('id="nudgeText"'), "the cook screen has a nudge");
assert(html.includes("Guide me through it"), "guide mode is a separate start");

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

// Node.js version check
console.log("\nEnvironment Tests:");
const nodeVersion = parseInt(process.version.slice(1).split(".")[0]);
assert(
  nodeVersion >= 18,
  `Node.js version >= 18 (current: ${process.version})`,
);

// Health check endpoint test
console.log("\nHealth Check Tests:");
const server = require("./server.js");
const port = 8080;

setTimeout(() => {
  const options = {
    hostname: "localhost",
    port: port,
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
              finish();
            });
          });
          swReq.on("error", () => {
            assert(false, "/sw.js is accessible");
            finish();
          });
          swReq.end();
        });
      });

      function finish() {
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
