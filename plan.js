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
  { id: "rice-cooker", label: "Rice cooker" },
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

// A menu has room for this many steps; one dish rarely needs more than 12.
const MAX_STEPS = 28;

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
  /\b(for|feeds?|serves?|serving)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|a dozen)\b|\b\d+\s*(people|persons|guests|adults|kids|of us|servings|portions|folks)\b|\b(family|party|crowd|group|table) of \w+|\bjust (me|us two)\b/i;

const TIME_WORDS =
  /\b\d{1,2}(:\d{2})?\s*(am|pm|a\.m\.|p\.m\.)|\bat \d{1,2}(:\d{2})?\b|\b(noon|midnight)\b|\bo'?clock\b/i;
const DAY_INDEX = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };

// What a step occupies while it runs. The model names it; older plans and stray values fall
// back to reading the lane, so a "Pan" lane is a burner and a "Prep" lane is the cook's hands.
const SINGLE_USE = [
  "air-fryer",
  "rice-cooker",
  "pressure-cooker",
  "slow-cooker",
  "microwave",
  "stand-mixer",
];
const USES = [
  "oven",
  "burner",
  "hands",
  "none",
  "grill",
  "griddle",
  "smoker",
  "sous-vide",
  ...SINGLE_USE,
];

function stepUses(step) {
  const named = String((step && step.uses) || "")
    .toLowerCase()
    .trim();
  const lane = String((step && step.lane) || "").toLowerCase();
  // A "Hands" lane marked none is still the cook's work (the model labels chopping "none"),
  // unless the step only waits: a rest, a chill, a marinade.
  const waits =
    /\b(rest|resting|chill|cool|marinat\w*|proof|rise|soak|sit|steep)\b/i.test(
      String((step && step.name) || ""),
    );
  if (named === "none" && /hand|prep|counter/.test(lane) && !waits) {
    return "hands";
  }
  if (waits && (named === "hands" || named === "none" || !named)) return "none";
  if (USES.includes(named)) return named;
  if (/oven|bake|roast/.test(lane)) return "oven";
  if (/stove|burner|pan|pot|skillet|wok|sauce|fry(?!er)|boil/.test(lane))
    return "burner";
  if (/air.?fry/.test(lane)) return "air-fryer";
  if (/rice.?cooker/.test(lane)) return "rice-cooker";
  if (/slow/.test(lane)) return "slow-cooker";
  if (/pressure|instant/.test(lane)) return "pressure-cooker";
  if (/micro/.test(lane)) return "microwave";
  if (/mixer/.test(lane)) return "stand-mixer";
  if (/smok/.test(lane)) return "smoker";
  if (/griddle|blackstone|flat/.test(lane)) return "griddle";
  if (/grill/.test(lane)) return "grill";
  if (/sous/.test(lane)) return "sous-vide";
  if (/hand|prep|counter|cook|you/.test(lane)) return "hands";
  return "none";
}

// A step that only brings the oven to temperature: the fix for a jump, not food.
function isPreheat(step) {
  return /\bpre-?heat\b|\bheat the oven\b/i.test(
    String((step && step.name) || ""),
  );
}

function stepOvenF(step) {
  const given = Math.round(Number(step && step.ovenF));
  if (given >= 150 && given <= 600) return given;
  const text = `${(step && step.name) || ""} ${(step && step.nudge) || ""}`;
  const match = text.match(/\b([1-5]\d{2})\s*°?\s*F\b/);
  return match ? Number(match[1]) : null;
}

function spanText(from, to) {
  return `minute ${from} to ${to}`;
}

// The busiest stretch for a set of steps: every moment where more of them overlap than allowed.
function overlaps(steps, allowed, weigh = (live) => live.length) {
  const points = [
    ...new Set(
      steps.flatMap((s) => [s.startMinute, s.startMinute + s.durationMinutes]),
    ),
  ].sort((a, b) => a - b);
  const found = [];
  for (let i = 0; i < points.length - 1; i++) {
    const at = points[i];
    const live = steps.filter(
      (s) => s.startMinute <= at && s.startMinute + s.durationMinutes > at,
    );
    if (weigh(live) > allowed) {
      const key = live.map((s) => s.id).join(",");
      const last = found[found.length - 1];
      if (last && last.key === key && last.to === at) last.to = points[i + 1];
      else found.push({ key, live, from: at, to: points[i + 1] });
    }
  }
  return found;
}

function stepList(steps) {
  return steps
    .map((s) => `"${s.name}"${s.ovenF ? ` at ${s.ovenF} F` : ""}`)
    .join(", ");
}

// A one-oven kitchen can't jump from 300 F to 425 F the minute a roast comes out. Code fixes
// this without the model: a 10-minute "heat the oven" step goes in, and everything from that
// point on moves back to make room (the roast rests meanwhile). Works on the model's raw plan.
function addPreheats(raw, kitchenInput) {
  const kitchen = normalizeKitchen(kitchenInput) || DEFAULT_KITCHEN;
  const items = kitchen.items;
  if (!items.includes("oven") || items.includes("second-oven")) return raw;
  if (!raw || !Array.isArray(raw.steps)) return raw;
  const steps = raw.steps.filter((step) => step && typeof step === "object");
  for (let round = 0; round < 3; round++) {
    const heated = steps
      .filter((step) => stepUses(step) === "oven" && stepOvenF(step))
      .sort((a, b) => Number(a.startMinute) - Number(b.startMinute));
    const index = heated.findIndex((next, i) => {
      if (i === 0 || isPreheat(next) || isPreheat(heated[i - 1])) return false;
      // The broiler is its own element and is hot in a couple of minutes: no 10-minute reheat.
      if (/\bbroil/i.test(`${next.id || ""} ${next.name || ""}`)) return false;
      const before = heated[i - 1];
      const ends = Number(before.startMinute) + Number(before.durationMinutes);
      return (
        stepOvenF(next) - stepOvenF(before) >= 50 &&
        Number(next.startMinute) - ends < 10
      );
    });
    if (index < 1 || steps.length >= MAX_STEPS) break;
    const before = heated[index - 1];
    const next = heated[index];
    const heatAt = Number(before.startMinute) + Number(before.durationMinutes);
    const shift = heatAt + 10 - Number(next.startMinute);
    const from = Number(next.startMinute);
    steps.forEach((step) => {
      if (step !== before && Number(step.startMinute) >= from) {
        step.startMinute = Number(step.startMinute) + shift;
      }
    });
    const degrees = stepOvenF(next);
    steps.push({
      id: `heat-oven-${degrees}`,
      lane: next.lane || "Oven",
      name: `Heat the oven to ${degrees} F`,
      startMinute: heatAt,
      durationMinutes: 10,
      doneTest: `The oven reads ${degrees} F`,
      nudge: `Turn the oven up to ${degrees} F.`,
      tip: "",
      handsOn: false,
      uses: "oven",
      ovenF: degrees,
      after: before.id ? [before.id] : [],
    });
  }
  return { ...raw, steps };
}

// Prep and water are on the clock too. The model tends to start cooking at minute 0 with an
// onion nobody has cut, and to boil a pot of water in three minutes. Code fixes both without
// the model, the way it adds oven preheats: a prep step for the knife work goes in ahead of
// the first step that needs it, and water gets the 12 minutes a big pot takes to boil (the
// cook preps while it heats). Steps that would land before minute 0 push the plan back.
const WATER_MINUTES = 12;
const NEEDS_CUTTING =
  /\b(onions?|shallots?|garlic|ginger|carrots?|celery|leeks?|scallions?|green onions?|bell peppers?|jalape[nñ]os?|chil(?:i|e)s?|mushrooms?|bok choy|cabbage|broccoli|cauliflower|zucchini|squash|potato(?:es)?|tomato(?:es)?|cilantro|parsley|basil|mint|dill|chives|herbs?|lemons?|limes?|avocados?|cucumbers?|kale|spinach)\b/i;
const CUT_WORDS =
  /\b(sliced|diced|minced|chopped|grated|cubed|julienned|trimmed|peeled|halved|quartered|crushed|pressed|zested|smashed|cut|wedges)\b/i;
const NOT_FRESH =
  /\b(sauce|paste|powder|broth|stock|oil|vinegar|juice|dried|ground|canned|frozen|jarred|flakes|salt|seasoning|bouillon|ketchup|salsa|starch|sugar|extract|ale)\b/i;
// What comes out of a can, a jar or a carton is never cut: "1 can (14 oz) crushed tomatoes"
// was once planned as "Slice 1 can (14 oz) crushed tomatoes".
const PACKAGED =
  /\b(cans?|tins?|jars?|cartons?|bottles?|packages?|packets?|pouch(?:es)?|boxe?s?|tubes?)\b|\b(crushed|whole peeled|stewed|fire[- ]roasted) tomato(?:es)?\b|\b(passata|pur[eé]e|puree)\b/i;
const IN_WATER =
  /\b(noodles?|pasta|spaghetti|linguine|fettuccine|penne|rigatoni|macaroni|orzo|ramen|udon|soba|gnocchi|ravioli|tortellini)\b/i;

