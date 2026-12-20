// Reading a recipe from a link. Most recipe sites publish the recipe as schema.org JSON-LD for
// search engines; that is the part read here. Chomptron fetches as itself (an honest
// User-Agent) and reports a site that refuses, instead of planning from the link's words.

const dns = require("dns").promises;
const net = require("net");

const USER_AGENT = "Chomptron/1.0 (+https://chomptron.com)";
const MAX_BYTES = 3 * 1024 * 1024;
const TIMEOUT_MS = 10000;

// reason is a short code for the failure log (scripts/usage.sh), never the link itself.
function pageError(message, status = 422, reason = "bad_link") {
  const error = new Error(message);
  error.status = status;
  error.reason = reason;
  return error;
}

// Loopback, private, link-local and other addresses a public link has no reason to reach.
function isPrivateAddress(address) {
  if (net.isIPv4(address)) {
    const [a, b] = address.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    );
  }
  const lower = String(address).toLowerCase();
  if (lower.startsWith("::ffff:")) return isPrivateAddress(lower.slice(7));
  return (
    lower === "::" ||
    lower === "::1" ||
    lower.startsWith("fc") ||
    lower.startsWith("fd") ||
    lower.startsWith("fe8") ||
    lower.startsWith("fe9") ||
    lower.startsWith("fea") ||
    lower.startsWith("feb")
  );
}

function parseLink(raw) {
  let url;
  try {
    url = new URL(String(raw || "").trim());
  } catch {
    throw pageError("That link doesn't look right.", 400);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw pageError("Only http and https links work.", 400);
  }
  return url;
}

async function assertPublicHost(url) {
  let addresses;
  try {
    addresses = await dns.lookup(url.hostname, { all: true });
  } catch {
    throw pageError(
      `I can't find ${url.hostname}. Check the link.`,
      422,
      "site_not_found",
    );
  }
  if (!addresses.length || addresses.some((a) => isPrivateAddress(a.address))) {
    throw pageError("That link points somewhere chomptron can't go.", 400);
  }
}

// The yield as the card would print it. Sites publish recipeYield as a list, a bare count
// first: King Arthur's banana bread is ["18", "1 loaf"], cookies ["36", "36 cookies"]. The 18
// is slices, so the words win: "Makes 1 loaf". Only servings, people, portions or bowls say
// "Serves", the line a headcount scales by; a bare number alone is taken as servings.
const SERVING_WORDS =
  /^(\d+(?:\s*(?:-|–|to)\s*\d+)?)\s*(?:servings?|people|persons?|portions?|bowls?|plates?)\b/i;

function yieldLine(raw) {
  const entries = (Array.isArray(raw) ? raw : [raw])
    .map((entry) => decodeEntities(entry).replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .slice(0, 4);
  if (!entries.length) return "";
  const said = entries.find((entry) =>
    /^(serves|feeds|makes|yields?)\b/i.test(entry),
  );
  if (said) return said.replace(/^yields?\s*:?\s*/i, "Makes ");
  const serving = entries.find((entry) => SERVING_WORDS.test(entry));
  if (serving) return `Serves ${serving.match(SERVING_WORDS)[1]}`;
  const worded = entries.find((entry) => /[a-z]/i.test(entry));
  if (worded) return `Makes ${worded}`;
  return /^\d+$/.test(entries[0])
    ? `Serves ${entries[0]}`
    : `Makes ${entries[0]}`;
}

function decodeEntities(text) {
  return String(text || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/\s+/g, " ")
    .trim();
}

function isRecipe(node) {
  const type = node && node["@type"];
  return Array.isArray(type) ? type.includes("Recipe") : type === "Recipe";
}

function findRecipe(node) {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findRecipe(item);
      if (found) return found;
    }
    return null;
  }
  if (isRecipe(node)) return node;
  return findRecipe(node["@graph"]) || findRecipe(node.mainEntity);
}

function instructionLines(raw) {
  if (!raw) return [];
  if (typeof raw === "string") return [decodeEntities(raw)];
  if (Array.isArray(raw)) return raw.flatMap(instructionLines);
  if (typeof raw === "object") {
    if (raw.itemListElement) {
      const section = raw.name ? [`${decodeEntities(raw.name)}:`] : [];
      return section.concat(instructionLines(raw.itemListElement));
    }
    return [decodeEntities(raw.text || raw.name)];
  }
  return [];
}

function minutesOf(duration) {
  const match = String(duration || "").match(
    /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/,
  );
  if (!match) return null;
  const total =
    Number(match[1] || 0) * 1440 +
    Number(match[2] || 0) * 60 +
    Number(match[3] || 0);
  return total || null;
}

