// The recipe as the book wrote it, the cook's marks beside it, and amounts scaled in code.
//
// The book is the text the cook gave chomptron: a paste, the text read from a photo they
// checked, or the recipe read from a link. It is never edited. Everything the cook changes is a
// mark on one span of one line (a temperature, a time, an amount) or a note on a whole line,
// so the printed value always stays visible next to theirs, and erasing a mark gives the book
// back. Because the book never changes, a mark's place (line, start, end) stays put.
//
// A plan made from a book is planned at the book's own yield. A different headcount scales
// the amounts here, by one factor, instead of asking the model to rewrite the recipe: a model
// asked for 8 people once doubled a one-loaf banana bread and lost the salt on the way.

const UNICODE_FRACTIONS = {
  "½": 1 / 2,
  "¼": 1 / 4,
  "¾": 3 / 4,
  "⅓": 1 / 3,
  "⅔": 2 / 3,
  "⅛": 1 / 8,
  "⅜": 3 / 8,
  "⅝": 5 / 8,
  "⅞": 7 / 8,
};
const UF = "½¼¾⅓⅔⅛⅜⅝⅞";
// One number as a recipe writes it: 2, 1.5, 1/2, 1 1/2, 1½, ½.
const NUMBER = `(?:\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d+(?:\\.\\d+)?(?:\\s?[${UF}])?|[${UF}])`;
const QUANTITY = new RegExp(`^(${NUMBER})(?:(\\s*(?:-|–|to)\\s*)(${NUMBER}))?`);