// The words about boiling the water, taken off a step whose water now boils in a step of its
// own: "Bring a pot of salted water to a boil and add the spaghetti" becomes "Add the
// spaghetti". With nothing left, the step's name says what goes in.
// Only a clause that opens the step is taken off: "Add the spaghetti to the boiling water"
// is already right, and taking "boiling water" out of it left "Add the 8 oz spaghetti to".
const BOIL_CLAUSE =
  /^\s*(?:(?:bring|heat|get) (?:a |the |your )?(?:(?:large|big) )?(?:pot|saucepan|pan) of (?:well[- ])?(?:salted )?water (?:up )?to (?:a )?(?:rolling |full )?boil|boil (?:the |a pot of )?(?:salted )?water)(?:,|;|\.)?\s*(?:and |then |, then )?/i;

function withoutTheBoil(step) {
  const nudge = String(step.nudge || "");
  if (!BOIL_CLAUSE.test(nudge)) return nudge;
  const rest = nudge.replace(BOIL_CLAUSE, "").trim();
  // "...to a boil for the noodles." leaves only what the water was for.
  if (!/[a-z]/i.test(rest) || /^(for|so|to|in)\b/i.test(rest)) {
    return `${step.name}.`;
  }
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

// A pot of water coming to a boil, whatever the step is called: "Boil water", or "Heat the
// pot" with water in its words and nothing but water and salt going in.
function isWaterStep(step) {
  const name = String(step.name || "");
  if (/\bwater\b/i.test(name) && /\bboil/i.test(name)) return true;
  const text = `${name} ${step.nudge || ""}`;
  const food = (Array.isArray(step.adds) ? step.adds : []).filter(
    (add) => !/\b(salt|water)\b/i.test(String(add)),
  );
  return (
    !food.length &&
    !IN_WATER.test(name) &&
    /\b(boil|heat)/i.test(name) &&
    /\bwater\b/i.test(text) &&
    /\bboil/i.test(text)
  );
}

// A step that cooks pasta or noodles in water. Tossing, draining or plating them isn't, and
// "reserved pasta water" in a sauce doesn't make the sauce pasta.
function cooksInWater(step) {
  if (stepUses(step) !== "burner" || isWaterStep(step)) return false;
  const name = String(step.name || "");
  if (
    /\b(toss|combine|drain|mix|serve|plate|assemble|finish|top)\b/i.test(name)
  ) {
    return false;
  }
  const words = `${name} ${(step.adds || []).join(" ")}`.replace(
    /\b(pasta|noodle|cooking) water\b/gi,
    "",
  );
  return IN_WATER.test(words);
}

// What a line in adds needs cut, as a short name ("onion", "green onion"), or "".
function cutName(add) {
  const text = String(add || "");
  if (NOT_FRESH.test(text) || PACKAGED.test(text)) return "";
  const produce = text.match(NEEDS_CUTTING);
  if (produce) {
    const word = produce[1].toLowerCase();
    return word.endsWith("oes")
      ? word.slice(0, -2)
      : word.replace(/([^s])s$/, "$1");
  }
  if (!CUT_WORDS.test(text)) return "";
  return text
    .replace(/\(.*?\)/g, "")
    .replace(/^[\d\s½¼¾⅓⅔./-]+/, "")
    .replace(
      /^(to taste|cups?|tablespoons?|teaspoons?|tbsp|tsp|pounds?|lbs?|ounces?|oz|grams?|g|kg)\b\s*/i,
      "",
    )
    .replace(CUT_WORDS, "")
    .replace(/[,;].*$/, "")
    .trim()
    .split(/\s+/)
    .slice(-2)
    .join(" ")
    .toLowerCase();
}

// "1 onion, sliced" becomes "Slice 1 onion". The verb comes from the recipe's own words.
function cutLine(add) {
  const name = cutName(add);
  if (!name) return "";
  const text = String(add);
  if (/\bwedges?\b/i.test(text)) return `Cut the ${name} into wedges`;
  let thing = text
    .replace(/\s+/g, " ")
    .replace(/,.*$/, "")
    .replace(
      /\b(fresh|grated|sliced|diced|minced|chopped|pressed|finely|thinly|roughly)\b/gi,
      "",
    )
    .replace(/\s+/g, " ")
    .replace(/^to taste\s+/i, "")
    .trim();
  if (!thing || !/^(\d|½|¼|¾|⅓|⅔)/.test(thing)) thing = `the ${name}`;
  const herb = /\b(cilantro|parsley|basil|mint|dill|chives|herbs?)\b/i.test(
    name,
  );
  const verb = /\bgrat/i.test(text)
    ? "Grate"
    : /\b(mince|minced|pressed)\b/i.test(text)
      ? "Mince"
      : /\bdic/i.test(text)
        ? "Dice"
        : /\bchop/i.test(text) || herb
          ? "Chop"
          : "Slice";
  return `${verb} ${thing}`;
}

// A topping that is its own recipe (the post says "recipe here") is not an ingredient.
const UNMADE_RECIPE = /\bramen eggs?\b|\bajitsuke tamago\b|\bjammy eggs?\b/i;

function dropUnmadeRecipes(raw, steps) {
  const made = steps.some(
    (step) =>
      /\beggs?\b/i.test(`${step.name} ${step.nudge}`) &&
      !/\b(serve|assemble|top|garnish|bowl)\b/i.test(String(step.name || "")),
  );
  if (made) return;
  let dropped = false;
  const keep = (item) => {
    const text = typeof item === "string" ? item : item && item.name;
    if (!UNMADE_RECIPE.test(String(text || ""))) return true;
    dropped = true;
    return false;
  };
  steps.forEach((step) => {
    if (Array.isArray(step.adds)) step.adds = step.adds.filter(keep);
  });
  if (Array.isArray(raw.products)) raw.products = raw.products.filter(keep);
  if (!dropped) return;
  const note = "Ramen eggs are optional and not in this plan.";
  const assumptions = Array.isArray(raw.assumptions) ? raw.assumptions : [];
  if (!assumptions.some((line) => /not in this plan/i.test(String(line)))) {
    raw.assumptions = [...assumptions, note];
  }
}

function addPrepTime(raw) {
  if (!raw || !Array.isArray(raw.steps)) return raw;
  const steps = raw.steps.filter((step) => step && typeof step === "object");
  dropUnmadeRecipes(raw, steps);
  const num = (value) => Number(value) || 0;
  const startOf = (step) => num(step.startMinute);
  const shiftAll = (minutes) => {
    if (minutes <= 0) return;
    steps.forEach((step) => {
      step.startMinute = startOf(step) + minutes;
    });
  };
  const byStart = () => [...steps].sort((a, b) => startOf(a) - startOf(b));

  // Knife work: what the first cooking step needs is cut before it starts. Anything needed
  // later (garnishes, a second pot) is cut while that first step cooks on its own, as long as
  // the cook's hands are free then and it's ready before it goes in.
  const cooking = (step) => !["hands", "none"].includes(stepUses(step));
  const addsOf = (step) => (Array.isArray(step.adds) ? step.adds : []);
  const first = byStart().find(
    (step) =>
      cooking(step) &&
      addsOf(step).some(cutName) &&
      !steps.some(
        (other) =>
          other !== step &&
          stepUses(other) === "hands" &&
          startOf(other) + num(other.durationMinutes) <= startOf(step),
      ),
  );
  const listText = (names) =>
    names.length > 1
      ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`
      : names[0];
  const actionLines = (names) => {
    const seen = new Set();
    const lines = [];
    steps.forEach((step) => {
      addsOf(step).forEach((add) => {
        const name = cutName(add);
        if (!names.includes(name) || seen.has(name)) return;
        seen.add(name);
        lines.push(cutLine(add));
      });
    });
    names.forEach((name) => {
      if (!seen.has(name)) lines.push(`Slice the ${name}`);
    });
    return lines;
  };
  const prepStep = (id, names, minutes, startMinute) => {
    let nudge = `${actionLines(names).join(". ")}.`;
    if (nudge.length > 170) {
      nudge = `Cut the ${listText(names)} and set it out by the stove.`;
    }
    return {
      id,
      lane: "Hands",
      name: `Prep the ${listText(names)}`,
      startMinute,
      durationMinutes: minutes,
      doneTest: "It's cut and sitting by the stove",
      nudge,
      tip: "",
      handsOn: true,
      uses: "hands",
      adds: [],
      after: [],
    };
  };
  // A free stretch of the cook's hands between earliest and latest.
  const handsFreeAt = (minutes, earliest, latest) => {
    const spots = [
      earliest,
      ...steps
        .filter((step) => stepUses(step) === "hands")
        .map((step) => startOf(step) + num(step.durationMinutes)),
    ]
      .filter((from) => from >= earliest && from + minutes <= latest)
      .sort((a, b) => a - b);
    for (const from of spots) {
      const busy = steps.some(
        (step) =>
          stepUses(step) === "hands" &&
          startOf(step) < from + minutes &&
          startOf(step) + num(step.durationMinutes) > from,
      );
      if (!busy) return from;
    }
    return null;
  };
  if (first && steps.length < MAX_STEPS) {
    const firstEnd = startOf(first) + num(first.durationMinutes);
    const unique = (list) => [...new Set(list)].filter(Boolean);
    const now = unique(
      steps
        .filter((step) => step === first || startOf(step) < firstEnd)
        .flatMap((step) => addsOf(step).map(cutName)),
    );
    let later = unique(
      steps.flatMap((step) => addsOf(step).map(cutName)),
    ).filter((name) => !now.includes(name));
    const nowMinutes = Math.max(5, Math.min(20, 2 + now.length * 2));
    const laterMinutes = Math.max(3, Math.min(15, 1 + later.length * 2));
    shiftAll(nowMinutes - startOf(first));
    const neededAt = later.length
      ? Math.min(
          ...steps
            .filter((step) =>
              addsOf(step).some((add) => later.includes(cutName(add))),
            )
            .map(startOf),
        )
      : startOf(first);
    // A one-minute rinse shouldn't drag the bok choy and the garnishes up front.
    // Put them in the first gap where the hands are free and they still finish in time.
    const laterAt = later.length
      ? handsFreeAt(laterMinutes, startOf(first), neededAt)
      : null;
    if (later.length && (laterAt === null || steps.length + 2 > MAX_STEPS)) {
      const all = [...now, ...later];
      const allMinutes = Math.max(5, Math.min(20, 2 + all.length * 2));
      shiftAll(allMinutes - nowMinutes);
      steps.push(
        prepStep("prep", all, allMinutes, startOf(first) - allMinutes),
      );
      later = [];
    } else {
      steps.push(
        prepStep("prep", now, nowMinutes, startOf(first) - nowMinutes),
      );
    }
    if (later.length) {
      const made = prepStep("prep-later", later, laterMinutes, laterAt);
      const prefixed = `While that cooks. ${made.nudge}`;
      if (prefixed.length <= 170) made.nudge = prefixed;
      steps.push(made);
      steps
        .filter((step) =>
          addsOf(step).some((add) => later.includes(cutName(add))),
        )
        .forEach((step) => {
          step.after = [...new Set([...(step.after || []), "prep-later"])];
        });
    }
    first.after = [...new Set([...(first.after || []), "prep"])];
  }

  // Water: a pot takes about 12 minutes to boil. A water step keeps its finish and starts
  // earlier; pasta or noodles with no water before them get a water step of their own.
  steps.filter(isWaterStep).forEach((step) => {
    const length = num(step.durationMinutes);
    if (length >= WATER_MINUTES) return;
    const end = startOf(step) + length;
    shiftAll(WATER_MINUTES - end);
    step.durationMinutes = WATER_MINUTES;
    step.startMinute =
      Math.max(startOf(step) + length, WATER_MINUTES) - WATER_MINUTES;
    step.handsOn = false;
    step.uses = "burner";
  });
  // Pasta goes into water that is already boiling, in one pot. Live plans went wrong two
  // ways: the model's water step and the pasta ran in the same 12 minutes (nothing linked
  // them, so the solver put them side by side), and a water step the model named for the pot
  // ("Heat the water") wasn't seen, so code added a second, identical one. Each pasta step
  // now waits on a pot: the one it names, else one no other pasta uses, else its dish's. A
  // pot is added only when its dish has none, and not for a step long enough to hold the
  // boil as well as the cooking.
  const pots = steps.filter(isWaterStep);
  const sameDish = (pot, step) =>
    !pot.dish || !step.dish || pot.dish === step.dish;
  const taken = new Set();
  byStart()
    .filter(cooksInWater)
    .forEach((step) => {
      const pot =
        pots.find((water) => (step.after || []).includes(water.id)) ||
        pots.find((water) => !taken.has(water.id) && sameDish(water, step)) ||
        pots.find((water) => sameDish(water, step));
      if (pot) {
        taken.add(pot.id);
        step.after = [...new Set([...(step.after || []), pot.id])];
        step.nudge = withoutTheBoil(step);
        return;
      }
      if (num(step.durationMinutes) >= WATER_MINUTES + 5) return;
      if (steps.length >= MAX_STEPS) return;
      shiftAll(WATER_MINUTES - startOf(step));
      const id = `water-${slug(step.id || step.name, "pot")}`;
      const added = {
        id,
        lane: step.lane || "Stovetop",
        name: "Bring a pot of water to a boil",
        startMinute: startOf(step) - WATER_MINUTES,
        durationMinutes: WATER_MINUTES,
        doneTest: "The water is at a rolling boil",
        nudge: "Fill a big pot with water, cover it and bring it to a boil.",
        tip: "",
        handsOn: false,
        uses: "burner",
        adds: [],
        after: [],
        dish: step.dish || "",
      };
      steps.push(added);
      pots.push(added);
      taken.add(id);
      step.after = [...new Set([...(step.after || []), id])];
      step.nudge = withoutTheBoil(step);
    });

  // Noodles and pasta are cooked last, so they don't sit in the bowl going soft while the
  // rest catches up: they finish as the last step (plating, assembling) begins. Skipped when
  // another step is waiting on them.
  const last = byStart().pop();
  steps
    .filter((step) => step !== last && cooksInWater(step))
    .forEach((step) => {
      // Only a step that handles the noodles (draining, tossing them in sauce) really waits on
      // them. A broth "after" the noodles is the model's mistake: that wait is dropped.
      const dependents = steps.filter(
        (other) => other !== last && (other.after || []).includes(step.id),
      );
      const waiting = dependents.some(
        (other) =>
          /\b(drain|rinse|strain|toss)\b/i.test(String(other.name || "")) ||
          (other.adds || []).some((add) => IN_WATER.test(add)),
      );
      const gap = startOf(last) - (startOf(step) + num(step.durationMinutes));
      if (waiting || gap <= 5) return;
      dependents.forEach((other) => {
        other.after = other.after.filter((id) => id !== step.id);
      });
      steps
        .filter(
          (other) =>
            other === step ||
            (isWaterStep(other) &&
              ((step.after || []).includes(other.id) ||
                (startOf(other) + num(other.durationMinutes) <=
                  startOf(step) + 1 &&
                  startOf(step) -
                    (startOf(other) + num(other.durationMinutes)) <=
                    5))),
        )
        .forEach((other) => {
          other.startMinute = startOf(other) + gap;
        });
      // A rinse the model left in the middle stays with the noodles, between the boil and the bowls.
      const rinses = steps.filter(
        (other) =>
          other !== step &&
          other !== last &&
          startOf(other) < startOf(step) &&
          /\b(drain|rinse|strain)\b/i.test(`${other.name} ${other.nudge}`),
      );
      if (rinses.length) {
        const extra = rinses.reduce(
          (sum, other) => sum + num(other.durationMinutes),
          0,
        );
        const plateAt = startOf(last);
        steps.forEach((other) => {
          if (other === step || rinses.includes(other) || isWaterStep(other))
            return;
          if (startOf(other) >= plateAt)
            other.startMinute = startOf(other) + extra;
        });
        let cursor = startOf(step) + num(step.durationMinutes);
        rinses
          .sort((a, b) => startOf(a) - startOf(b))
          .forEach((other) => {
            other.startMinute = cursor;
            cursor += num(other.durationMinutes);
          });
      }
    });
  // Moving the noodles can leave the first minutes empty; the plan starts with its first step.
  const opening = steps.length ? Math.min(...steps.map(startOf)) : 0;
  steps.forEach((step) => {
    step.startMinute = startOf(step) - opening;
  });
  return { ...raw, steps };
}

// Checks a plan against the kitchen and the clock: what code can verify and the model gets
// wrong. Returns plain sentences, empty when the schedule holds. Takes the model's raw plan.
function checkSchedule(raw, kitchenInput, source) {
  const chart = normalizeChart(raw, { keepBrokenAfter: true });
  const problems = checkTiming(raw, kitchenInput);
  const steps = chart.steps;
  // One pot of water per pasta: a second, identical pot was once in the plan and in cook mode.
  // A pot nothing waits on, next to the pot the pasta uses, is that extra pot. (A pot for
  // potatoes or eggs has its own step waiting on it.)
  const pots = steps.filter(isWaterStep);
  const waitedOn = (pot) => steps.some((step) => step.after.includes(pot.id));
  const idle = pots.filter((pot) => !waitedOn(pot));
  if (steps.some(cooksInWater) && idle.length && idle.length < pots.length) {
    problems.push(
      `${idle.map((pot) => `"${pot.name}"`).join(" and ")} boil${idle.length === 1 ? "s" : ""} water that no step uses; the pasta already has its pot. Remove the extra pot of water.`,
    );
  }
  // A menu planned as a few big lumps can't be cooked from: each dish needs its prep, its
  // cooking and its serving as steps of their own.
  // Work on earlier days counts: rolls shaped the night before are baked in one step.
  const cookedDishes = chart.dishes.filter((dish) =>
    steps.some((s) => s.dish === dish.id),
  );
  const ahead = (dish) => prepFor(chart, dish).length;
  const done = steps.length + cookedDishes.reduce((t, d) => t + ahead(d), 0);
  if (cookedDishes.length >= 2 && done < cookedDishes.length * 2) {
    const thin = cookedDishes
      .filter(
        (dish) =>
          steps.filter((s) => s.dish === dish.id).length + ahead(dish) < 3,
      )
      .map((dish) => dish.name);
    problems.push(
      `${steps.length} steps is too few for ${cookedDishes.length} dishes. Break ${thin.join(", ")} into the steps a cook does: the prep (peeling, trimming, seasoning), the cooking, a rest for a roast, and plating or carving, each its own step. Never put two dishes in one step.`,
    );
  }

  // A dish of the menu with nothing to do on the day, and none on an earlier day, was folded
  // into another one ("Bake the stuffing and casserole") or forgotten.
  if (chart.dishes.length >= 2 && cookedDishes.length >= 1) {
    chart.dishes
      .filter(
        (dish) =>
          !steps.some((s) => s.dish === dish.id) &&
          !prepFor(chart, dish).length,
      )
      .forEach((dish) =>
        problems.push(
          `${dish.name} has no steps on the day. Give it its own steps with its dish, or its work on an earlier day in prep.`,
        ),
      );
  }

  // In a menu, cooking belongs to a dish: "Bake the stuffing and the casserole" as one step
  // can't be timed, held or checked off dish by dish. Two dishes in the oven at once are two
  // steps that run together.
  if (cookedDishes.length >= 2) {
    mergedSteps(chart).forEach((step) =>
      problems.push(
        `"${step.name}" cooks for no dish. Give it the dish it cooks, or split it into one step per dish; steps for two dishes can run at the same time.`,
      ),
    );
  }

  problems.push(...ingredientProblems(chart), ...groupProblems(chart, source));
  return [...new Set(problems)].slice(0, 8);
}

// The earlier-day prep that belongs to a dish, by the words of its name ("Assemble the
// breakfast casserole" for the breakfast casserole). Shopping and thaws don't count.
const DISH_WORD_SKIP = new Set([
  "with",
  "baked",
  "oven",
  "from",
  "made",
  "fresh",
  "style",
  "homemade",
  "roasted",
]);
const longWords = (text) =>
  String(text)
    .toLowerCase()
    .match(/[a-z]{4,}/g) || [];
function prepFor(chart, dish) {
  const keys = longWords(dish.name).filter((w) => !DISH_WORD_SKIP.has(w));
  return chart.prep.filter((item) => {
    if (item.kind === "shop" || item.kind === "thaw") return false;
    const text = longWords(`${item.name} ${item.detail}`);
    return keys.some((word) => text.includes(word));
  });
}

// Cooking steps in a menu that belong to no dish (the oven heats and a pot of water aside).
function mergedSteps(raw) {
  const chart = normalizeChart(raw, { keepBrokenAfter: true });
  if (chart.dishes.length < 2) return [];
  return chart.steps.filter(
    (step) =>
      !step.dish &&
      !["hands", "none"].includes(step.uses) &&
      !isPreheat(step) &&
      !isWaterStep(step),
  );
}

// The schedule rules alone: order, the oven, burners and gear, one cook's hands, food left
// waiting, and prep on the day. A solved plan must always pass these.
function checkTiming(raw, kitchenInput) {
  const chart = normalizeChart(raw, { keepBrokenAfter: true });
  const kitchen = normalizeKitchen(kitchenInput) || DEFAULT_KITCHEN;
  const has = (id) => kitchen.items.includes(id);
  const steps = chart.steps;
  const problems = [];
  const byId = new Map(steps.map((s) => [s.id, s]));
  const end = (s) => s.startMinute + s.durationMinutes;

  // Order: a step can't start before the steps it waits on are done.
  steps.forEach((step) => {
    step.after.forEach((id) => {
      const before = byId.get(id);
      if (before && end(before) > step.startMinute + 1) {
        problems.push(
          `"${step.name}" starts at minute ${step.startMinute} but waits on "${before.name}", which runs until minute ${end(before)}.`,
        );
      }
    });
  });

  // Ovens: dishes can share an oven only at the same temperature.
  const ovens = has("oven") ? (has("second-oven") ? 2 : 1) : 0;
  const ovenSteps = steps.filter((s) => s.uses === "oven");
  if (ovenSteps.length && !ovens) {
    problems.push(
      `The kitchen has no oven, but ${stepList(ovenSteps)} use one.`,
    );
  } else {
    // A dish with no stated temperature is assumed to fit whatever else is in there.
    const temps = (live) =>
      new Set(live.map((s) => s.ovenF).filter(Boolean)).size || 1;
    overlaps(ovenSteps, ovens, temps).forEach((o) =>
      problems.push(
        `From ${spanText(o.from, o.to)} the oven is needed at different temperatures: ${stepList(o.live)}. The kitchen has ${ovens} oven${ovens === 1 ? "" : "s"}.`,
      ),
    );
    // One oven can't jump from 300 F to 425 F the minute a roast comes out.
    if (ovens === 1) {
      const heated = ovenSteps
        .filter((s) => s.ovenF)
        .sort((a, b) => a.startMinute - b.startMinute);
      heated.slice(1).forEach((next, i) => {
        const before = heated[i];
        if (
          !isPreheat(next) &&
          next.ovenF - before.ovenF >= 50 &&
          next.startMinute - end(before) < 10
        ) {
          problems.push(
            `The oven goes from ${before.ovenF} F ("${before.name}") to ${next.ovenF} F ("${next.name}") at minute ${next.startMinute} with no time to heat up. Leave about 10 minutes to preheat, or keep the first dish warm while it heats.`,
          );
        }
      });
    }
    overlaps(ovenSteps, ovens * 3).forEach((o) =>
      problems.push(
        `From ${spanText(o.from, o.to)} too many dishes are in the oven at once: ${stepList(o.live)}.`,
      ),
    );
  }

  // Burners.
  const burnerSteps = steps.filter((s) => s.uses === "burner");
  if (burnerSteps.length && !has("stovetop")) {
    problems.push(
      `The kitchen has no stovetop, but ${stepList(burnerSteps)} use a burner.`,
    );
  } else {
    overlaps(burnerSteps, kitchen.burners).forEach((o) =>
      problems.push(
        `From ${spanText(o.from, o.to)} ${o.live.length} steps need a burner at once (${stepList(o.live)}), but the stove has ${kitchen.burners}.`,
      ),
    );
  }

  // Other gear: it has to be in the kitchen, and one-at-a-time gear runs one step at a time.
  const gear = [...new Set(steps.map((s) => s.uses))].filter(
    (id) => !["oven", "burner", "hands", "none"].includes(id),
  );
  gear.forEach((id) => {
    const using = steps.filter((s) => s.uses === id);
    const label = (
      KITCHEN.find((item) => item.id === id) || { label: id }
    ).label.toLowerCase();
    if (!has(id)) {
      problems.push(
        `The kitchen has no ${label}, but ${stepList(using)} use one.`,
      );
    } else if (SINGLE_USE.includes(id)) {
      overlaps(using, 1).forEach((o) =>
        problems.push(
          `From ${spanText(o.from, o.to)} the ${label} is needed for two things at once: ${stepList(o.live)}.`,
        ),
      );
    }
  });

  // One cook has two hands: their hands-on steps can't overlap by more than a few minutes.
  const hands = steps.filter(usesHands);
  overlaps(hands, 1).forEach((o) => {
    if (o.to - o.from > 5) {
      problems.push(
        `From ${spanText(o.from, o.to)} one cook has two hands-on steps at once: ${stepList(o.live)}.`,
      );
    }
  });

  // Two stages of one food run back to back: boiled potatoes don't sit 45 minutes before
  // they're mashed, unless the step says how they hold.
  const heats = (s) =>
    !["hands", "none", "sous-vide"].includes(s.uses) && !isPreheat(s);
  steps.forEach((step) => {
    step.after.forEach((id) => {
      const before = byId.get(id);
      if (!before || !heats(before) || step.uses === "none") return;
      if (before.dish !== step.dish) return;
      const gap = step.startMinute - end(before);
      if (gap > allowedWait(before, 20, STAGE_HELD)) {
        problems.push(
          `"${before.name}" ends at minute ${end(before)} but "${step.name}" doesn't pick it up until minute ${step.startMinute}, so it sits ${gap} minutes going cold. Run them back to back, or say how it holds and set its holdMinutes.`,
        );
      }
    });
  });

  // Dishes finish together: cooked food that nothing else waits on shouldn't be done long
  // before the meal unless its tip says how to hold it.
  const finish = Math.max(0, ...steps.map(end));
  // A course served early (snacks before dinner) is measured against its own time.
  const servedAt = (step) => {
    const dish = chart.dishes.find((d) => d.id === step.dish);
    return dish && dish.before ? finish - dish.before : finish;
  };
  steps.forEach((step) => {
    const cooked =
      !["hands", "none", "sous-vide"].includes(step.uses) && !isPreheat(step);
    // Only a later step of its own dish picks food up; plating the whole meal doesn't keep
    // the fries hot.
    const waitedOn = steps.some(
      (other) => other.after.includes(step.id) && other.dish === step.dish,
    );
    const due = servedAt(step);
    if (
      cooked &&
      !waitedOn &&
      due - end(step) > allowedWait(step, 30, SERVE_HELD)
    ) {
      problems.push(
        `"${step.name}" is done at minute ${end(step)}, ${due - end(step)} minutes before it is served at minute ${due}, and nothing keeps it warm. Move it later, or say how to hold it and set its holdMinutes.`,
      );
    }
    if (end(step) > due + 1 && due < finish) {
      problems.push(
        `"${step.name}" runs until minute ${end(step)}, after its course is served at minute ${due}.`,
      );
    }
  });

  // Work on the meal's own day happens before cooking starts, or it's a step.
  const serve = parseClock(raw && raw.serveAt);
  if (serve) {
    const [h, m] = serve.split(":").map(Number);
    const startsAt = h * 60 + m - finish;
    chart.prep
      .filter(
        (item) => item.daysBefore === 0 && item.time && item.kind !== "shop",
      )
      .forEach((item) => {
        const [ph, pm] = item.time.split(":").map(Number);
        if (startsAt >= 0 && ph * 60 + pm > startsAt) {
          problems.push(
            `"${item.name}" is set for ${item.time} on the day, but cooking starts at minute 0 (${String(Math.floor(startsAt / 60)).padStart(2, "0")}:${String(startsAt % 60).padStart(2, "0")}). Make it a step on the chart instead.`,
          );
        }
      });
  }

  return [...new Set(problems)];
}