// The headings a recipe card puts over its ingredients ("For the glaze:", "For the meatballs:"),
// with how many lines sit under each. The structured data flattens these, and they're what
// tell the planner the soy sauce goes in twice. Read from the two common recipe plugins
// (WP Recipe Maker, Tasty Recipes); null when the page has neither or no named groups.
const INGREDIENT_BLOCKS = [
  ["wprm-recipe-ingredients-container", "wprm-recipe-instructions-container"],
  ["tasty-recipes-ingredients", "tasty-recipes-instructions"],
];
function ingredientGroups(html) {
  const page = String(html || "");
  for (const [open, close] of INGREDIENT_BLOCKS) {
    // The class in an element's class attribute, not the same word in the page's CSS.
    const at = (name, from) => {
      const pattern = new RegExp(`class=["'][^"']*\\b${name}\\b`, "g");
      pattern.lastIndex = from;
      const match = pattern.exec(page);
      return match ? match.index : -1;
    };
    const start = at(open, 0);
    if (start < 0) continue;
    const end = at(close, start);
    const block = page.slice(start, end > start ? end : start + 200000);
    const groups = [];
    for (const token of block.matchAll(
      /<h[2-6][^>]*>([\s\S]*?)<\/h[2-6]>|<li[\s>]/gi,
    )) {
      if (token[1] !== undefined) {
        const name = decodeEntities(token[1].replace(/<[^>]+>/g, " "))
          .replace(/\s+/g, " ")
          .replace(/:\s*$/, "")
          .trim();
        if (name && !/^ingredients$/i.test(name))
          groups.push({ name, count: 0 });
      } else {
        if (!groups.length) groups.push({ name: "", count: 0 });
        groups[groups.length - 1].count++;
      }
    }
    const used = groups.filter((group) => group.count);
    if (used.filter((group) => group.name).length) return used;
  }
  return null;
}

// The recipe as plain text, in the shape of a recipe post, for the translate prompt.
function recipeFromHtml(html) {
  const blocks = [
    ...String(html || "").matchAll(
      /<script[^>]*type=["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi,
    ),
  ];
  for (const block of blocks) {
    let data;
    try {
      data = JSON.parse(block[1].trim());
    } catch {
      continue;
    }
    const recipe = findRecipe(data);
    if (!recipe) continue;
    const ingredients = (recipe.recipeIngredient || recipe.ingredients || [])
      .map(decodeEntities)
      .filter(Boolean);
    const steps = instructionLines(recipe.recipeInstructions).filter(Boolean);
    if (!ingredients.length || !steps.length) continue;
    const title = decodeEntities(recipe.name) || "Recipe";
    const yieldText = yieldLine(recipe.recipeYield);
    const times = [
      ["Prep", minutesOf(recipe.prepTime)],
      ["Cook", minutesOf(recipe.cookTime)],
      ["Total", minutesOf(recipe.totalTime)],
    ]
      .filter(([, minutes]) => minutes)
      .map(([label, minutes]) => `${label} ${minutes} minutes`);
    const lines = [title];
    if (yieldText) lines.push(yieldText);
    if (times.length) lines.push(times.join(". "));
    lines.push("", "Ingredients");
    // The card's groups, when their line counts match the structured list exactly. Anything
    // else and the headings could land on the wrong lines, so the list stays flat.
    const groups = ingredientGroups(html);
    const fits =
      groups &&
      groups.reduce((sum, group) => sum + group.count, 0) ===
        ingredients.length;
    let next = 0;
    (fits ? groups : [{ name: "", count: ingredients.length }]).forEach(
      (group) => {
        if (group.name) lines.push(`${group.name}:`);
        ingredients
          .slice(next, next + group.count)
          .forEach((line) => lines.push(`- ${line}`));
        next += group.count;
      },
    );
    lines.push("", "Instructions");
    let number = 0;
    steps.forEach((line) =>
      lines.push(line.endsWith(":") ? line : `${++number}. ${line}`),
    );
    return { title, text: lines.join("\n") };
  }
  return null;
}

async function readBody(response) {
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BYTES) {
      await reader.cancel();
      throw pageError("That page is too big to read.", 422, "too_big");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

// Follows up to 3 redirects by hand so every hop is checked for a public address.
async function fetchRecipePage(raw) {
  let url = parseLink(raw);
  const site = url.hostname.replace(/^www\./, "");
  for (let hop = 0; hop < 4; hop++) {
    await assertPublicHost(url);
    let response;
    try {
      response = await fetch(url, {
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { "User-Agent": USER_AGENT, Accept: "text/html" },
      });
    } catch {
      throw pageError(
        `${site} didn't answer. Paste the recipe text instead.`,
        422,
        "site_timeout",
      );
    }
    if (response.status >= 300 && response.status < 400) {
      const next = response.headers.get("location");
      if (!next) break;
      url = parseLink(new URL(next, url).toString());
      continue;
    }
    if (!response.ok) {
      throw pageError(
        `${site} blocks apps from reading its pages. Open the recipe there, copy the ingredients and steps, and paste them here.`,
        422,
        "site_blocked",
      );
    }
    const recipe = recipeFromHtml(await readBody(response));
    if (!recipe) {
      throw pageError(
        `I couldn't find a recipe on that ${site} page. Paste the recipe text instead.`,
        422,
        "no_recipe",
      );
    }
    return { ...recipe, url: url.toString(), site };
  }
  throw pageError("That link redirects too many times.");
}

module.exports = {
  fetchRecipePage,
  recipeFromHtml,
  isPrivateAddress,
  parseLink,
  yieldLine,
};