function numberOf(text) {
  const raw = String(text).trim();
  let match = raw.match(/^(\d+)\s+(\d+)\/(\d+)$/);
  if (match) return Number(match[1]) + Number(match[2]) / Number(match[3]);
  match = raw.match(/^(\d+)\/(\d+)$/);
  if (match) return Number(match[1]) / Number(match[2]);
  match = raw.match(new RegExp(`^(\\d+(?:\\.\\d+)?)?\\s?([${UF}])$`));
  if (match) return Number(match[1] || 0) + UNICODE_FRACTIONS[match[2]];
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

// Units a cook measures with. Anything else after the number is a thing counted (3 bananas).
const UNITS = {
  cup: "cups",
  tablespoon: "tablespoons",
  teaspoon: "teaspoons",
  tbsp: "tbsp",
  tsp: "tsp",
  pound: "pounds",
  lb: "lb",
  ounce: "ounces",
  oz: "oz",
  gram: "grams",
  g: "g",
  kilogram: "kilograms",
  kg: "kg",
  ml: "ml",
  liter: "liters",
  litre: "litres",
  l: "l",
  quart: "quarts",
  pint: "pints",
  stick: "sticks",
  can: "cans",
  clove: "cloves",
  slice: "slices",
  sprig: "sprigs",
  bunch: "bunches",
  head: "heads",
  pinch: "pinches",
  dash: "dashes",
  package: "packages",
  handful: "handfuls",
  piece: "pieces",
  egg: "eggs",
};
const PLURALS = Object.fromEntries(
  Object.entries(UNITS).map(([one, many]) => [many, one]),
);
const METRIC = new Set([
  "g",
  "gram",
  "grams",
  "kg",
  "kilogram",
  "kilograms",
  "ml",
  "l",
  "liter",
  "liters",
  "litre",
  "litres",
]);
const DECIMAL_UNITS = new Set([
  "lb",
  "pound",
  "pounds",
  "kg",
  "oz",
  "ounce",
  "ounces",
]);
const COUNTED_UNITS = new Set([
  "can",
  "cans",
  "clove",
  "cloves",
  "slice",
  "slices",
  "stick",
  "sticks",
  "sprig",
  "sprigs",
  "bunch",
  "bunches",
  "head",
  "heads",
  "package",
  "packages",
  "piece",
  "pieces",
  "egg",
  "eggs",
]);

// Kitchen fractions: what a cup or a spoon can measure.
const KITCHEN_FRACTIONS = [
  [0, ""],
  [1 / 8, "1/8"],
  [1 / 4, "1/4"],
  [1 / 3, "1/3"],
  [1 / 2, "1/2"],
  [2 / 3, "2/3"],
  [3 / 4, "3/4"],
  [1, ""],
];

function fractionText(value) {
  const whole = Math.floor(value);
  const part = value - whole;
  let best = KITCHEN_FRACTIONS[0];
  KITCHEN_FRACTIONS.forEach((entry) => {
    if (Math.abs(entry[0] - part) < Math.abs(best[0] - part)) best = entry;
  });
  const total = best[0] === 1 ? whole + 1 : whole;
  if (!best[1]) return String(Math.max(total, 0));
  return whole ? `${whole} ${best[1]}` : best[1];
}

function decimalText(value) {
  const rounded = Math.round(value * 4) / 4;
  return String(Number(rounded.toFixed(2)));
}

function amountText(value, unit, source) {
  const key = String(unit || "").toLowerCase();
  if (METRIC.has(key)) {
    return String(value >= 50 ? Math.round(value / 5) * 5 : Math.round(value));
  }
  if (DECIMAL_UNITS.has(key) || /\.\d/.test(source)) return decimalText(value);
  // A thing counted whole (2 eggs, 1 can) stays whole when the book counted it whole.
  const counted = !key || COUNTED_UNITS.has(key);
  // A stick of butter halves; an egg or a can doesn't.
  const halves = /^sticks?$/.test(key);
  if (counted && !halves && /^\d+$/.test(String(source).trim())) {
    return String(Math.max(1, Math.round(value)));
  }
  if (counted) return fractionText(Math.max(0.25, Math.round(value * 4) / 4));
  return fractionText(value);
}

function unitFor(word, many) {
  const key = word.toLowerCase();
  const one = PLURALS[key] || (UNITS[key] ? key : null);
  if (!one) return word;
  const plural = UNITS[one];
  const next = many ? plural : one;
  // Keep the book's capital ("Cups" stays capitalised).
  return word[0] === word[0].toUpperCase() && word[0] !== word[0].toLowerCase()
    ? next[0].toUpperCase() + next.slice(1)
    : next;
}

// A spoon or cup too small to measure steps down: half of 1/4 cup is 2 tbsp, not "0 cup".
const SMALLER = {
  cup: { unit: "tbsp", times: 16, below: 1 / 4 },
  tablespoon: { unit: "tsp", times: 3, below: 1 / 2 },
  tbsp: { unit: "tsp", times: 3, below: 1 / 2 },
};

// Things a recipe counts but that don't take an s: "2 garlic", never "2 garlics".
const UNCOUNTED = new Set(
  "rice salt pepper garlic butter flour sugar water milk oil cheese spinach parsley cilantro basil mint thyme cream yogurt honey broth stock juice zest".split(
    " ",
  ),
);
const IRREGULAR = {
  leaf: "leaves",
  loaf: "loaves",
  half: "halves",
  potato: "potatoes",
  tomato: "tomatoes",
  mango: "mangoes",
};

function plural(word) {
  const lower = word.toLowerCase();
  if (IRREGULAR[lower]) return IRREGULAR[lower];
  if (/s$/i.test(word) || UNCOUNTED.has(lower)) return word;
  if (/(sh|ch|x|z)$/i.test(word)) return `${word}es`;
  if (/[^aeiou]y$/i.test(word)) return `${word.slice(0, -1)}ies`;
  return `${word}s`;
}

// "1 medium onion, diced" for two is "2 medium onions, diced": the thing counted is the last
// of up to three plain words, ending at a comma, a bracket, the line's end or an "and".
const STOP_WORDS = new Set([
  "and",
  "or",
  "for",
  "to",
  "of",
  "plus",
  "with",
  "in",
]);

function pluralThing(rest) {
  const match = rest.match(/^(\s+)([\wÀ-ÿ-]+(?:\s+[A-Za-zÀ-ÿ-]+)*)/);
  if (!match) return rest;
  const words = match[2].split(/\s+/);
  const stop = words.findIndex((word) => STOP_WORDS.has(word.toLowerCase()));
  const phrase = stop < 0 ? words : words.slice(0, stop);
  if (!phrase.length || phrase.length > 3) return rest;
  // "1 small head cauliflower" is "2 small heads cauliflower": a measure in the phrase is
  // what's counted.
  const measure = phrase.findIndex((word) => {
    const key = word.toLowerCase();
    return UNITS[key] || PLURALS[key];
  });
  const last = measure >= 0 ? measure : phrase.length - 1;
  phrase[last] =
    measure >= 0 ? unitFor(phrase[last], true) : plural(phrase[last]);
  const kept = stop < 0 ? [] : words.slice(stop);
  return `${match[1]}${[...phrase, ...kept].join(" ")}${rest.slice(match[0].length)}`;
}

// Weights and volumes inside the bracket after a measure are the same amount another way,
// so they scale with it: "2 cups (120g)" doubled is "4 cups (240g)". A size before a counted
// thing ("1 (15 oz) can", "1 can (15 oz)") is the size of one, and stays.
const EQUIVALENT = new RegExp(
  `(${NUMBER})(\\s?)(g|grams?|kg|ml|l|oz|ounces?|lbs?|pounds?|cups?|tbsp|tsp)\\b`,
  "gi",
);

function scaleEquivalent(text, factor) {
  return text.replace(EQUIVALENT, (all, number, space, unit) => {
    const value = numberOf(number);
    if (value === null) return all;
    return `${amountText(value * factor, unit, number)}${space}${unit}`;
  });
}

function shownValue(amount) {
  const value = numberOf(amount);
  return value === null ? 0 : value;
}

// "1 1/2 cups flour" times 2 is "3 cups flour". A line with no number up front ("pinch of
// salt", "salt to taste") is left as it is.
function scaleLine(line, factor) {
  const text = String(line || "");
  if (!factor || factor === 1) return text;
  const match = text.match(QUANTITY);
  if (!match) return text;
  let low = numberOf(match[1]);
  let high = match[3] ? numberOf(match[3]) : null;
  if (low === null) return text;
  let rest = text.slice(match[0].length);
  // "1 (15 oz) can beans": the size sits between the number and the unit.
  const sized = rest.match(/^(\s*\([^)]*\))(?=\s+[A-Za-z])/);
  const size = sized ? sized[1] : "";
  if (size) rest = rest.slice(size.length);
  const unitMatch = rest.match(/^(\s*)([A-Za-z]+)\b/);
  const word = unitMatch ? unitMatch[2] : "";
  const key = word.toLowerCase();
  const one = PLURALS[key] || (UNITS[key] ? key : null);
  let unit = one ? word : "";
  let written = [match[1], match[3]];
  low *= factor;
  if (high !== null) high *= factor;
  const step = one && SMALLER[one];
  if (step && (high !== null ? high : low) < step.below) {
    low *= step.times;
    if (high !== null) high *= step.times;
    unit = step.unit;
    written = ["1/2", "1/2"];
  }
  let amount = amountText(low, unit, written[0]);
  if (high !== null) {
    amount += `${match[2]}${amountText(high, unit, written[1])}`;
  }
  const shown = shownValue(
    high !== null ? amount.split(match[2]).pop() : amount,
  );
  const many = shown > 1;
  let tail;
  if (one) {
    const after = rest.slice(unitMatch[0].length);
    const named = unit === word ? unitFor(word, many) : unit;
    const counted = COUNTED_UNITS.has(key);
    tail = `${unitMatch[1]}${named}${counted ? after : after.replace(/^(\s*\()([^)]*)(\))/, (all, open, inside, close) => `${open}${scaleEquivalent(inside, factor)}${close}`)}`;
  } else if (shown >= 1 && /^\s+of\s+an?\s+/i.test(rest)) {
    // "1/2 of a lemon" doubled is "1 lemon", and "2 lemons" after that.
    const thing = rest.replace(/^\s+of\s+an?/i, "");
    tail = many ? pluralThing(thing) : thing;
  } else {
    const was = match[3] ? numberOf(match[3]) : numberOf(match[1]);
    tail = many && was <= 1 && !size ? pluralThing(rest) : rest;
  }
  return `${amount}${size}${tail}`;
}