// How long cooked food sits, in total, between coming off the heat and the next step that
// handles it (or its course being served). A measure for the evals, not a rule.
function foodWaitMinutes(raw) {
  const chart = normalizeChart(raw, { keepBrokenAfter: true });
  const steps = chart.steps;
  const end = (s) => s.startMinute + s.durationMinutes;
  const finish = Math.max(0, ...steps.map(end));
  let total = 0;
  steps.forEach((step) => {
    if (["hands", "none", "sous-vide"].includes(step.uses) || isPreheat(step))
      return;
    const next = steps.filter(
      (other) =>
        other.after.includes(step.id) &&
        other.uses !== "none" &&
        other.dish === step.dish,
    );
    const dish = chart.dishes.find((d) => d.id === step.dish);
    const due = next.length
      ? Math.min(...next.map((other) => other.startMinute))
      : dish && dish.before
        ? finish - dish.before
        : finish;
    total += Math.max(0, due - end(step));
  });
  return total;
}

// The product an ingredient line is about: the longest product name inside it ("1 tbsp
// reduced sodium soy sauce" is the reduced sodium soy sauce; "limes" on the list is the lime
// in "juice of 1 lime"), else the product that matches the line's short name.
function productOf(line, products) {
  const text = String(line).toLowerCase();
  const inside = (name) => {
    const lower = String(name || "").toLowerCase();
    return Boolean(
      lower &&
      (text.includes(lower) ||
        (lower.endsWith("s") && text.includes(lower.slice(0, -1)))),
    );
  };
  const named = products
    .filter((product) => inside(product.name))
    .sort((a, b) => b.name.length - a.name.length)[0];
  if (named) return named;
  const short = shortIngredient(line).toLowerCase();
  return (
    products.find((product) => {
      const name = String(product.name || "").toLowerCase();
      return name && short && (name.includes(short) || short.includes(name));
    }) || null
  );
}