// Whole and half batches, the way a cook scales: 8 people from a recipe for 6 is a batch and a
// half, not 1.33 of every egg.
function niceFactor(ratio) {
  if (!Number.isFinite(ratio) || ratio <= 0) return 1;
  if (ratio >= 1) return Math.max(1, Math.round(ratio * 2) / 2);
  return Math.max(0.25, Math.round(ratio * 4) / 4);
}

// The lines scaling writes into a plan's notes. They're rewritten on every rescale.
const SCALE_NOTE =
  /^(The recipe serves \d+;|The amounts are [\d\s/and]+ times the (book|recipe)'s|The (book|recipe) doesn't say how many)/;

function factorText(factor) {
  return Number.isInteger(factor)
    ? `${factor}`
    : fractionText(factor).replace(" ", " and ");
}

// "Serves 4", "Servings: 6", "Yield: 8 servings", "Makes 4 servings", "Feeds 10". Not "Makes one
// loaf" or "Makes 24 cookies": those say how much, not for how many.
function statedServings(text) {
  for (const line of String(text || "").split("\n")) {
    const trimmed = line.trim().replace(/^[-•*]\s*/, "");
    let match = trimmed.match(
      /^(?:serves|servings|feeds|serving size)\s*:?\s*(?:about\s*)?(\d+)/i,
    );
    if (!match) {
      match = trimmed.match(
        /^(?:yields?|makes|yield)\s*:?\s*(?:about\s*)?(\d+)(?:\s*(?:-|–|to)\s*\d+)?\s*(?:servings|people|portions)\b/i,
      );
    }
    if (match) {
      const value = Number(match[1]);
      if (value >= 1 && value <= 200) return value;
    }
  }
  return null;
}

function baseOf(chart) {
  return (
    chart.scale || {
      bookServings: chart.servings,
      stated: true,
      amounts: chart.products.map((product) => product.amount),
      adds: Object.fromEntries(chart.steps.map((step) => [step.id, step.adds])),
    }
  );
}

function scaleNote(scale, servings) {
  if (scale.stated === false) {
    return scale.factor === 1
      ? "The recipe doesn't say how many this serves, so the amounts are as written. Pick a bigger batch at the top of the plan."
      : `The amounts are ${factorText(scale.factor)} times the recipe's. Times are the recipe's, and a fuller pan can take longer.`;
  }
  return scale.factor === 1
    ? ""
    : `The recipe serves ${scale.bookServings}; the amounts are ${factorText(scale.factor)} times the recipe's for ${servings}. Times are the recipe's, and a fuller pan can take longer.`;
}

// The plan's amounts at factor times the book's. The book's own amounts ride on the chart
// (scale.amounts, scale.adds), so scaling again starts from the book, never from a copy of a
// copy. Times stay the book's: the cook is told so.
function rescale(chart, factor, servings) {
  const base = baseOf(chart);
  const products = chart.products.map((product, index) => ({
    ...product,
    amount: scaleLine(
      base.amounts[index] !== undefined ? base.amounts[index] : product.amount,
      factor,
    ),
  }));
  const steps = chart.steps.map((step) => ({
    ...step,
    adds: (base.adds[step.id] || step.adds).map((add) =>
      scaleLine(add, factor),
    ),
  }));
  const scale = {
    ...base,
    bookServings: base.bookServings || chart.servings,
    stated: base.stated !== false,
    factor,
  };
  const assumptions = chart.assumptions.filter(
    (line) => !SCALE_NOTE.test(line),
  );
  const note = scaleNote(scale, servings);
  if (note) assumptions.unshift(note);
  return {
    ...chart,
    servings,
    products,
    steps,
    assumptions: assumptions.slice(0, 6),
    scale,
  };
}

// A plan from a book, first made: the book's amounts are the base. stated says the book gave
// its own "serves" number; without one the yield is a guess and a headcount won't scale it.
function fromBook(chart, servings, stated) {
  return rescale(
    {
      ...chart,
      servings,
      scale: {
        bookServings: servings,
        stated,
        amounts: chart.products.map((product) => product.amount),
        adds: Object.fromEntries(
          chart.steps.map((step) => [step.id, step.adds]),
        ),
        factor: 1,
      },
    },
    1,
    servings,
  );
}

// A plan from a book, for a headcount. A book that says how many it serves scales by whole and
// half batches; one that doesn't keeps whatever batch the cook picked (scaleBy).
function scaleChart(chart, people) {
  const base = baseOf(chart);
  // A loaf for 8 people is still a loaf: the headcount doesn't become its servings.
  if (base.stated === false) {
    return rescale(chart, base.factor || 1, chart.servings);
  }
  return rescale(
    chart,
    niceFactor(people / (base.bookServings || chart.servings)),
    people,
  );
}

// The cook's own batch: half, one and a half, double. The headcount stays what it is.
function scaleBy(chart, factor) {
  return rescale(chart, factor, chart.servings);
}

// ---------- The book's lines ----------

const HEADINGS = [
  [/^(ingredients?|you(?:'|’)ll need|what you need)\s*:?$/i, "ingredients"],
  [
    /^(steps|method|directions|instructions|preparation|how to make it)\s*:?$/i,
    "steps",
  ],
  [/^(notes?|tips?|cook(?:'|’)s notes?)\s*:?$/i, "notes"],
];

// Each line of the book with what it is: the title, the yield, a heading, an ingredient, a step,
// or a note. The text is the book's, bullets and numbers included.
// A card with no headings: numbered lines are steps, bulleted lines ingredients, and so is a
// short line that starts with an amount ("1 whole chicken", "1/2 cup sugar"). Once the
// ingredients have started, a full sentence is a step.
const AMOUNT_START =
  /^(\d+(\s+\d+\/\d+|\/\d+|\.\d+)?|[½¼¾⅓⅔⅛]|a pinch|pinch|a few|one|two|three|half)\b/i;

function unheadedKind(text, lines) {
  if (/^\d+[.)]\s/.test(text)) return "step";
  if (/^[-•*]\s/.test(text)) return "ingredient";
  if (AMOUNT_START.test(text) && text.length <= 70 && !/\.\s\S/.test(text)) {
    return "ingredient";
  }
  if (lines.some((line) => line.kind === "ingredient") && /[.!]$/.test(text)) {
    return "step";
  }
  return "note";
}

function parseBook(text) {
  const raw = String(text || "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/\s+$/, ""));
  const lines = [];
  let part = "intro";
  raw.forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    if (trimmed === "CUT_OFF") {
      lines.push({
        kind: "cutoff",
        text: "The photo ends here: the recipe is cut off.",
      });
      return;
    }
    const heading = HEADINGS.find(([pattern]) => pattern.test(trimmed));
    if (heading) {
      part = heading[1];
      lines.push({ kind: "heading", text: trimmed });
      return;
    }
    if (!lines.length) {
      lines.push({ kind: "title", text: trimmed });
      return;
    }
    if (
      part === "intro" &&
      /^(makes|serves|yield|yields|servings)\b/i.test(trimmed)
    ) {
      lines.push({ kind: "yield", text: trimmed });
      return;
    }
    // "For the glaze:" inside the ingredients is a group, not an ingredient.
    if (part === "ingredients" && /:$/.test(trimmed) && trimmed.length < 50) {
      lines.push({ kind: "group", text: trimmed });
      return;
    }
    const kind =
      part === "ingredients"
        ? "ingredient"
        : part === "steps"
          ? "step"
          : part === "notes"
            ? "note"
            : unheadedKind(trimmed, lines);
    lines.push({ kind, text: trimmed });
  });
  return lines;
}

const TIME_UNIT = "(?:minutes?|mins?|hours?|hrs?)";
const TIME_SPAN = new RegExp(
  // "1 hr 10 min" is one time, so the cook marks it as one.
  `\\b(?:${NUMBER}|an?|one|half an?)\\s*(?:(?:-|–|to|or)\\s*${NUMBER}\\s*)?${TIME_UNIT}\\b(?:,?\\s+(?:and\\s+)?\\d+\\s*(?:minutes?|mins?)\\b)?`,
  "gi",
);
const TEMP_SPAN =
  /\b\d{2,3}\s*(?:°\s*[FC]?\b|°|degrees(?:\s*[FC]\b)?|(?<=\d{3}\s*)[FC]\b)/gi;

// The parts of a line a cook writes beside: oven temperatures, times, and an ingredient's
// amount. Each is { start, end, text, kind }.
function spansOf(line) {
  const text = String((line && line.text) || "");
  const spans = [];
  const add = (start, end, kind) => {
    if (spans.some((span) => start < span.end && end > span.start)) return;
    spans.push({ start, end, text: text.slice(start, end), kind });
  };
  for (const match of text.matchAll(TEMP_SPAN)) {
    add(match.index, match.index + match[0].length, "temp");
  }
  for (const match of text.matchAll(TIME_SPAN)) {
    add(match.index, match.index + match[0].length, "time");
  }
  if (line && line.kind === "ingredient") {
    const bullet = text.match(/^[-•*]\s*/);
    const from = bullet ? bullet[0].length : 0;
    const rest = text.slice(from);
    const match = rest.match(QUANTITY);
    if (match) {
      const after = rest.slice(match[0].length).match(/^\s*([A-Za-z]+)\b/);
      const unit =
        after &&
        (UNITS[after[1].toLowerCase()] || PLURALS[after[1].toLowerCase()]);
      const end = from + match[0].length + (unit ? after[0].length : 0);
      add(from, end, "amount");
    }
  }
  return spans.sort((a, b) => a.start - b.start);
}

// A time span in minutes: "55 to 60 minutes" is 55..60, "1 1/2 hours" is 90..90.
function minutesOf(text) {
  const words = String(text || "").toLowerCase();
  const both = words.match(
    /(\d+(?:\.\d+)?)\s*(?:hours?|hrs?),?\s+(?:and\s+)?(\d+)\s*(?:minutes?|mins?)/,
  );
  if (both) {
    const total = Math.round(Number(both[1]) * 60 + Number(both[2]));
    return { low: total, high: total };
  }
  const hours = /\b(?:hours?|hrs?)\b/.test(words);
  const per = hours ? 60 : 1;
  const numbers = [...words.matchAll(new RegExp(NUMBER, "g"))]
    .map((match) => numberOf(match[0]))
    .filter((value) => value !== null);
  if (!numbers.length) {
    if (/\bhalf an?\b/.test(words)) return { low: per / 2, high: per / 2 };
    if (/\b(an?|one)\b/.test(words)) return { low: per, high: per };
    return null;
  }
  const low = numbers[0] * per;
  const high = (numbers[1] !== undefined ? numbers[1] : numbers[0]) * per;
  return { low: Math.min(low, high), high: Math.max(low, high) };
}

// ---------- Marks ----------

const INKS = ["pencil", "pen"];
const MARK_KINDS = ["book", "reading"];

// What the app keeps of a mark. A line note has start 0 and end at the line's end, and no
// value.
function normalizeMark(raw, lines) {
  if (!raw || typeof raw !== "object") return null;
  const line = Math.round(Number(raw.line));
  if (!Number.isInteger(line) || line < 0 || !lines[line]) return null;
  const text = lines[line].text;
  let start = Math.round(Number(raw.start) || 0);
  let end = Math.round(Number(raw.end) || 0);
  const printed = String(raw.printed || "").slice(0, 300);
  // The book doesn't change, so this only moves a mark saved against a different line split.
  if (printed && text.slice(start, end) !== printed) {
    const found = text.indexOf(printed);
    if (found < 0) return null;
    start = found;
    end = found + printed.length;
  }
  if (start < 0 || end > text.length || end <= start) return null;
  const value = String(raw.value || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  const note = String(raw.note || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
  if (!value && !note) return null;
  // The pen mark a new pencil time stands in for, so erasing the pencil brings it back.
  const before = raw.prev && typeof raw.prev === "object" ? raw.prev : {};
  const prev = {
    value: String(before.value || "").slice(0, 80),
    note: String(before.note || "").slice(0, 200),
  };
  return {
    ...(prev.value ? { prev } : {}),
    id: String(raw.id || `m${line}-${start}-${end}`).slice(0, 40),
    line,
    start,
    end,
    printed: text.slice(start, end),
    value,
    note,
    ink: INKS.includes(raw.ink) ? raw.ink : "pencil",
    kind: MARK_KINDS.includes(raw.kind) ? raw.kind : "book",
    from: ["cook", "shared"].includes(raw.from) ? raw.from : "you",
    at: /^\d{4}-\d{2}-\d{2}$/.test(String(raw.at)) ? raw.at : null,
  };
}

function normalizeMarks(raw, lines) {
  const list = Array.isArray(raw) ? raw : [];
  const kept = [];
  list.forEach((item) => {
    const mark = normalizeMark(item, lines);
    if (!mark) return;
    // One mark per span: the newest wins.
    const same = kept.findIndex(
      (other) =>
        other.line === mark.line &&
        other.start === mark.start &&
        other.end === mark.end,
    );
    if (same >= 0) kept.splice(same, 1);
    kept.push(mark);
  });
  return kept.slice(-200);
}

// A line split into the book's text and marked spans, for drawing it.
function segmentsOf(lines, marks, index) {
  const text = lines[index].text;
  const own = marks
    .filter((mark) => mark.line === index && mark.value)
    .sort((a, b) => a.start - b.start);
  const parts = [];
  let at = 0;
  own.forEach((mark) => {
    if (mark.start < at) return;
    if (mark.start > at) parts.push({ text: text.slice(at, mark.start) });
    parts.push({ text: mark.printed, mark });
    at = mark.end;
  });
  if (at < text.length) parts.push({ text: text.slice(at) });
  return parts;
}

// The book with the cook's values in place of the printed ones, and line notes after their
// line: what a re-plan reads, so the plan cooks this kitchen's version.
function markedText(lines, marks) {
  return lines
    .map((line, index) => {
      if (line.kind === "cutoff") return "CUT_OFF";
      const text = segmentsOf(lines, marks, index)
        .map((part) => (part.mark ? part.mark.value : part.text))
        .join("");
      const notes = marks
        .filter((mark) => mark.line === index && mark.note)
        .map((mark) => mark.note);
      return notes.length ? `${text} (cook's note: ${notes.join("; ")})` : text;
    })
    .join("\n");
}

function stem(word) {
  return word.replace(/(ing|ed|es|s)$/, "");
}

function wordsOf(text) {
  return new Set(
    (
      String(text || "")
        .toLowerCase()
        .match(/[a-z]{4,}/g) || []
    ).map(stem),
  );
}

function durationText(minutes) {
  if (minutes < 90) return `${minutes} minutes`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `${hours} hour${hours > 1 ? "s" : ""}${rest ? ` ${rest} minutes` : ""}`;
}

// After a cook: the steps that ran well past or short of the book's time, written as pencil
// marks on the book's time for that step. A step is matched to a line of the book by a word
// they share ("Bake the bread" and "4. Bake 55 to 60 minutes") and a time that fits what the
// plan gave it. A span already marked is left alone: the cook's own mark wins.
// day is the cook's date (2026-12-18), label how the note says it (Dec 18).
function proposePencils(lines, chart, review, marks, day, label) {
  const proposals = [];
  const rows = (review && review.notable) || [];
  rows.forEach((row) => {
    const step = row.step;
    if (!step || row.took < 1) return;
    const want = wordsOf(`${step.name} ${step.nudge || ""}`);
    let best = null;
    lines.forEach((line, index) => {
      if (line.kind !== "step") return;
      const shared = [...wordsOf(line.text)].filter((word) =>
        want.has(word),
      ).length;
      if (!shared) return;
      spansOf(line)
        .filter((span) => span.kind === "time")
        .forEach((span) => {
          const range = minutesOf(span.text);
          if (!range) return;
          const slack = Math.max(5, range.high * 0.35);
          const fits =
            row.planned >= range.low - slack &&
            row.planned <= range.high + slack;
          if (!fits) return;
          // The took time has to be outside the book's own range to be worth a mark.
          if (row.took >= range.low && row.took <= range.high) return;
          const score = shared * 10 - Math.abs(row.planned - range.high);
          if (!best || score > best.score) best = { index, span, score, range };
        });
    });
    if (!best) return;
    const taken = marks.some(
      (mark) =>
        mark.line === best.index &&
        mark.start < best.span.end &&
        mark.end > best.span.start,
    );
    if (taken) return;
    if (
      proposals.some(
        (other) => other.line === best.index && other.start === best.span.start,
      )
    )
      return;
    proposals.push({
      id: `p${best.index}-${best.span.start}`,
      line: best.index,
      start: best.span.start,
      end: best.span.end,
      printed: best.span.text,
      value: durationText(row.took),
      note: `${step.name} took ${durationText(row.took)}${label || day ? ` on ${label || day}` : ""}.`,
      ink: "pencil",
      kind: "book",
      from: "cook",
      at: day || null,
      stepId: step.id,
      ran: row.took > best.range.high ? "long" : "short",
    });
  });
  return proposals;
}

// The words that say what a time is for: its own sentence up to it, or the end of a long one.
// "Roast 1 hr 10 min. Rest it 15 min" gives "Rest it " for the 15 minutes.
function leadIn(text) {
  const own = text
    .split(/[.;!?]\s+/)
    .pop()
    .replace(/^\s*\d+[.)]\s*/, "");
  if (own.length <= 50) return own;
  return `…${own.slice(-50).replace(/^\S*\s+/, "")}`;
}

// A cook made without the clock: the printed times worth asking about, so the cook can say what
// ran long or short. A time already marked is asked about as marked: kitchens and cooks change,
// so a mark is where the next answer starts, not the last word.
function timesToAsk(lines, marks) {
  const asks = [];
  lines.forEach((line, index) => {
    if (line.kind !== "step") return;
    spansOf(line)
      .filter((span) => span.kind === "time")
      .forEach((span) => {
        const over = (marks || []).filter(
          (mark) =>
            mark.line === index &&
            mark.value &&
            mark.start < span.end &&
            mark.end > span.start,
        );
        const own = over.find(
          (mark) =>
            mark.kind !== "reading" &&
            mark.start === span.start &&
            mark.end === span.end,
        );
        // A fix to how a photo was read, or a mark over part of the time: leave it be.
        if (over.length && !own) return;
        const says = own ? own.value : span.text;
        const range = minutesOf(says);
        // Seconds and overnight waits aren't something a cook corrects from memory.
        if (!range || /sec/i.test(says)) return;
        if (range.high < 3 || range.high > 720) return;
        asks.push({
          id: `p${index}-${span.start}`,
          line: index,
          start: span.start,
          end: span.end,
          printed: span.text,
          says,
          mark: own || null,
          before: leadIn(line.text.slice(0, span.start)),
          range,
        });
      });
  });
  return asks;
}

// took: { ask id: minutes }. Pencil marks for the times that fell outside what the recipe, or
// the cook's mark on it, says. One that stands in for a pen mark carries it in prev.
function tookMarks(lines, marks, took, day, label) {
  return timesToAsk(lines, marks).flatMap((ask) => {
    const minutes = Math.round(Number((took || {})[ask.id]));
    if (!(minutes >= 1 && minutes <= 1440)) return [];
    if (minutes >= ask.range.low && minutes <= ask.range.high) return [];
    const own = ask.mark;
    const prev =
      own &&
      (own.ink === "pen" ? { value: own.value, note: own.note } : own.prev);
    return [
      {
        id: ask.id,
        line: ask.line,
        start: ask.start,
        end: ask.end,
        printed: ask.printed,
        value: durationText(minutes),
        note: `Took ${durationText(minutes)}${label || day ? ` on ${label || day}` : ""}.`,
        ...(prev ? { prev } : {}),
        ink: "pencil",
        kind: "book",
        from: "cook",
        at: day || null,
      },
    ];
  });
}

// ---------- At a glance ----------

// What a measure is in its own family: teaspoons for volume, grams for weight. Things counted
// (2 eggs, 1 can) have no family, so they never go into a ratio.
const VOLUME = {
  tsp: 1,
  teaspoon: 1,
  tbsp: 3,
  tablespoon: 3,
  cup: 48,
  pint: 96,
  quart: 192,
  ml: 0.2029,
  l: 202.9,
  liter: 202.9,
  litre: 202.9,
};
const WEIGHT = {
  g: 1,
  gram: 1,
  kg: 1000,
  kilogram: 1000,
  oz: 28.35,
  ounce: 28.35,
  lb: 453.6,
  pound: 453.6,
};

// "1 1/2 cups" is { value: 1.5, unit: "cup", family: "volume", base: 72 }. A range ("2 to 3
// cups") is its middle. Anything without a number up front is null.
function amountOf(text) {
  const raw = String(text || "")
    .replace(/^[-•*]\s*/, "")
    .trim();
  const match = raw.match(QUANTITY);
  if (!match) return null;
  const low = numberOf(match[1]);
  const high = match[3] ? numberOf(match[3]) : low;
  if (low === null || high === null) return null;
  const value = (low + high) / 2;
  const word = (raw.slice(match[0].length).match(/^\s*([A-Za-z]+)\b/) || [])[1];
  const key = word ? word.toLowerCase() : "";
  const unit = PLURALS[key] || (UNITS[key] ? key : "");
  const family = VOLUME[unit] ? "volume" : WEIGHT[unit] ? "weight" : null;
  const base = family
    ? value * (family === "volume" ? VOLUME[unit] : WEIGHT[unit])
    : null;
  return { value, unit, family, base };
}

// What an ingredient line is of, without its amount: "2 cups jasmine rice, rinsed" is "jasmine
// rice".
function ingredientName(text, span) {
  const raw = String(text || "");
  let rest = (span ? raw.slice(span.end) : raw.replace(/^[-•*]\s*/, ""))
    // "2 cups (120g) flour", "1 (15 oz) can beans": the bracket and the measure aren't the name.
    .replace(/^\s*\([^)]*\)/, "")
    .replace(/^\s*(of\s+)?(an?\s+)?/i, "");
  const first = rest.match(/^([A-Za-z]+)\s+(?:of\s+)?/);
  if (
    first &&
    (UNITS[first[1].toLowerCase()] || PLURALS[first[1].toLowerCase()])
  ) {
    rest = rest.slice(first[0].length);
  }
  const name = rest.split(/[,(;]| - /)[0].trim();
  return name.slice(0, 40);
}

// A glance row at a batch: the amount (the cook's, or the book's) and the rest of the line,
// scaled as one line so the rest agrees with it: "1 (15 oz) can beans" doubled is
// "2 (15 oz) cans beans", "1/2 of a lemon" doubled is "1 lemon", "(120g)" doubles too.
function glanceLine(amount, rest, factor) {
  const shown = scaleLine(amount, factor);
  const whole = scaleLine(`${amount}${rest}`, factor);
  return {
    amount: shown,
    rest: whole.startsWith(shown)
      ? whole.slice(shown.length).trim()
      : rest.trim(),
  };
}

// The ingredient lines as the cook makes them: each one's amount (the cook's own where they
// marked it), what it's of, and the marks on it. Ingredient lines with no amount ("salt to
// taste") come along with an empty amount.
function glanceRows(lines, marks) {
  const rows = [];
  lines.forEach((line, index) => {
    if (line.kind === "group") {
      rows.push({ index, group: line.text.replace(/:$/, "") });
      return;
    }
    if (line.kind !== "ingredient") return;
    const span = spansOf(line).find((item) => item.kind === "amount") || null;
    const own = marks.filter((mark) => mark.line === index);
    const mark = span
      ? own.find(
          (item) =>
            item.value && item.start < span.end && item.end > span.start,
        ) || null
      : null;
    const notes = own.filter((item) => item.note);
    const printed = span ? span.text : "";
    const name = span
      ? ingredientName(line.text, span)
      : ingredientName(line.text, null);
    // "2 eggs": the unit is the thing, so it's the name.
    const counted = printed.replace(QUANTITY, "").trim();
    rows.push({
      index,
      span,
      printed,
      amount: mark ? mark.value : printed,
      mark,
      notes,
      name: name || counted || line.text.replace(/^[-•*]\s*/, ""),
      // The rest of the line after the name, for the full wording ("rinsed", "(13.5 oz)").
      line: line.text.replace(/^[-•*]\s*/, ""),
    });
  });
  return rows;
}

function ratioNumber(value) {
  if (value >= 10) return String(Math.round(value));
  return String(Math.round(value * 10) / 10);
}

// The recipe's proportions, where they're honest: only ingredients measured the same way
// (volume with volume, weight with weight), the big ones (an eighth of the largest or more, so
// not the salt), at most four, in the recipe's order, with the smallest as 1. Rice and water
// in cups is "rice 1 : water 1.5". Cups against grams would need a density chomptron doesn't
// know, so that's never a ratio.
function ratioOf(rows) {
  const measured = rows
    .filter((row) => row.span)
    .map((row) => ({ row, amount: amountOf(row.amount) }))
    .filter((item) => item.amount && item.amount.family && item.amount.base);
  let best = null;
  ["volume", "weight"].forEach((family) => {
    const items = measured.filter((item) => item.amount.family === family);
    if (items.length < 2) return;
    const largest = Math.max(...items.map((item) => item.amount.base));
    const big = items.filter((item) => item.amount.base >= largest / 8);
    if (big.length < 2) return;
    const top = [...big]
      .sort((a, b) => b.amount.base - a.amount.base)
      .slice(0, 4);
    const kept = big.filter((item) => top.includes(item));
    const total = kept.reduce((sum, item) => sum + item.amount.base, 0);
    if (!best || total > best.total) best = { family, kept, total };
  });
  if (!best) return null;
  const smallest = Math.min(...best.kept.map((item) => item.amount.base));
  // Said out loud, so the ratio doesn't pass for the whole recipe: the can of coconut milk in
  // a rice ratio by volume, the milk in a flour ratio by weight.
  const left = rows
    .filter((row) => row.span)
    .filter((row) => {
      const amount = amountOf(row.amount);
      return amount && amount.family !== best.family;
    })
    .map((row) => row.name);
  return {
    family: best.family,
    left,
    parts: best.kept.map((item) => ({
      index: item.row.index,
      name: item.row.name,
      ratio: ratioNumber(item.amount.base / smallest),
    })),
  };
}

// ---------- After a cook: was it a keeper, and what stays ----------
//
// A recipe gets refined by cooking it. Each cook can say how it went (a keeper, fine, a miss),
// which of the pencil marks it tried stay (inked in pen) or go (erased), and one line for next
// time. The line shows on the recipe until a later cook is rated. The verdict is the cook's
// alone: it stays in the cook log and doesn't travel in a share link.

const VERDICTS = ["keeper", "fine", "miss"];
// A cook is asked about for two weeks; after that it's just a line in the log.
const ASK_DAYS = 14;

function dayNumber(day) {
  const match = String(day || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match
    ? Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) /
        86400000
    : null;
}

// The newest cook, if it hasn't been rated or waved off and is recent enough to remember.
function cookToRate(cooks, today) {
  const cook = Array.isArray(cooks) ? cooks[0] : null;
  if (!cook || cook.verdict || cook.skipped) return null;
  const age = dayNumber(today) - dayNumber(cook.day);
  return Number.isFinite(age) && age >= 0 && age <= ASK_DAYS ? cook : null;
}

// The marks a cook was trying: pencil, on the book itself (not a fix to how a photo was read).
function pencilMarks(marks) {
  return (marks || []).filter(
    (mark) =>
      mark.ink === "pencil" &&
      mark.kind !== "reading" &&
      (mark.value || mark.note),
  );
}

// rating: { verdict, next, keep: [mark ids to ink], drop: [mark ids to erase], skip }.
// Returns the cook log and marks after it: the cook carries its verdict, its next-time line
// and the pencil marks it tried; kept marks turn to pen, dropped ones go.
function rateCook(cooks, marks, at, rating) {
  const keep = new Set((rating && rating.keep) || []);
  const drop = new Set((rating && rating.drop) || []);
  const tried = pencilMarks(marks).map((mark) => mark.id);
  const nextCooks = (cooks || []).map((cook) => {
    if (cook.at !== at) return cook;
    if (rating && rating.skip) return { ...cook, skipped: true };
    const verdict = VERDICTS.includes(rating && rating.verdict)
      ? rating.verdict
      : null;
    const next = String((rating && rating.next) || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 200);
    return {
      ...cook,
      ...(verdict ? { verdict } : {}),
      ...(next ? { next } : {}),
      tried,
      kept: tried.filter((id) => keep.has(id)),
      dropped: tried.filter((id) => drop.has(id) && !keep.has(id)),
      rated: true,
    };
  });
  const nextMarks = (marks || []).flatMap((mark) => {
    const { prev, ...rest } = mark;
    if (keep.has(mark.id)) {
      return [mark.ink === "pencil" ? { ...rest, ink: "pen" } : mark];
    }
    if (!drop.has(mark.id)) return [mark];
    return prev ? [{ ...rest, ...prev, ink: "pen", from: "you" }] : [];
  });
  return { cooks: nextCooks, marks: nextMarks };
}

// What the last rated cook said to do next time, until a later cook is rated.
function nextTime(cooks) {
  const rated = (cooks || []).find((cook) => cook.rated || cook.verdict);
  return rated && rated.next ? { text: rated.next, day: rated.day } : null;
}

// How a recipe has gone: "a keeper 3 of 4 times".
function verdictTally(cooks) {
  const rated = (cooks || []).filter((cook) => VERDICTS.includes(cook.verdict));
  const keepers = rated.filter((cook) => cook.verdict === "keeper").length;
  return { rated: rated.length, keepers };
}

// ---------- The cook's changes, kept in the plan ----------
//
// The model plans from the recipe with the cook's marks written in, and it has dropped them:
// a pen mark said simmer 12 minutes, the plan simmered 20 and left out the cook's own mash
// step. So the marks are kept in code. A marked time or temperature is set on the plan step
// its line describes, and an own step the plan leaves out goes back to the model once, then
// is added as its own step if it's still missing.

const PLAIN_WORDS = new Set(
  "minut hour about until then with them into from over each more your this that time half".split(
    " ",
  ),
);

function contentWords(text) {
  return new Set([...wordsOf(text)].filter((word) => !PLAIN_WORDS.has(word)));
}

function overlap(a, b) {
  let count = 0;
  a.forEach((word) => {
    if (b.has(word)) count += 1;
  });
  return count;
}

function degreesOf(text) {
  const match = String(text || "").match(
    /(\d{2,3})\s*(°\s*([FC])?|degrees(?:\s*([FC]))?|([FC])\b)/i,
  );
  if (!match) return null;
  const value = Number(match[1]);
  const scale = (match[3] || match[4] || match[5] || "F").toUpperCase();
  return scale === "C" ? Math.round((value * 9) / 5 + 32) : value;
}

// What the plan has to keep: each marked time and temperature with its line as the cook
// reads it, and the cook's own steps.
function cookChanges(lines, marks, adds) {
  const times = [];
  const temps = [];
  (marks || []).forEach((mark) => {
    if (!mark.value || mark.kind === "reading" || !lines[mark.line]) return;
    if (lines[mark.line].kind === "ingredient") return;
    const line = segmentsOf(lines, marks, mark.line)
      .map((part) => (part.mark ? part.mark.value : part.text))
      .join("")
      .slice(0, 300);
    if (/\b(minutes?|mins?|hours?|hrs?)\b/i.test(mark.printed)) {
      const was = minutesOf(mark.printed);
      const now = minutesOf(mark.value);
      if (was && now && now.high !== was.high && now.high <= 24 * 60) {
        times.push({
          line,
          was: was.high,
          minutes: Math.max(1, Math.round(now.high)),
        });
      }
      return;
    }
    const wasF = degreesOf(mark.printed);
    const f = degreesOf(mark.value);
    if (wasF && f && f !== wasF && f >= 150 && f <= 550) {
      temps.push({ line, wasF, f });
    }
  });
  return {
    times: times.slice(0, 20),
    temps: temps.slice(0, 10),
    steps: (adds || [])
      .map((step) => String(step).replace(/\s+/g, " ").trim().slice(0, 300))
      .filter(Boolean)
      .slice(0, 20),
  };
}

function stepWords(step) {
  return contentWords(
    [step.name, step.nudge, step.doneTest, step.tip].filter(Boolean).join(" "),
  );
}

// The step a line of the recipe describes: most words in common, a tie going to the one
// that still has the printed value.
function bestStep(steps, words, prefers = () => false, among = () => true) {
  let best = -1;
  let bestScore = 0;
  steps.forEach((step, index) => {
    if (!among(step)) return;
    const score = overlap(words, stepWords(step)) + (prefers(step) ? 0.5 : 0);
    if (score >= 1 && score > bestScore) {
      best = index;
      bestScore = score;
    }
  });
  return best;
}

const OWN_STEP_GEAR = [
  [/rice cooker/i, "rice-cooker"],
  [/blackstone|griddle|flat ?top/i, "griddle"],
  [/\bgrill/i, "grill"],
  [/smoker/i, "smoker"],
  [/air ?fryer/i, "air-fryer"],
  [/instant pot|pressure cooker/i, "pressure-cooker"],
  [/slow cooker|crock ?pot/i, "slow-cooker"],
  [/microwave/i, "microwave"],
  [/\b(skillet|saucepan|pot|pan|simmer|boil|saut|fry|sear|toast)/i, "burner"],
];

function stepId(text, used) {
  let id =
    `own-${String(text)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 30)}` || "own-step";
  while (used.has(id)) id = `${id}-${used.size}`;
  used.add(id);
  return id;
}

// raw is the model's plan before it's timed. Returns it with the marked times and
// temperatures in place, and the own steps it leaves out: as problems for the model to fix,
// or with addMissing, added as steps after the step they share the most words with.
function keepCookChanges(raw, changes, addMissing = false) {
  const steps = (Array.isArray(raw && raw.steps) ? raw.steps : []).map(
    (step) => ({
      ...step,
    }),
  );
  if (!changes) return { raw, missing: [] };
  (changes.times || []).forEach((change) => {
    const index = bestStep(
      steps,
      contentWords(change.line),
      (step) => Number(step.durationMinutes) === change.was,
    );
    if (index >= 0) steps[index].durationMinutes = change.minutes;
  });
  (changes.temps || []).forEach((change) => {
    const index = bestStep(
      steps,
      contentWords(change.line),
      (step) => Number(step.ovenF) === change.wasF,
      (step) => step.uses === "oven" || Number(step.ovenF) > 0,
    );
    if (index >= 0) steps[index].ovenF = change.f;
  });
  const missing = [];
  const used = new Set(steps.map((step) => step.id));
  (changes.steps || []).forEach((own) => {
    const words = contentWords(own);
    const need = Math.max(1, Math.ceil(words.size / 2));
    if (steps.some((step) => overlap(words, stepWords(step)) >= need)) return;
    if (!addMissing) {
      missing.push(
        `The cook's own step "${own}" is not in the plan. Make it its own step, after the step it follows.`,
      );
      return;
    }
    const near = bestStep(steps, words);
    const gear = OWN_STEP_GEAR.find(([pattern]) => pattern.test(own));
    const uses = gear ? gear[1] : "hands";
    // "with a fork" isn't a minute: only a step that names a time has one.
    const time = /\b(minutes?|mins?|hours?|hrs?)\b/i.test(own)
      ? minutesOf(own)
      : null;
    const name = own.replace(/[.\s]+$/, "");
    steps.push({
      id: stepId(own, used),
      name: name.slice(0, 80),
      durationMinutes: time ? Math.max(1, Math.round(time.high)) : 5,
      uses,
      handsOn: uses === "hands",
      attended: uses === "burner",
      nudge: `${name}.`,
      doneTest: "you say it's done",
      adds: [],
      after: near >= 0 && steps[near].id ? [steps[near].id] : [],
      dish: near >= 0 ? steps[near].dish || "" : "",
    });
  });
  return { raw: { ...raw, steps }, missing };
}

const ChompBook = {
  numberOf,
  amountOf,
  glanceRows,
  glanceLine,
  ratioOf,
  scaleLine,
  niceFactor,
  scaleChart,
  scaleBy,
  fromBook,
  statedServings,
  parseBook,
  spansOf,
  minutesOf,
  normalizeMark,
  normalizeMarks,
  segmentsOf,
  markedText,
  proposePencils,
  timesToAsk,
  tookMarks,
  cookChanges,
  keepCookChanges,
  cookToRate,
  pencilMarks,
  rateCook,
  nextTime,
  verdictTally,
};

if (typeof module === "object" && module.exports) {
  module.exports = ChompBook;
}
globalThis.ChompBook = ChompBook;