// What goes in, checked against the ingredient list. One step adding the same thing twice
// (1 tbsp and 2 tbsp of soy sauce) is two parts of the recipe merged into one step, so the
// glaze never gets made on its own. A product no step adds is one the cook is never told to
// put in (the egg in the meatballs). Work before the day (a dry brine) counts as using it.
// The recipe's own ingredient groups, from the text recipe-page.js writes: a heading line
// ("For the Gochujang Glaze:") over "- " lines, between "Ingredients" and the steps.
function recipeGroups(text) {
  const lines = String(text || "").split("\n");
  const start = lines.findIndex((line) =>
    /^\s*ingredients\s*:?\s*$/i.test(line),
  );
  if (start < 0) return [];
  const groups = [];
  for (const raw of lines.slice(start + 1)) {
    const line = raw.trim();
    if (/^(instructions|directions|steps|method)\s*:?$/i.test(line)) break;
    if (/^[^-].*:$/.test(line) && line.length < 80) {
      groups.push({ name: line.replace(/:$/, ""), lines: [] });
    } else if (/^- /.test(line) && groups.length) {
      groups[groups.length - 1].lines.push(line.slice(2));
    }
  }
  return groups.filter((group) => group.lines.length);
}

// An ingredient the recipe puts in two of its groups (soy sauce in the glaze and in the
// meatballs) has to go in at two steps. A plan that adds it once has merged the parts, even
// when it added the amounts up so no step lists it twice.
function groupProblems(chart, source) {
  const groups = recipeGroups(source);
  if (groups.length < 2 || !(chart.products || []).length) return [];
  const partsOf = new Map();
  groups.forEach((group) =>
    group.lines.forEach((line) => {
      const product = productOf(line, chart.products);
      if (!product) return;
      const parts = partsOf.get(product) || [];
      if (!parts.some((part) => part.group === group))
        parts.push({ group, line });
      partsOf.set(product, parts);
    }),
  );
  const problems = [];
  partsOf.forEach((parts, product) => {
    if (parts.length < 2) return;
    const steps = chart.steps.filter((step) =>
      step.adds.some((line) => productOf(line, chart.products) === product),
    );
    if (steps.length >= parts.length) return;
    problems.push(
      `The recipe uses ${product.name} in ${parts.length} parts (${parts.map((part) => `${part.group.name}: ${part.line}`).join("; ")}), but the plan adds it at ${steps.length === 1 ? "one step" : `${steps.length} steps`}. Make each part at its own step and add ${product.name} at each with that part's amount.`,
    );
  });
  return problems;
}

function ingredientProblems(chart) {
  const products = chart.products || [];
  if (!products.length) return [];
  const problems = [];
  const used = new Set();
  chart.steps.forEach((step) => {
    const seen = new Map();
    step.adds.forEach((line) => {
      const product = productOf(line, products);
      if (!product) return;
      used.add(product);
      seen.set(product, [...(seen.get(product) || []), line]);
    });
    seen.forEach((lines, product) => {
      if (lines.length < 2) return;
      problems.push(
        `"${step.name}" adds ${product.name} ${lines.length} times (${lines.join("; ")}): those are separate parts of the recipe in one step. Give each part its own step with its own adds, and keep the amounts apart.`,
      );
    });
  });
  // Missing is judged loosely, by the product's main word anywhere the cook reads: "the cream"
  // in a prep note is the heavy cream, "prime rib" is the bone-in prime rib roast.
  const words = [
    ...chart.steps.flatMap((step) => [step.name, step.nudge, ...step.adds]),
    ...(chart.prep || []).flatMap((item) => [item.name, item.detail]),
  ]
    .join(" ")
    .toLowerCase();
  const mentioned = (product) => {
    const names = String(product.name || "")
      .toLowerCase()
      .replace(/\(.*?\)/g, "")
      .split(/[^a-z]+/)
      .filter((word) => word.length > 2);
    const main = names[names.length - 1];
    if (!main) return true;
    const stem = main.length > 3 ? main.replace(/s$/, "") : main;
    return new RegExp(`\\b${stem}`).test(words);
  };
  const missing = products.filter(
    (product) => !used.has(product) && !mentioned(product),
  );
  if (missing.length) {
    problems.push(
      `No step adds ${missing.map((product) => product.name).join(", ")}. Put each in the adds of the step where it goes in.`,
    );
  }
  return problems;
}

// Whether the words give a clock time, not just a day.
function saysTime(text) {
  return TIME_WORDS.test(String(text || ""));
}

// The calendar day the words mean, worked out from now ("2026-12-04T22:30"), not left to
// the model: today/tonight, tomorrow, or the next weekday by name ("next" skips today).
function resolveDay(text, nowText) {
  const words = String(text || "").toLowerCase();
  const now = parseMealAt(nowText);
  if (!now) return null;
  const [y, m, d] = now.slice(0, 10).split("-").map(Number);
  const base = new Date(Date.UTC(y, m - 1, d));
  let ahead = null;
  if (/\b(today|tonight|this (morning|afternoon|evening))\b/.test(words)) {
    ahead = 0;
  } else if (/\btomorrow\b/.test(words)) {
    ahead = 1;
  } else {
    const match = words.match(
      /\b(next |this )?(sun|mon|tues?|wed(nes)?|thu(rs)?|fri|sat(ur)?)(day)?\b(?!-)/,
    );
    if (match) {
      const target = DAY_INDEX[match[2].slice(0, 3)];
      ahead = (target - base.getUTCDay() + 7) % 7;
      if (ahead === 0 && match[1] === "next ") ahead = 7;
    }
  }
  if (ahead === null) return null;
  base.setUTCDate(base.getUTCDate() + ahead);
  return base.toISOString().slice(0, 10);
}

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
      // Checked off by the cook (the brine is in), saved with the plan like a product's have.
      done: item.done === true,
    });
  });
  return prep.sort(
    (a, b) =>
      b.daysBefore - a.daysBefore ||
      String(a.time || "").localeCompare(String(b.time || "")),
  );
}

// Notes talk to the cook, not about them: "The cook should check the butter is soft" is
// "Check the butter is soft", and "the cook's pan" is "your pan".
function toTheCook(line) {
  const said = line
    .replace(
      /^(?:the )?cooks? (?:should|needs? to|must|will need to|may want to|has to|have to) /i,
      "",
    )
    .replace(/\bthe cook's\b/gi, "your")
    .replace(
      /\bthe cook (has|is|was|does|wants|needs|likes|prefers|owns|uses)\b/gi,
      (_, verb) =>
        `you ${{ has: "have", is: "are", was: "were", does: "do" }[verb.toLowerCase()] || verb.toLowerCase().replace(/s$/, "")}`,
    )
    .replace(
      /\bthe cook (?:should|needs to|must|will need to)\b/gi,
      "you should",
    )
    .replace(/\bthe cook\b/gi, "you");
  return said.charAt(0).toUpperCase() + said.slice(1);
}

// "Check that you have bread" repeats the ingredient list right below it; it isn't a guess.
// A tool ("Make sure you have a thermometer") isn't on that list, so it stays.
const HAVE_IT =
  /^(?:check|make sure|confirm)(?: that)? you(?:'ve| have| got| bought)\b/i;

function asksForIngredient(line, products) {
  if (!HAVE_IT.test(line)) return false;
  const said = line.toLowerCase();
  return products.some(
    (product) => product.name && said.includes(product.name.toLowerCase()),
  );
}

function normalizeNotes(raw, max) {
  const list = Array.isArray(raw) ? raw : [];
  return list
    .map((line) => cleanLine(line, 200))
    .filter(Boolean)
    .map(toTheCook)
    .slice(0, max);
}

const ATTENDED_USES = ["burner", "griddle", "grill"];
const DEFAULT_LANES = {
  oven: "Oven",
  burner: "Stove",
  hands: "Hands",
  none: "Waiting",
};

function holdOf(value) {
  if (value === null || value === undefined || value === "") return null;
  const minutes = Math.round(Number(value));
  return Number.isFinite(minutes) ? Math.max(0, Math.min(240, minutes)) : null;
}

// How long a step's food may wait, in checkTiming and the solver alike: its holdMinutes plus a
// few minutes for plating when the model gave one; otherwise the default, or no limit when its
// words say how it holds.
const HOLD_GRACE = 10;
function allowedWait(step, fallback, heldWords) {
  if (step.holdMinutes !== null && step.holdMinutes !== undefined)
    return step.holdMinutes + HOLD_GRACE;
  return heldWords.test(`${step.tip} ${step.nudge}`) ? Infinity : fallback;
}
const STAGE_HELD =
  /warm|hot|hold|cover|lid|low oven|200 F|cool|chill|room temp/i;
const SERVE_HELD =
  /warm|hot|hold|rest|cover|tent|foil|low oven|200 F|cool|chill|room temp/i;
const usesHands = (step) => step.uses === "hands" || step.attended === true;

function normalizeChart(raw, options = {}) {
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
      // A step with no lane gets one that says what it uses, so reading the chart again
      // (the solver, a saved plan) never turns a rest into the cook's work.
      lane:
        cleanLine(step.lane, 24) || DEFAULT_LANES[stepUses(step)] || "Hands",
      // The page writes its own full stop after a name or a done test ("Done when it's
      // thick."), so one already there ("Mash half the beans.") would show twice.
      name: cleanLine(step.name, 80).replace(/\.+$/, "") || "Step",
      startMinute,
      durationMinutes,
      doneTest:
        cleanLine(step.doneTest, 120).replace(/\.+$/, "") ||
        "You say it is done",
      nudge:
        cleanLine(step.nudge, 180) ||
        cleanLine(step.name, 80) ||
        "Start this step.",
      tip: cleanLine(step.tip, 180),
      adds: (Array.isArray(step.adds) ? step.adds : [])
        .map((item) => cleanLine(item, 80))
        .filter(Boolean)
        .slice(0, 12),
      handsOn: step.handsOn !== false,
      uses: stepUses(step),
      // A stove, griddle or grill step the cook stands at: it takes their hands too.
      attended:
        step.attended === true && ATTENDED_USES.includes(stepUses(step)),
      // How long its food can wait once done; null when the model didn't say.
      holdMinutes: holdOf(step.holdMinutes),
      ovenF: stepUses(step) === "oven" ? stepOvenF(step) : null,
      cues: normalizeCues(step.cues, durationMinutes),
      after: (Array.isArray(step.after) ? step.after : [])
        .map((other) => slug(other, ""))
        .filter(Boolean)
        .slice(0, 4),
      dish: slug(step.dish, ""),
    });
  });
  steps.splice(MAX_STEPS);
  const dishes = normalizeDishes(raw && raw.dishes, steps);
  const products = normalizeProducts(raw && raw.products);
  fillAmounts(steps, products);

  const servings = Math.max(
    1,
    Math.min(40, Math.round(Number(raw && raw.servings) || 0) || 2),
  );

  // "after" only keeps steps that exist and finish by the time this one starts: a link the
  // schedule contradicts (batter "after" a chili that simmers past it) would stall the cook.
  steps.forEach((step) => {
    step.after = step.after.filter((id) =>
      options.keepBrokenAfter
        ? steps.some((other) => other.id === id && other !== step)
        : steps.some(
            (other) =>
              other.id === id &&
              other !== step &&
              other.startMinute + other.durationMinutes <= step.startMinute + 1,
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
      // A day the person named without a time, to prefill the question.
      day:
        !mealAt &&
        /^\d{4}-\d{2}-\d{2}$/.test(String(raw && raw.ask && raw.ask.day))
          ? raw.ask.day
          : null,
    },
    diet: cleanLine(raw && raw.diet, 300),
    servings,
    products,
    prep: normalizePrep(raw && raw.prep),
    dietNotes: normalizeNotes(raw && raw.dietNotes, 6),
    assumptions: normalizeNotes(raw && raw.assumptions, 6).filter(
      (line) => !asksForIngredient(line, products),
    ),
    dishes,
    steps,
    source,
    scale: normalizeScale(raw && raw.scale),
  };
}

// A plan from a book keeps the book's yield and amounts (book.js scales from them, so scaling
// twice never compounds). null for a plan with no book.
function normalizeScale(raw) {
  if (!raw || typeof raw !== "object") return null;
  const book = Math.round(Number(raw.bookServings) || 0);
  if (book < 1 || book > 200) return null;
  const amounts = (Array.isArray(raw.amounts) ? raw.amounts : [])
    .slice(0, 30)
    .map((item) => String(item || "").slice(0, 40));
  const adds = {};
  if (raw.adds && typeof raw.adds === "object") {
    Object.entries(raw.adds)
      .slice(0, 60)
      .forEach(([id, list]) => {
        if (Array.isArray(list))
          adds[String(id).slice(0, 40)] = list
            .slice(0, 12)
            .map((item) => String(item || "").slice(0, 80));
      });
  }
  const factor = Number(raw.factor);
  return {
    bookServings: book,
    // false when the book gives no "serves" number: the yield was the model's guess, so a
    // headcount doesn't scale it (a one-loaf banana bread was doubled on a guess of 4).
    stated: raw.stated !== false,
    factor: Number.isFinite(factor) && factor > 0 && factor <= 40 ? factor : 1,
    amounts,
    adds,
  };
}

// The model sometimes lists what goes in by name only ("rice"). An ingredient that goes in at
// one step gets its amount from the ingredient list ("1 cup rice"). One split across steps
// (oil for the rice and the chicken) stays as written: the whole amount at each would be wrong.
function fillAmounts(steps, products) {
  const used = new Set();
  const matches = (add, item) => {
    const name = add.toLowerCase();
    const product = item.name.toLowerCase();
    return name.includes(product) || product.includes(name);
  };
  const usedOnce = (item) =>
    steps.filter((step) => step.adds.some((add) => matches(add, item)))
      .length === 1;
  const words = (text) =>
    String(text)
      .toLowerCase()
      .match(/[a-z]{4,}/g) || [];
  [...steps]
    .sort((a, b) => a.startMinute - b.startMinute)
    .forEach((step) => {
      step.adds = step.adds.map((add) => {
        if (
          /\d|½|¼|¾|⅓|⅔|\b(one|two|three|four|half|pinch|dash|splash|handful|sprinkle|to taste)\b/i.test(
            add,
          )
        ) {
          return add;
        }
        const product = products.find(
          (item) =>
            !used.has(item.name) &&
            item.amount &&
            matches(add, item) &&
            usedOnce(item),
        );
        if (!product) return add;
        used.add(product.name);
        const amount = product.amount.toLowerCase();
        // The amount already names the food ("one 4 lb chicken" for "whole chicken"): it
        // replaces the add. A measure word ("pinch of salt") never gets here.
        return words(add).some((word) => amount.includes(word))
          ? product.amount
          : cleanLine(`${product.amount} ${add}`, 80);
      });
    });
}

// The dishes on a menu, each with an id the steps point at. "before" is how many minutes
// ahead of the meal that dish is served (snacks with drinks); 0 is with the meal. A step
// that names no known dish (preheating, carving for the table) belongs to the whole meal.
function normalizeDishes(raw, steps) {
  const list = [];
  (Array.isArray(raw) ? raw : []).forEach((dish, index) => {
    if (!dish || typeof dish !== "object" || list.length >= 6) return;
    const id = slug(dish.id || dish.name, `dish-${index + 1}`);
    if (list.some((other) => other.id === id)) return;
    list.push({
      id,
      name: cleanLine(dish.name, 60) || "Dish",
      before: Math.max(0, Math.min(180, Math.round(Number(dish.before) || 0))),
      note: cleanLine(dish.note, 160),
      sourceUrl: cleanUrl(dish.sourceUrl),
    });
  });
  // One dish isn't a menu: its steps belong to the whole meal.
  const known = new Set(list.length > 1 ? list.map((dish) => dish.id) : []);
  steps.forEach((step) => {
    if (!known.has(step.dish)) step.dish = "";
  });
  return list.length > 1 ? list : [];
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

// How far each step can slip without making the meal late, following the steps that wait
// on it (its "after" links and the next step on the same station). Zero is the chain that
// sets dinner time. A step a course depends on is measured against that course's time.
function slackOf(chart) {
  const steps = chart.steps;
  const finish = spanMinutes(chart);
  const byStart = [...steps].sort((a, b) => b.startMinute - a.startMinute);
  const latestStart = new Map();
  const deadline = (step) => {
    const dish = (chart.dishes || []).find((d) => d.id === step.dish);
    return dish && dish.before ? finish - dish.before : finish;
  };
  const waitersOf = (step) =>
    steps.filter(
      (other) =>
        other !== step &&
        ((other.after || []).includes(step.id) ||
          (other.lane === step.lane &&
            other.startMinute >= step.startMinute + step.durationMinutes &&
            other.startMinute > step.startMinute)),
    );
  byStart.forEach((step) => {
    const waiters = waitersOf(step).filter((other) =>
      latestStart.has(other.id),
    );
    const latestEnd = Math.min(
      deadline(step),
      ...waiters.map((other) => latestStart.get(other.id)),
    );
    latestStart.set(step.id, latestEnd - step.durationMinutes);
  });
  const slack = {};
  steps.forEach((step) => {
    slack[step.id] = Math.max(0, latestStart.get(step.id) - step.startMinute);
  });
  return slack;
}

// A step running long pushes only what waits on it, and only by what its slack can't absorb.
// Returns the new chart, what moved, and how late the meal now is. No model call: it runs on
// the phone in the moment.
function replanLate(chart, nowMinute, marks) {
  const late = chart.steps.filter(
    (step) => stepStatus(step, nowMinute, marks[step.id]) === "late",
  );
  if (!late.length) return { chart, moved: [], delay: 0, late: [] };
  const start = new Map(chart.steps.map((s) => [s.id, s.startMinute]));
  const end = (s) => start.get(s.id) + s.durationMinutes;
  // A late step is now expected to end a few minutes from now.
  const expectedEnd = new Map(
    late.map((s) => [
      s.id,
      Math.max(nowMinute + 5, s.startMinute + s.durationMinutes),
    ]),
  );
  const finishOf = (s) =>
    expectedEnd.has(s.id) ? expectedEnd.get(s.id) : end(s);
  const order = [...chart.steps].sort((a, b) => a.startMinute - b.startMinute);
  for (let pass = 0; pass < 3; pass++) {
    order.forEach((step) => {
      const mark = marks[step.id];
      if (mark === "done" || mark === "running" || expectedEnd.has(step.id))
        return;
      const before = chart.steps.filter(
        (other) =>
          other !== step &&
          marks[other.id] !== "done" &&
          ((step.after || []).includes(other.id) ||
            (other.lane === step.lane &&
              other.startMinute < step.startMinute &&
              other.startMinute + other.durationMinutes <= step.startMinute)),
      );
      const ready = Math.max(start.get(step.id), ...before.map(finishOf));
      if (ready > start.get(step.id)) start.set(step.id, ready);
    });
  }
  const moved = chart.steps.filter((s) => start.get(s.id) !== s.startMinute);
  const steps = chart.steps.map((s) => ({
    ...s,
    startMinute: start.get(s.id),
  }));
  const oldEnd = spanMinutes(chart);
  const newEnd = Math.max(
    ...steps.map((s) =>
      expectedEnd.has(s.id)
        ? expectedEnd.get(s.id)
        : s.startMinute + s.durationMinutes,
    ),
  );
  return {
    chart: { ...chart, steps },
    moved,
    late,
    delay: Math.max(0, newEnd - oldEnd),
  };
}

// The kitchen at a glance: one row per oven, burner, piece of gear and cook, with the steps
// that hold it. Burners are handed out first come, first served, so two pots show as two rows.
function kitchenRows(chart) {
  const rows = [];
  const steps = [...chart.steps].sort((a, b) => a.startMinute - b.startMinute);
  const end = (s) => s.startMinute + s.durationMinutes;
  const spread = (list, label) => {
    const lines = [];
    list.forEach((step) => {
      let line = lines.find((l) =>
        l.every((other) => end(other) <= step.startMinute),
      );
      if (!line) {
        line = [];
        lines.push(line);
      }
      line.push(step);
    });
    return lines.map((line, i) => ({
      label: lines.length > 1 ? `${label} ${i + 1}` : label,
      steps: line,
    }));
  };
  // Ovens split only when two temperatures overlap; same-temperature dishes share a row.
  const ovens = [];
  steps
    .filter((s) => s.uses === "oven")
    .forEach((step) => {
      let row = ovens.find((r) =>
        r.every(
          (other) =>
            end(other) <= step.startMinute ||
            !other.ovenF ||
            !step.ovenF ||
            other.ovenF === step.ovenF,
        ),
      );
      if (!row) {
        row = [];
        ovens.push(row);
      }
      row.push(step);
    });
  ovens.forEach((row, i) =>
    rows.push({
      label: ovens.length > 1 ? `Oven ${i + 1}` : "Oven",
      steps: row,
    }),
  );
  rows.push(
    ...spread(
      steps.filter((s) => s.uses === "burner"),
      "Burner",
    ),
  );
  const gear = [...new Set(steps.map((s) => s.uses))].filter(
    (id) => !["oven", "burner", "hands", "none"].includes(id),
  );
  gear.forEach((id) => {
    const label = (KITCHEN.find((item) => item.id === id) || { label: id })
      .label;
    rows.push(
      ...spread(
        steps.filter((s) => s.uses === id),
        label,
      ),
    );
  });
  const hands = steps.filter((s) => s.uses === "hands");
  if (hands.length) rows.push({ label: "You", steps: hands });
  return rows.filter((row) => row.steps.length);
}

// The plan's dated moments as a calendar file: the work on earlier days, when to start
// cooking, and the meal. Floating local times, so 6 PM stays 6 PM on whatever phone opens it.
function calendarFile(chart, stamp) {
  const meal = mealDate(chart);
  if (!meal) return null;
  const pad = (n) => String(n).padStart(2, "0");
  const at = (date) =>
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}T${pad(date.getHours())}${pad(date.getMinutes())}00`;
  const text = (value) =>
    String(value || "")
      .replace(/\\/g, "\\\\")
      .replace(/([,;])/g, "\\$1")
      .replace(/\n/g, "\\n");
  const events = [];
  const add = (title, from, minutes, detail) =>
    events.push({
      title,
      from,
      to: new Date(from.getTime() + minutes * 60000),
      detail,
    });
  chart.prep
    .filter((item) => item.kind !== "shop")
    .forEach((item) => add(item.name, prepAt(chart, item), 15, item.detail));
  const start = new Date(meal.getTime() - spanMinutes(chart) * 60000);
  const first = [...chart.steps].sort(
    (a, b) => a.startMinute - b.startMinute,
  )[0];
  add(
    `Start cooking: ${chart.title}`,
    start,
    15,
    first ? `First: ${first.nudge} Open chomptron and tap Start cooking.` : "",
  );
  add(chart.title, meal, 60, chart.summary);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//chomptron//plan//EN",
    "CALSCALE:GREGORIAN",
  ];
  events.forEach((event, i) => {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${slug(chart.title, "plan")}-${at(meal)}-${i}@chomptron.com`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${at(event.from)}`,
      `DTEND:${at(event.to)}`,
      `SUMMARY:${text(event.title)}`,
    );
    if (event.detail) lines.push(`DESCRIPTION:${text(event.detail)}`);
    lines.push(
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      `DESCRIPTION:${text(event.title)}`,
      "TRIGGER:-PT10M",
      "END:VALARM",
      "END:VEVENT",
    );
  });
  lines.push("END:VCALENDAR");
  // Calendar lines fold at 75 characters, the rest continuing after a space.
  const fold = (line) => {
    const parts = [];
    for (let i = 0; i < line.length; i += i ? 74 : 75) {
      parts.push(line.slice(i, i + (i ? 74 : 75)));
    }
    return parts.join("\r\n ");
  };
  return lines.map(fold).join("\r\n");
}

// After the cook: planned against what happened, from the minutes each step was started and
// marked done. Steps off by 5 minutes or more are worth saying; so is where the meal landed.
function reviewOf(chart, log) {
  const rows = [];
  chart.steps.forEach((step) => {
    const entry = log && log[step.id];
    if (!entry || !Number.isFinite(entry.done)) return;
    const began = Number.isFinite(entry.start) ? entry.start : step.startMinute;
    const took = Math.max(0, Math.round(entry.done - began));
    rows.push({
      step,
      planned: step.durationMinutes,
      took,
      off: took - step.durationMinutes,
    });
  });
  const finishes = chart.steps
    .map((step) => log && log[step.id] && log[step.id].done)
    .filter(Number.isFinite);
  const late = finishes.length
    ? Math.round(Math.max(...finishes) - spanMinutes(chart))
    : null;
  const notable = rows
    .filter((row) => Math.abs(row.off) >= 5)
    .sort((a, b) => Math.abs(b.off) - Math.abs(a.off));
  // What to tell the next plan about this kitchen: gear that ran long or short.
  const byUse = {};
  rows.forEach((row) => {
    if (row.planned < 10 || ["hands", "none"].includes(row.step.uses)) return;
    const entry = (byUse[row.step.uses] = byUse[row.step.uses] || {
      planned: 0,
      took: 0,
    });
    entry.planned += row.planned;
    entry.took += row.took;
  });
  const lessons = Object.entries(byUse)
    .map(([uses, t]) => ({ uses, ratio: t.took / t.planned }))
    .filter((l) => Math.abs(l.ratio - 1) >= 0.15)
    .map((l) => ({
      uses: l.uses,
      percent: Math.round((l.ratio - 1) * 100),
    }));
  return { rows, notable, late, lessons };
}

// The food's path through a plan, the way a recipe flowchart draws it. A step's food goes on
// to the steps that list it in after. Every dead end of a dish (the gravy, the potatoes) joins
// that dish's last step on the plate, and that last step is where the dish leaves the kitchen.
function flowOf(chart) {
  const steps = Array.isArray(chart && chart.steps) ? chart.steps : [];
  const menuDishes = Array.isArray(chart && chart.dishes) ? chart.dishes : [];
  const ids = new Set(steps.map((step) => step.id));
  const edges = [];
  steps.forEach((step) =>
    (step.after || []).forEach((id) => {
      if (ids.has(id) && id !== step.id) {
        edges.push({ from: id, to: step.id, join: false });
      }
    }),
  );
  const goesOn = new Set(edges.map((edge) => edge.from));
  // A step with no dish whose neighbors, before and after it, all belong to one dish (carving
  // the rib) is that dish's. One between two dishes (the oven heated for the potatoes once the
  // rib is out) stays shared.
  const byId = new Map(steps.map((step) => [step.id, step]));
  const next = (step) =>
    edges.filter((e) => e.from === step.id).map((e) => byId.get(e.to));
  const prev = (step) =>
    edges.filter((e) => e.to === step.id).map((e) => byId.get(e.from));
  const dishOf = (step, seen = new Set()) => {
    if (step.dish || seen.has(step.id)) return step.dish || "";
    seen.add(step.id);
    const around = new Set(
      [...prev(step), ...next(step)]
        .map((other) => dishOf(other, seen))
        .filter(Boolean),
    );
    return around.size === 1 ? [...around][0] : "";
  };
  const end = (step) => step.startMinute + step.durationMinutes;
  const menu = menuDishes.length > 1;
  const ends = new Map();
  steps.forEach((step) => {
    if (goesOn.has(step.id)) return;
    const key = dishOf(step);
    // On a menu, a step shared by every dish (an oven preheat) isn't any one dish's exit.
    if (menu && !key) return;
    if (!ends.has(key)) ends.set(key, []);
    ends.get(key).push(step);
  });
  const exits = {};
  ends.forEach((group, key) => {
    const last = group.reduce((best, step) =>
      end(step) > end(best) ||
      (end(step) === end(best) && step.startMinute > best.startMinute)
        ? step
        : best,
    );
    const dish = menuDishes.find((item) => item.id === key);
    exits[last.id] = dish ? dish.name : chart.title || "Dinner";
    group.forEach((step) => {
      if (step !== last) edges.push({ from: step.id, to: last.id, join: true });
    });
  });
  const dishes = {};
  steps.forEach((step) => {
    const dish = dishOf(step);
    if (dish) dishes[step.id] = dish;
  });
  return { edges, exits, dishes };
}

// "2 tbsp olive oil" -> "olive oil", "one 4 lb chicken" -> "chicken": the name, for a line
// that says what goes into a step without the measuring.
const MEASURE =
  /^(?:to taste|one|two|three|four|six|a|an|about|cups?|tablespoons?|teaspoons?|tbsps?|tbs|tsps?|pounds?|lbs?|ounces?|oz|grams?|g|kg|ml|cloves?|sprigs?|packages?|packs?|cans?|box(?:es)?|bunch(?:es)?|heads?|slices?|pinch(?:es)?|dash(?:es)?|large|medium|small|whole|of|fresh|freshly|finely|roughly|thinly|sliced|diced|minced|chopped|grated|peeled|deveined|trimmed|halved|cubed|shredded|crushed|softened|melted|rinsed|drained|and)(?:\s+|\s*,\s*|$)/i;
function shortIngredient(line) {
  const full = String(line || "").trim();
  let text = full.replace(/\(.*?\)|\(.*$/g, "").trim();
  // The measure comes off before the comma split: "0.5 lb, peeled and deveined shrimp" puts
  // the food after the comma, and splitting first would leave "lb".
  for (let i = 0; i < 12; i++) {
    // A leading number is a measure, unless it's part of the name ("93% lean ground turkey").
    const next = text
      .replace(/^(?![\d.]+\s*%)[\d\s½¼¾⅓⅔⅛.\/–-]+/, "")
      .replace(MEASURE, "")
      .replace(/^[,\s]+/, "");
    if (next === text) break;
    text = next;
  }
  text = text.split(",")[0].trim();
  // "juice of 2 limes" -> "lime juice"
  const squeezed = text.match(
    /^(juice|zest) of (?:[\d½¼¾.\s-]+|an? |one |two )?(.+?)s?$/i,
  );
  if (squeezed) return `${squeezed[2]} ${squeezed[1].toLowerCase()}`;
  return text || full;
}

// A five-hour cook drawn to scale is mostly one roast sitting in the oven, and the last hour
// (the sear, the jus, the carving) shrinks to slivers. Long stretches where nobody's hands are
// busy and nothing starts, ends or needs a check are folded to a short break, so the busy
// parts get the width. at(minute) is where a minute sits across the chart, 0 to 1.
const FOLD_MIN = 45;
const FOLD_KEEP = 10;
const FOLD_PAD = 5;
function timeScale(chart) {
  const span = Math.max(spanMinutes(chart), 1);
  const busy = [];
  chart.steps.forEach((step) => {
    const from = Number(step.startMinute) || 0;
    const to = from + (Number(step.durationMinutes) || 0);
    if (step.uses === "hands" || step.handsOn) {
      busy.push([from - FOLD_PAD, to + FOLD_PAD]);
    } else {
      busy.push(
        [from - FOLD_PAD, from + FOLD_PAD],
        [to - FOLD_PAD, to + FOLD_PAD],
      );
    }
    (step.cues || []).forEach((cue) => {
      const at = from + (Number(cue.afterMinutes) || 0);
      busy.push([at - FOLD_PAD, at + FOLD_PAD]);
    });
  });
  busy.sort((a, b) => a[0] - b[0]);
  const folds = [];
  let reach = 0;
  busy.forEach(([from, to]) => {
    if (from - reach >= FOLD_MIN) {
      folds.push({ from: reach, to: from, minutes: from - reach });
    }
    reach = Math.max(reach, to);
  });
  const shown = (minute) =>
    folds.reduce((x, fold) => {
      if (minute <= fold.from) return x;
      const inside = Math.min(minute, fold.to) - fold.from;
      return x - inside + (inside * FOLD_KEEP) / fold.minutes;
    }, minute);
  const total = shown(span);
  return {
    span,
    folds,
    visible: total,
    at: (minute) => Math.min(1, Math.max(0, shown(minute) / total)),
    folded: (minute) =>
      folds.some((fold) => minute > fold.from && minute < fold.to),
  };
}

const ChompPlan = {
  flowOf,
  timeScale,
  shortIngredient,
  normalizeScale,
  productOf,
  normalizeChart,
  slackOf,
  replanLate,
  kitchenRows,
  calendarFile,
  reviewOf,
  MAX_STEPS,
  spanMinutes,
  stepStatus,
  statusIn,
  blockedBy,
  dueNudges,
  activeTip,
  activeCues,
  axisTick,
  elapsedMinutes,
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
  saysTime,
  resolveDay,
  checkSchedule,
  checkTiming,
  foodWaitMinutes,
  mergedSteps,
  stepUses,
  usesHands,
  allowedWait,
  STAGE_HELD,
  SERVE_HELD,
  isPreheat,
  stepOvenF,
  SINGLE_USE,
  addPreheats,
  addPrepTime,
  saysWhen,
  saysPeople,
};

if (typeof module === "object" && module.exports) {
  module.exports = ChompPlan;
}
globalThis.ChompPlan = ChompPlan;
