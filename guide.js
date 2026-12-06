// One box in, one plan, one runner.
// The person describes the meal in their own words (or pastes a recipe post) and chomptron
// reads out the day, the headcount, the allergies and what's on hand. The plan has the
// ingredients, the days-before prep and the cooking-day chart. Starting the cook hands you
// to chomptron, which says what to do next and chimes when a step comes up.

// A pasted post has an ingredient list and numbered steps; a description doesn't.
function looksLikeRecipe(text) {
  const lines = text.split("\n").filter((line) => line.trim());
  const listed = lines.filter((line) =>
    /^\s*([-*•]|\d+[.)]|step \d)/i.test(line),
  ).length;
  return lines.length >= 8 && (listed >= 4 || /ingredients/i.test(text));
}

const session = {
  stage: "start",
  chart: null,
  startedAt: null,
  marks: {},
  id: null,
  sourceText: "",
  timer: null,
  signature: "",
  shifting: false,
  whenOpen: false,
  request: null,
  alerted: new Set(),
  alertReady: false,
  pickedStep: null,
};

function $(id) {
  return document.getElementById(id);
}

// What's in the box: a link to read, a pasted recipe, or a meal in the person's words.
// A link can carry notes around it ("for 6 on Sunday https://...").
function readInput(text) {
  const match = text.match(/https?:\/\/[^\s<>"']+/i);
  if (match) {
    const url = match[0].replace(/[).,;!?]+$/, "");
    return {
      kind: "link",
      url,
      notes: text.replace(match[0], " ").replace(/\s+/g, " ").trim(),
    };
  }
  if (!text.trim()) return { kind: "empty" };
  return { kind: looksLikeRecipe(text) ? "paste" : "describe" };
}

function siteOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch (error) {
    return "that site";
  }
}

const KIND_EXAMPLES = {
  link: "Paste the link to any recipe page",
  paste: "Paste the ingredients and the steps",
  describe: "Pulled pork sandwiches with tater tots",
};

// Empty box: the last pill the person picked, which starts as naming a meal.
let pickedKind = "describe";

function renderInputKind() {
  const input = readInput($("ingredients").value);
  const kind = input.kind === "empty" ? pickedKind : input.kind;
  if (input.kind !== "empty") pickedKind = input.kind;
  document.querySelectorAll(".kind-pill").forEach((pill) => {
    const on = pill.dataset.kind === kind;
    pill.classList.toggle("is-on", on);
    pill.setAttribute("aria-pressed", on ? "true" : "false");
  });
  let line =
    "I'm chomptron, your sous chef. What are you cooking? I'll work out the timing and call every step.";
  let action = "Plan it";
  if (input.kind === "link") {
    line = `Recipe on ${siteOf(input.url)}. I'll read it from the page.`;
    action = "Read the recipe";
  } else if (input.kind === "paste") {
    line = "Recipe received. I'll time every step.";
    action = "Plan this recipe";
  } else if (input.kind === "describe") {
    const text = $("ingredients").value;
    const missing = [
      ChompPlan.saysWhen(text) ? null : "the day",
      ChompPlan.saysPeople(text) ? null : "the headcount",
    ].filter(Boolean);
    line = missing.length
      ? `Enough to plan. I'll ask for ${missing.join(" and ")} next.`
      : "Enough to plan. Send it when you're ready.";
  } else if (pickedKind === "link") {
    line = "Paste a recipe link. I'll read the page.";
  } else if (pickedKind === "paste") {
    line = "Paste the ingredients and the steps.";
  }
  say(line);
  $("generateBtn").textContent = action;
}

// The face says the line. A repeat doesn't replay the pulse.
function say(line) {
  const bubble = $("sourceLabel");
  const next = line.replace(/\s+/g, " ").trim();
  const current = bubble.textContent.replace(/\s+/g, " ").trim();
  if (current === next) return;
  bubble.textContent = next;
  const box = bubble.parentElement;
  box.classList.remove("is-new");
  void box.offsetWidth;
  box.classList.add("is-new");
}

function pickKind(kind) {
  pickedKind = kind;
  if (readInput($("ingredients").value).kind === "empty") {
    $("ingredients").placeholder = KIND_EXAMPLES[kind];
  }
  $("ingredients").focus();
  renderInputKind();
}

function hideError() {
  const error = $("errorMessage");
  if (error) error.classList.add("hidden");
}

function pad(n) {
  return String(n).padStart(2, "0");
}

function localDay(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function timeLabel(clock) {
  return new Date(`2000-01-01T${clock}`).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
}

// When you eat, as two plain dropdowns: a day (today, tomorrow, the next two weeks) and a
// half-hour time. The time stays off until there's a day.
function fillWhen(dayId, value, fallbackTime) {
  const daySelect = $(dayId);
  const timeSelect = $(daySelect.dataset.time);
  const [pickedDay, pickedTime] = value
    ? value.split("T")
    : ["", fallbackTime || "18:00"];
  const today = new Date();
  const days = [{ value: "", label: "Not set" }];
  for (let offset = 0; offset < 14; offset++) {
    const date = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate() + offset,
    );
    const label =
      offset === 0
        ? "Today"
        : offset === 1
          ? "Tomorrow"
          : date.toLocaleDateString([], {
              weekday: "short",
              month: "short",
              day: "numeric",
            });
    days.push({ value: localDay(date), label });
  }
  if (pickedDay && !days.some((day) => day.value === pickedDay)) {
    const [y, m, d] = pickedDay.split("-").map(Number);
    days.push({
      value: pickedDay,
      label: new Date(y, m - 1, d).toLocaleDateString([], {
        weekday: "short",
        month: "short",
        day: "numeric",
      }),
    });
  }
  daySelect.replaceChildren(
    ...days.map((day) => new Option(day.label, day.value)),
  );
  daySelect.value = pickedDay;

  const times = [];
  for (let minute = 6 * 60; minute < 24 * 60; minute += 30) {
    times.push(`${pad(Math.floor(minute / 60))}:${pad(minute % 60)}`);
  }
  if (pickedTime && !times.includes(pickedTime)) {
    times.push(pickedTime);
    times.sort();
  }
  timeSelect.replaceChildren(
    ...times.map((clock) => new Option(timeLabel(clock), clock)),
  );
  timeSelect.value = pickedTime || "18:00";
  timeSelect.disabled = !pickedDay;
}

function whenDayChanged(daySelect) {
  const timeSelect = $(daySelect.dataset.time);
  timeSelect.disabled = !daySelect.value;
  // Today with a time already gone: move to the next half hour that's still ahead.
  if (daySelect.value === localDay(new Date())) {
    const now = new Date();
    const passed = (clock) => {
      const [h, m] = clock.split(":").map(Number);
      return h * 60 + m <= now.getHours() * 60 + now.getMinutes();
    };
    if (passed(timeSelect.value)) {
      const next = [...timeSelect.options].find(
        (option) => !passed(option.value),
      );
      if (next) timeSelect.value = next.value;
    }
  }
}

function readWhen(dayId) {
  const daySelect = $(dayId);
  if (!daySelect.value) return null;
  return ChompPlan.parseMealAt(
    `${daySelect.value}T${$(daySelect.dataset.time).value}`,
  );
}

function suggestedFrom(chart) {
  return ChompPlan.suggestedStart(chart, new Date());
}

function viewStart() {
  if (session.stage === "cook" && session.startedAt)
    return new Date(session.startedAt);
  return suggestedFrom(session.chart);
}

function nowMinute() {
  if (session.stage !== "cook" || !session.startedAt) return null;
  return ChompPlan.elapsedMinutes(session.startedAt, new Date());
}

function exactMinute() {
  if (session.stage !== "cook" || !session.startedAt) return null;
  return (Date.now() - session.startedAt) / 60000;
}

function clockLabel(date) {
  const span = session.chart ? ChompPlan.spanMinutes(session.chart) : 0;
  if (span > 1440) {
    return date.toLocaleString([], { weekday: "short", hour: "numeric" });
  }
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

// "5:30 PM" today, "Sun 5:30 PM" within the week, "Dec 13, 5:30 PM" further out.
function dayTimeLabel(date) {
  const time = date.toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return time;
  const days = Math.abs(date - today) / 86400000;
  const day =
    days < 6
      ? date.toLocaleDateString([], { weekday: "short" })
      : date.toLocaleDateString([], { month: "short", day: "numeric" });
  return `${day} ${time}`;
}

function startDetails() {
  const now = new Date();
  return {
    now: `${localDay(now)}T${pad(now.getHours())}:${pad(now.getMinutes())}`,
    kitchen: readKitchen(),
  };
}

// The kitchen is set once and kept on this device: it rarely changes between meals.
function readKitchen() {
  try {
    const saved = JSON.parse(localStorage.getItem("chomptron_kitchen"));
    return (
      ChompPlan.normalizeKitchen(saved) || { ...ChompPlan.DEFAULT_KITCHEN }
    );
  } catch (error) {
    return { ...ChompPlan.DEFAULT_KITCHEN };
  }
}

function saveKitchen() {
  const items = [...$("kitchenList").querySelectorAll("input:checked")].map(
    (box) => box.value,
  );
  const kitchen = ChompPlan.normalizeKitchen({
    items,
    burners: $("burnerInput").value,
  });
  localStorage.setItem("chomptron_kitchen", JSON.stringify(kitchen));
  renderKitchenSummary(kitchen);
}

// Name the kitchen. A long one keeps the first few tools and a count of the rest.
function kitchenLine(kitchen) {
  if (!kitchen.items.length) return "nothing picked yet";
  if (kitchen.items.length <= 6) return ChompPlan.describeKitchen(kitchen);
  const labelOf = (id) =>
    ChompPlan.KITCHEN.find((item) => item.id === id).label.toLowerCase();
  const shown = kitchen.items.slice(0, 4).map((id) => {
    return id === "stovetop"
      ? `stovetop with ${kitchen.burners} burners`
      : labelOf(id);
  });
  const extra = kitchen.items.length - shown.length;
  return `${shown.join(", ")}, ${extra} more`;
}

function renderKitchenSummary(kitchen) {
  $("kitchenSummary").textContent = kitchenLine(kitchen);
  $("burnerInput").closest("label").hidden =
    !kitchen.items.includes("stovetop");
}

function setupKitchen() {
  const kitchen = readKitchen();
  $("kitchenList").replaceChildren(
    ...ChompPlan.KITCHEN.map((item) => {
      const chip = document.createElement("label");
      chip.className = "kitchen-chip";
      const box = document.createElement("input");
      box.type = "checkbox";
      box.value = item.id;
      box.checked = kitchen.items.includes(item.id);
      box.addEventListener("change", saveKitchen);
      chip.append(box, document.createTextNode(item.label));
      return chip;
    }),
  );
  $("burnerInput").value = String(kitchen.burners);
  $("burnerInput").addEventListener("change", saveKitchen);
  renderKitchenSummary(kitchen);
}

function statusOf(step) {
  const minute = nowMinute();
  if (minute === null) return "waiting";
  return ChompPlan.statusIn(session.chart, step, minute, session.marks);
}

function atMinute(start, minute) {
  return new Date(start.getTime() + minute * 60000);
}

// Tells the server a plan got used: the moments it can't see on its own. Only the kind of
// event goes out, nothing about the meal.
function track(type) {
  const body = JSON.stringify({ type });
  try {
    if (navigator.sendBeacon) {
      navigator.sendBeacon(
        "/api/event",
        new Blob([body], { type: "application/json" }),
      );
      return;
    }
    fetch("/api/event", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Counting is best effort; the cook never waits on it.
  }
}

// A finished cook counts once per saved plan, even across reloads.
function trackFinish() {
  if (session.finishTracked) return;
  session.finishTracked = true;
  const key = "chomptron_finished";
  const done = JSON.parse(localStorage.getItem(key) || "[]");
  const id = `${session.id || session.chart.title}:${session.startedAt}`;
  if (done.includes(id)) return;
  localStorage.setItem(key, JSON.stringify([...done, id].slice(-50)));
  track("cook_finished");
}

function finished() {
  return (
    session.stage === "cook" &&
    session.chart &&
    session.chart.steps.every((step) => statusOf(step) === "done")
  );
}

// A plan with work on earlier days needs a date before those days mean anything.
// A shopping trip (older plans have one) doesn't count as a reason to ask.
function needsDay(chart) {
  return !chart.mealAt && leadDays(chart) >= 1;
}

function leadDays(chart) {
  return Math.max(
    0,
    ...chart.prep
      .filter((item) => item.kind !== "shop")
      .map((item) => item.daysBefore),
  );
}

function dayName(day) {
  const [y, m, d] = day.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return "today";
  const tomorrow = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate() + 1,
  );
  if (date.toDateString() === tomorrow.toDateString()) return "tomorrow";
  return date.toLocaleDateString([], { weekday: "long" });
}

function rememberChart() {
  const chart = session.chart;
  if (!chart) return;
  const text = `**Recipe Name:** ${chart.title}\n\n${chart.summary || ""}\n`;
  if (!session.id) {
    session.id = RecipeManager.saveRecipe(
      session.sourceText || chart.title,
      text,
      {},
    );
  }
  RecipeManager.updateRecipe(session.id, {
    chart,
    guideStage: session.stage,
    startedAt: session.startedAt,
    marks: session.marks,
    recipeName: chart.title,
    request: session.request,
  });
  RecipeManager.currentRecipeId = session.id;
  updateFavoriteButton();
}

function showChartPanel(show) {
  $("chartPanel").classList.toggle("hidden", !show);
  $("startPanel").classList.toggle("hidden", show);
  document.body.classList.toggle("has-recipe", show);
}

function openPlan(chart, stage, startedAt, marks) {
  session.chart = ChompPlan.normalizeChart(chart);
  session.stage = stage === "cook" && startedAt ? "cook" : "plan";
  session.startedAt = session.stage === "cook" ? startedAt : null;
  session.marks = marks && typeof marks === "object" ? { ...marks } : {};
  session.signature = "";
  session.whenOpen = false;
  session.alerted = new Set();
  session.alertReady = false;
  session.pickedStep = null;
  session.finishTracked = false;
  stopClock();
  hideError();
  $("loadingIndicator").classList.add("hidden");
  $("favoriteBtn").hidden = false;
  $("shareBtn").hidden = false;
  showChartPanel(true);
  render();
  if (session.stage === "cook") startClock();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function receiveChart(chart) {
  openPlan(chart, "plan");
  rememberChart();
}

function hidePlanParts() {
  [
    "nudgeCard",
    "sourceLine",
    "whenPanel",
    "changeWhenBtn",
    "dietBanner",
    "assumptionPanel",
    "prepPanel",
    "needPanel",
    "dayHeading",
    "primaryAction",
    "shiftBtn",
  ].forEach((id) => $(id).classList.add("hidden"));
  $("stepList").replaceChildren();
}

function showStoredChart(record) {
  if (record && record.chart && record.chart.steps) {
    openPlan(record.chart, record.guideStage, record.startedAt, record.marks);
    session.id = record.id;
    session.sourceText = record.ingredients || "";
    session.request = record.request || null;
    updateFavoriteButton();
    return;
  }
  // A recipe from before plans existed, or an old share link: show it as text.
  stopClock();
  session.chart = null;
  session.stage = "start";
  session.id = record.id || null;
  showChartPanel(true);
  hidePlanParts();
  $("favoriteBtn").hidden = !record.id;
  $("shareBtn").hidden = true;
  $("chartTitle").textContent = cleanRecipeName(
    record.recipeName || "Saved recipe",
  );
  $("chartSummary").textContent = "";
  $("chartClock").textContent = "";
  const note = document.createElement("p");
  note.className = "saved-text";
  note.textContent = String(record.recipe || "")
    .split("\n")
    .map(stripMarkdown)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  $("timeChart").replaceChildren(note);
}

async function submitGuide() {
  const text = $("ingredients").value.trim();
  if (!text) {
    showError("Give me something to cook.");
    $("ingredients").focus();
    return;
  }
  const input = readInput(text);
  let endpoint = "/api/plan/build";
  let payload = { goal: text };
  let loading = "Working out the timing.";
  if (input.kind === "link") {
    endpoint = "/api/plan/translate";
    payload = { url: input.url, notes: input.notes };
    loading = `Reading ${siteOf(input.url)}.`;
  } else if (input.kind === "paste") {
    endpoint = "/api/plan/translate";
    payload = { recipe: text };
    loading = "Reading the recipe.";
  }
  // Tweaks ride along with any kind of input: a link, a pasted recipe or a meal.
  const tweaks = $("tweaksInput").value.trim();
  if (tweaks) payload.tweaks = tweaks;
  const details = startDetails();
  session.request = { endpoint, payload };
  hideError();
  $("loadingIndicator").classList.remove("hidden");
  $("loadingIndicator").querySelector("p").textContent = loading;
  $("generateBtn").disabled = true;
  session.sourceText = text;
  session.id = null;
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, ...details }),
    });
    const data = await response.json();
    if (!response.ok || !data.success) {
      throw new Error(data.error || "The plan could not be built.");
    }
    receiveChart(data.chart);
  } catch (error) {
    $("loadingIndicator").classList.add("hidden");
    showError(error.message || "The plan could not be built.");
  } finally {
    $("generateBtn").disabled = false;
  }
}

function openWhenPanel() {
  session.whenOpen = true;
  render();
  $("planDayInput").focus();
}

// Answers to chomptron's follow-up. A day only re-dates the plan; a different headcount
// re-plans it so the amounts and timings scale.
async function saveWhen() {
  const chart = session.chart;
  if (!chart) return;
  const when = $("askWhen").hidden ? null : readWhen("planDayInput");
  const people = $("askPeople").hidden
    ? 0
    : Math.round(Number($("askPeopleInput").value) || 0);
  if (!when && !people) {
    showToast("Give me a day or a headcount.");
    return;
  }
  if (when && ChompPlan.mealDate({ mealAt: when }) <= new Date()) {
    showToast("That time has already passed.");
    return;
  }
  if (people && (people < 1 || people > 40)) {
    showToast("1 to 40 people.");
    return;
  }
  if (people && people !== chart.servings && session.request) {
    await replan(people, when || chart.mealAt);
    return;
  }
  if (people) {
    chart.servings = people;
    chart.ask.people = false;
  }
  if (when) {
    chart.mealAt = when;
    chart.serveAt = when.slice(11);
    chart.ask.when = false;
  }
  session.whenOpen = false;
  session.signature = "";
  rememberChart();
  render();
}

async function replan(people, mealAt) {
  const button = $("whenSaveBtn");
  button.disabled = true;
  $("whenNote").textContent = `Re-planning for ${people}.`;
  try {
    const response = await fetch(session.request.endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...session.request.payload,
        ...startDetails(),
        people,
        ...(mealAt ? { mealAt } : {}),
      }),
    });
    const data = await response.json();
    if (!response.ok || !data.success) {
      throw new Error(data.error || "The plan could not be rebuilt.");
    }
    openPlan(data.chart, "plan");
    rememberChart();
    showToast(`Re-planned for ${people}.`);
  } catch (error) {
    showToast(error.message || "The plan could not be rebuilt.");
    renderWhen();
  } finally {
    button.disabled = false;
  }
}

function beginCook() {
  if (!session.chart) return;
  const planned = suggestedFrom(session.chart);
  if (planned - Date.now() > 2 * 3600000) {
    const go = confirm(
      `This plan starts ${dayTimeLabel(planned)}. Start the clock now anyway?`,
    );
    if (!go) return;
  }
  unlockAudio();
  session.startedAt = Date.now();
  session.stage = "cook";
  session.marks = {};
  session.signature = "";
  session.alerted = new Set();
  session.alertReady = false;
  session.finishTracked = false;
  rememberChart();
  track("cook_started");
  render();
  startClock();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function markRunning(id) {
  unlockAudio();
  session.marks[id] = "running";
  rememberChart();
  render();
}

function markDone(id) {
  unlockAudio();
  session.marks[id] = "done";
  rememberChart();
  render();
  if (finished()) {
    stopClock();
    rememberChart();
  }
}

async function shiftChart() {
  if (!session.chart || session.shifting) return;
  const minute = nowMinute();
  if (minute === null) return;
  session.shifting = true;
  $("shiftBtn").disabled = true;
  try {
    const response = await fetch("/api/plan/shift", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chart: session.chart,
        marks: session.marks,
        nowMinute: minute,
      }),
    });
    const data = await response.json();
    if (!response.ok || !data.success)
      throw new Error(data.error || "The chart could not be shifted.");
    session.chart = ChompPlan.mergeShift(
      session.chart,
      data.chart,
      session.marks,
    );
  } catch (error) {
    session.chart = ChompPlan.shiftRemaining(
      session.chart,
      minute,
      session.marks,
    );
    showToast("Shifted the remaining steps on this phone.");
    console.error(error);
  } finally {
    session.shifting = false;
    $("shiftBtn").disabled = false;
    session.signature = "";
    rememberChart();
    render();
  }
}

function shareChart() {
  if (!session.chart) return;
  const payload = encodeSharePayload(session.chart);
  const url = `${location.origin}${location.pathname}#plan=${encodeURIComponent(payload)}`;
  track("plan_shared");
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(url).then(
      () => showToast("Link copied."),
      () => showToast(url),
    );
  } else {
    showToast(url);
  }
}

function backToStart() {
  if (session.stage === "cook" && !finished()) {
    const leave = confirm("Leave this cook? It stays in Your plans.");
    if (!leave) return;
  }
  stopClock();
  session.stage = "start";
  session.chart = null;
  session.startedAt = null;
  session.marks = {};
  session.id = null;
  session.whenOpen = false;
  session.request = null;
  RecipeManager.currentRecipeId = null;
  showChartPanel(false);
  hideError();
  if (location.hash) history.replaceState(null, "", location.pathname);
  window.scrollTo({ top: 0 });
  $("ingredients").focus();
}

function stopClock() {
  if (session.timer) {
    clearInterval(session.timer);
    session.timer = null;
  }
  letSleep();
}

function startClock() {
  stopClock();
  session.timer = setInterval(tick, 1000);
  keepAwake();
}

function tick() {
  if (session.stage !== "cook" || !session.chart) return;
  const minute = nowMinute();
  const exact = exactMinute();
  const cues =
    exact === null
      ? ""
      : ChompPlan.activeCues(session.chart, exact, session.marks).join("~");
  const signature =
    session.chart.steps
      .map((step) => statusOf(step) + step.startMinute)
      .join("|") +
    ":" +
    minute +
    ":" +
    cues;
  if (signature === session.signature) {
    moveNowLine();
    return;
  }
  session.signature = signature;
  render();
}

// Keeping the screen on while cooking; the browser drops the lock when the tab hides.
let wakeLock = null;

async function keepAwake() {
  if (!("wakeLock" in navigator) || wakeLock || session.stage !== "cook")
    return;
  try {
    wakeLock = await navigator.wakeLock.request("screen");
    wakeLock.addEventListener("release", () => {
      wakeLock = null;
    });
  } catch (error) {
    wakeLock = null;
  }
}

function letSleep() {
  if (wakeLock) {
    wakeLock.release().catch(() => {});
    wakeLock = null;
  }
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && session.timer) keepAwake();
});

// One soft two-note chime and a short buzz when a step comes up. Nothing repeats.
let audio = null;

function soundOn() {
  return localStorage.getItem("chomptron_sound") !== "off";
}

function unlockAudio() {
  try {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    audio = audio || new Context();
    if (audio.state === "suspended") audio.resume();
  } catch (error) {
    audio = null;
  }
}

function chime() {
  if (soundOn() && audio && audio.state === "running") {
    const start = audio.currentTime;
    [660, 880].forEach((frequency, index) => {
      const tone = audio.createOscillator();
      const gain = audio.createGain();
      const at = start + index * 0.18;
      tone.type = "sine";
      tone.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.18, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.3);
      tone.connect(gain).connect(audio.destination);
      tone.start(at);
      tone.stop(at + 0.32);
    });
  }
  if (soundOn() && navigator.vibrate) navigator.vibrate([120, 80, 120]);
  const card = $("nudgeCard");
  card.classList.remove("is-new");
  void card.offsetWidth;
  card.classList.add("is-new");
}

function toggleSound() {
  localStorage.setItem("chomptron_sound", soundOn() ? "off" : "on");
  if (soundOn()) unlockAudio();
  renderLive();
}

// Things worth a chime: a step coming due, running late, or a cue inside a running step.
function alertKeys() {
  const minute = nowMinute();
  const exact = exactMinute();
  const keys = [];
  if (minute === null || minute < 0) return keys;
  session.chart.steps.forEach((step) => {
    const status = statusOf(step);
    if (status === "due" || status === "late")
      keys.push(`${status}:${step.id}`);
    if (status === "running" || status === "late") {
      step.cues.forEach((cue, index) => {
        if (exact - step.startMinute >= cue.afterMinutes)
          keys.push(`cue:${step.id}:${index}`);
      });
    }
  });
  return keys;
}

function announce() {
  if (session.stage !== "cook") return;
  const fresh = alertKeys().filter((key) => !session.alerted.has(key));
  fresh.forEach((key) => session.alerted.add(key));
  // What's already up when the cook opens doesn't chime; only what changes after.
  if (fresh.length && session.alertReady) chime();
  session.alertReady = true;
}

function pickStep(id) {
  session.pickedStep = session.pickedStep === id ? null : id;
  render();
  if (!session.pickedStep) return;
  const row = document.querySelector(
    `.step-row[data-step="${CSS.escape(session.pickedStep)}"]`,
  );
  if (row) row.focus({ preventScroll: true });
}

function nameList(names) {
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
}

// Chomptron stays on the plan and answers the thing you just did.
function renderChomp() {
  const card = $("chompCard");
  const planning = session.stage === "plan" && session.chart;
  const asking = planning && !$("whenPanel").classList.contains("hidden");
  card.classList.toggle("hidden", !planning || asking);
  if (!planning || asking) return;
  const chart = session.chart;
  let line = "";
  let more = "";
  const now = new Date();
  const late = chart.prep
    .filter((item) => item.kind !== "shop")
    .find((item) => {
      const at = ChompPlan.prepAt(chart, item);
      return at && at < now;
    });
  if (late) {
    line = `${late.name}. That time has passed. Do it now.`;
    more = late.detail || "";
  } else if (chart.assumptions.length) {
    line = chart.assumptions[0];
    more = "Tell me if that's wrong.";
  } else if (cookIsSoon(chart)) {
    line = "It's time. Start the clock and I'll call the steps.";
  } else {
    line = `You're set. I'll take it from ${dayTimeLabel(suggestedFrom(chart))}.`;
    more = "Tap a step and I'll walk you through it.";
  }
  const spoken = $("chompLine");
  const changed = spoken.textContent !== line;
  spoken.textContent = line;
  $("chompMore").textContent = more;
  $("chompMore").hidden = !more;
  if (changed) {
    card.classList.remove("is-new");
    void card.offsetWidth;
    card.classList.add("is-new");
  }
}

function render() {
  const chart = session.chart;
  if (!chart) return;
  $("chartTitle").textContent = chart.title;
  $("chartSummary").textContent = chart.summary;
  $("chartSummary").hidden = session.stage === "cook";
  const source = session.stage !== "cook" && chart.sourceUrl;
  $("sourceLine").classList.toggle("hidden", !source);
  if (source) {
    $("sourceLink").href = chart.sourceUrl;
    $("sourceLink").textContent = siteOf(chart.sourceUrl);
  }
  renderClockLine();
  renderWhen();
  renderNotes();
  renderPrep();
  renderNeed();
  renderChart();
  renderChomp();
  renderLive();
  renderActions();
  announce();
  if (finished()) trackFinish();
}

function fillList(listId, lines) {
  const list = $(listId);
  list.replaceChildren(
    ...lines.map((line) => {
      const item = document.createElement("li");
      item.textContent = line;
      return item;
    }),
  );
}

// Chomptron's follow-up: what it still needs to know. Nothing here is guessed for the person.
function renderWhen() {
  const chart = session.chart;
  const planning = session.stage === "plan";
  const askWhen = !chart.mealAt && (chart.ask.when || needsDay(chart));
  const askPeople = chart.ask.people;
  const open = planning && (session.whenOpen || askWhen || askPeople);
  const panel = $("whenPanel");
  const wasHidden = panel.classList.contains("hidden");
  panel.classList.toggle("hidden", !open);
  $("changeWhenBtn").classList.toggle("hidden", !planning || open);
  if (!open) return;
  $("askWhen").hidden = !(session.whenOpen || askWhen);
  $("askPeople").hidden = !(session.whenOpen || askPeople);
  const lead = leadDays(chart);
  const out = `It starts ${lead === 1 ? "a day" : `${lead} days`} out`;
  const day = chart.ask.day ? dayName(chart.ask.day) : null;
  // "Tonight at 7" typed at 10:45 PM: say so, and pencil in tomorrow at the same time.
  const asked =
    chart.ask.day && chart.serveAt
      ? new Date(`${chart.ask.day}T${chart.serveAt}`)
      : null;
  const passed = askWhen && asked && asked < new Date();
  let note = "Give me the day you eat and the headcount. I'll adjust the plan.";
  if (passed) {
    note = `${timeLabel(chart.serveAt)} ${day} has passed. I penciled in tomorrow at the same time. ${askPeople ? "Confirm it, and tell me how many people." : "Confirm it or pick another time."}`;
  } else if (askWhen && day) {
    note = askPeople
      ? `Plan queued for ${day}. What time do you eat, and how many people?`
      : `Plan queued for ${day}. What time do you eat?`;
  } else if (needsDay(chart)) {
    note = askPeople
      ? `Plan queued. ${out}, so I need the day you eat, and how many people.`
      : `Plan queued. ${out}. Give me the day you eat and I'll date every step.`;
  } else if (askWhen && askPeople) {
    note = `Plan queued for ${chart.servings}. Two answers and I'll lock in the timing and the amounts: when you eat, and how many people.`;
  } else if (askWhen) {
    note = "Plan queued. When do you eat? I'll time every step to it.";
  } else if (askPeople) {
    note = `Plan queued for ${chart.servings}. How many people are eating?`;
  }
  $("whenNote").textContent = note;
  if (wasHidden) {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const pickDay = passed ? localDay(tomorrow) : chart.ask.day;
    fillWhen(
      "planDayInput",
      chart.mealAt ||
        (pickDay ? `${pickDay}T${chart.serveAt || "18:00"}` : null),
      chart.serveAt,
    );
    $("askPeopleInput").value = askPeople ? "" : String(chart.servings);
    $("askPeopleInput").placeholder = String(chart.servings);
  }
}

// The allergy banner stays up through the cook. When the model wrote no notes, the
// person's own words still show, so a restriction is never silent.
function renderNotes() {
  const chart = session.chart;
  const diet = chart.dietNotes.length
    ? chart.dietNotes
    : chart.diet
      ? [chart.diet]
      : [];
  $("dietBanner").classList.toggle("hidden", diet.length === 0);
  fillList("dietList", diet);
  const showAssumptions =
    session.stage === "plan" && chart.assumptions.length > 0;
  $("assumptionPanel").classList.toggle("hidden", !showAssumptions);
  fillList("assumptionList", chart.assumptions);
}

function prepWhen(item) {
  const when = ChompPlan.prepAt(session.chart, item);
  if (when) return dayTimeLabel(when);
  const time = item.time ? timeLabel(item.time) : "";
  const day =
    item.daysBefore === 0
      ? "Meal day"
      : item.daysBefore === 1
        ? "Day before"
        : `${item.daysBefore} days before`;
  return time ? `${day}, ${time}` : day;
}

function renderPrep() {
  const chart = session.chart;
  const items = chart.prep.filter((item) => item.kind !== "shop");
  const show = session.stage === "plan" && items.length > 0;
  $("prepPanel").classList.toggle("hidden", !show);
  const list = $("prepList");
  list.replaceChildren();
  if (!show) return;
  const now = new Date();
  items.forEach((item) => {
    const row = document.createElement("li");
    row.className = `prep-item kind-${item.kind}`;
    const when = document.createElement("span");
    when.className = "prep-when";
    when.textContent = prepWhen(item);
    const name = document.createElement("strong");
    name.textContent = item.name;
    row.append(when, name);
    const at = ChompPlan.prepAt(chart, item);
    if (at && at < now) {
      row.classList.add("is-past");
      const late = document.createElement("span");
      late.className = "prep-late";
      late.textContent = "This time has passed. Do it now.";
      row.append(late);
    }
    if (item.detail) {
      const detail = document.createElement("p");
      detail.textContent = item.detail;
      row.append(detail);
    }
    list.append(row);
  });
}

function renderClockLine() {
  const chart = session.chart;
  const span = ChompPlan.spanMinutes(chart);
  const parts = [
    `${chart.servings} servings${chart.ask.people ? " (assumed)" : ""}`,
  ];
  if (session.stage === "cook") {
    const start = new Date(session.startedAt);
    const minute = nowMinute();
    const plate = atMinute(start, span);
    parts.push(
      minute < 0
        ? `starts ${dayTimeLabel(start)}`
        : `${ChompPlan.formatDuration(minute)} in`,
      `eat around ${dayTimeLabel(plate)}`,
    );
    const serve = ChompPlan.serveDate(chart, start);
    if (chart.mealAt && serve && Math.abs(serve - plate) > 5 * 60000) {
      parts.push(`planned for ${dayTimeLabel(serve)}`);
    }
  } else {
    parts.push(`${ChompPlan.formatDuration(span)} of cooking`);
    if (needsDay(chart)) {
      if (chart.serveAt)
        parts.push(`eat at ${timeLabel(chart.serveAt)} on the day`);
    } else {
      const now = new Date();
      const serve = ChompPlan.serveDate(chart, now);
      if (serve) {
        const start = suggestedFrom(chart);
        if (start < now - 60000) {
          parts.push(
            "start now",
            `eat around ${dayTimeLabel(atMinute(now, span))}`,
          );
        } else {
          parts.push(
            `start ${dayTimeLabel(start)}`,
            `eat ${dayTimeLabel(serve)}`,
          );
        }
      }
    }
  }
  const clock = $("chartClock");
  clock.replaceChildren(
    ...parts.map((text) => {
      const chip = document.createElement("span");
      chip.textContent = text.charAt(0).toUpperCase() + text.slice(1);
      return chip;
    }),
  );
}

function renderChart() {
  const chart = session.chart;
  const root = $("timeChart");
  root.replaceChildren();
  $("dayHeading").classList.toggle("hidden", session.stage !== "plan");
  const span = Math.max(ChompPlan.spanMinutes(chart), 1);
  const start = viewStart();
  const minute = nowMinute();

  const axis = document.createElement("div");
  axis.className = "chart-axis";
  const tick = ChompPlan.axisTick(span);
  for (let mark = 0; mark <= span; mark += tick) {
    const label = document.createElement("span");
    const at = mark / span;
    label.style.left = `${at * 100}%`;
    if (at > 0.85) label.className = "at-end";
    label.textContent = clockLabel(atMinute(start, mark));
    axis.append(label);
  }
  root.append(axis);

  const steps = [...chart.steps].sort((a, b) => a.startMinute - b.startMinute);
  const lanes = [];
  const grouped = new Map();
  steps.forEach((step) => {
    if (!grouped.has(step.lane)) {
      grouped.set(step.lane, []);
      lanes.push(step.lane);
    }
    grouped.get(step.lane).push(step);
  });

  lanes.forEach((lane) => {
    const block = document.createElement("section");
    block.className = "lane";
    const heading = document.createElement("h3");
    heading.textContent = lane;
    block.append(heading);
    grouped.get(lane).forEach((step) => {
      const row = document.createElement("div");
      row.className = "step-row";
      if (session.stage === "plan") {
        const picked = session.pickedStep === step.id;
        row.classList.add("is-pickable");
        row.classList.toggle("is-picked", picked);
        row.dataset.step = step.id;
        row.tabIndex = 0;
        row.setAttribute("role", "button");
        row.setAttribute("aria-pressed", picked ? "true" : "false");
        row.setAttribute(
          "aria-label",
          `${step.name}, ${ChompPlan.formatDuration(step.durationMinutes)}`,
        );
        const choose = () => pickStep(step.id);
        row.addEventListener("click", choose);
        row.addEventListener("keydown", (event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          choose();
        });
      }
      const copy = document.createElement("div");
      copy.className = "step-copy";
      const name = document.createElement("div");
      name.className = "step-name";
      name.textContent = step.name;
      const length = document.createElement("span");
      length.className = "step-length";
      length.textContent = ChompPlan.formatDuration(step.durationMinutes);
      name.append(length);
      const test = document.createElement("div");
      test.className = "step-test";
      test.textContent = `Done when ${step.doneTest.charAt(0).toLowerCase()}${step.doneTest.slice(1)}`;
      copy.append(name, test);

      const track = document.createElement("div");
      track.className = "track";
      const bar = document.createElement("div");
      const status = session.stage === "cook" ? statusOf(step) : "planned";
      bar.className = `bar ${status}`;
      bar.style.left = `${(step.startMinute / span) * 100}%`;
      bar.style.width = `${Math.max((step.durationMinutes / span) * 100, 1.2)}%`;
      bar.title = `${step.name}. ${ChompPlan.formatDuration(step.durationMinutes)}.`;
      track.append(bar);
      step.cues.forEach((cue) => {
        const clue = document.createElement("div");
        clue.className = "cue-mark";
        clue.style.left = `${((step.startMinute + cue.afterMinutes) / span) * 100}%`;
        clue.title = cue.text;
        track.append(clue);
      });
      if (minute !== null) {
        const line = document.createElement("div");
        line.className = "now-line";
        line.style.left = `${Math.min(100, Math.max(0, (minute / span) * 100))}%`;
        track.append(line);
      }
      row.append(copy, track);
      block.append(row);
      // A tapped step explains itself right where the finger is, not in a card off screen.
      if (session.stage === "plan" && session.pickedStep === step.id) {
        block.append(stepDetail(step));
      }
    });
    root.append(block);
  });

  renderStepList();
}

function stepDetail(step) {
  const box = document.createElement("div");
  box.className = "step-detail";
  box.setAttribute("aria-live", "polite");
  const say = document.createElement("p");
  say.className = "step-detail-say";
  say.textContent = step.nudge || step.name;
  const when = document.createElement("p");
  when.textContent = `${ChompPlan.formatDuration(step.durationMinutes)}, starting ${clockLabel(atMinute(viewStart(), step.startMinute))}.`;
  box.append(say);
  if (step.adds.length) box.append(addsList(step));
  box.append(when);
  if (step.tip) {
    const tip = document.createElement("p");
    tip.className = "step-detail-tip";
    tip.textContent = step.tip;
    box.append(tip);
  }
  return box;
}

function waitingNote(step) {
  const blocker = ChompPlan.blockedBy(session.chart, step, session.marks);
  if (blocker && nowMinute() >= step.startMinute)
    return `after ${blocker.name}`;
  return `at ${clockLabel(atMinute(new Date(session.startedAt), step.startMinute))}`;
}

function renderStepList() {
  const list = $("stepList");
  list.replaceChildren();
  if (session.stage !== "cook") return;
  session.chart.steps
    .slice()
    .sort((a, b) => a.startMinute - b.startMinute)
    .forEach((step) => {
      const status = statusOf(step);
      const row = document.createElement("div");
      row.className = `cook-step is-${status}`;
      const name = document.createElement("strong");
      name.textContent = step.name;
      const meta = document.createElement("span");
      meta.textContent =
        status === "waiting"
          ? `Waiting, ${waitingNote(step)}`
          : statusWord(status);
      row.append(name, meta);
      list.append(row);
    });
}

function statusWord(status) {
  if (status === "due") return "Up now";
  if (status === "running") return "Going";
  if (status === "late") return "Past its time";
  if (status === "done") return "Done";
  return "Waiting";
}

// The ingredients, tucked under the timeline: what the meal uses, for checking and copying.
// Chomptron's job is the timing; this isn't a shopping trip.
function renderNeed() {
  const panel = $("needPanel");
  const products = session.chart.products;
  const show = session.stage === "plan" && products.length > 0;
  panel.classList.toggle("hidden", !show);
  if (!show) return;
  $("needCount").textContent = String(products.length);
  $("productList").replaceChildren(
    ...products
      .slice()
      .sort(
        (a, b) =>
          ChompPlan.SECTIONS.indexOf(a.section) -
          ChompPlan.SECTIONS.indexOf(b.section),
      )
      .map((product) => {
        const row = document.createElement("li");
        row.className = "product-row";
        const name = document.createElement("span");
        name.className = "product-name";
        name.textContent = product.name;
        row.append(name);
        if (product.amount) {
          const amount = document.createElement("span");
          amount.className = "product-amount";
          amount.textContent = product.amount;
          row.append(amount);
        }
        return row;
      }),
  );
}

function ingredientsText() {
  const chart = session.chart;
  return [
    `${chart.title}: ingredients`,
    ...chart.products.map(
      (item) => `- ${item.name}${item.amount ? ` (${item.amount})` : ""}`,
    ),
  ].join("\n");
}

function copyIngredients() {
  if (!session.chart) return;
  const text = ingredientsText();
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(
      () => showToast("Ingredients copied."),
      () => showToast("Copy didn't work. Select the list and copy it."),
    );
  } else {
    showToast("Copy didn't work. Select the list and copy it.");
  }
}

function lowerFirst(text) {
  return text ? text.charAt(0).toLowerCase() + text.slice(1) : "";
}

// What chomptron says right now: one card per step that needs you, each with its own button.
// "2 tsp paprika · 1 tsp oregano": what goes in at this step, so nothing gets looked up mid-cook.
function addsList(step) {
  const list = document.createElement("ul");
  list.className = "step-adds";
  list.setAttribute("aria-label", "What goes in");
  step.adds.forEach((line) => {
    const item = document.createElement("li");
    item.textContent = line;
    list.append(item);
  });
  return list;
}

function liveItem(step, status, minute, exact) {
  const item = document.createElement("li");
  item.className = `live-step is-${status}`;
  const copy = document.createElement("div");
  const meta = document.createElement("span");
  meta.className = "live-meta";
  const name = document.createElement("strong");
  name.textContent = step.name;
  const say = document.createElement("p");
  let action = null;
  if (status === "due") {
    meta.textContent = `${step.lane} · Up now`;
    say.textContent = step.nudge;
    action = ["Start", () => markRunning(step.id)];
  } else if (status === "running" || status === "late") {
    const left = step.startMinute + step.durationMinutes - minute;
    meta.textContent =
      status === "late"
        ? `${step.lane} · Past its time`
        : `${step.lane} · ${ChompPlan.formatDuration(left)} left`;
    const reached = step.cues.filter(
      (cue) => exact - step.startMinute >= cue.afterMinutes,
    );
    say.textContent = reached.length
      ? reached[reached.length - 1].text
      : `Done when ${lowerFirst(step.doneTest)}.`;
    action = ["Done", () => markDone(step.id)];
  } else {
    meta.textContent = `${step.lane} · Next, ${waitingNote(step)}`;
    say.textContent = step.nudge;
  }
  copy.append(meta, name, say);
  if (status !== "running" && status !== "late" && step.adds.length) {
    copy.append(addsList(step));
  }
  item.append(copy);
  if (action) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "step-action";
    button.textContent = action[0];
    button.setAttribute("aria-label", `${action[0]} ${step.name}`);
    button.addEventListener("click", action[1]);
    item.append(button);
  }
  return item;
}

function renderLive() {
  const card = $("nudgeCard");
  const cooking = session.stage === "cook";
  card.classList.toggle("hidden", !cooking);
  if (!cooking) return;
  const minute = nowMinute();
  const exact = exactMinute();
  const steps = session.chart.steps;
  const order = { due: 0, late: 1, running: 2 };
  const active = steps
    .map((step) => ({ step, status: statusOf(step) }))
    .filter((entry) => entry.status in order)
    .sort(
      (a, b) =>
        order[a.status] - order[b.status] ||
        a.step.startMinute - b.step.startMinute,
    );
  const items = active.map(({ step, status }) =>
    liveItem(step, status, minute, exact),
  );
  const needsYou = active.some((entry) => entry.status !== "running");
  if (!needsYou && minute >= 0) {
    const next = steps
      .filter((step) => statusOf(step) === "waiting")
      .sort((a, b) => a.startMinute - b.startMinute)[0];
    if (next) items.push(liveItem(next, "waiting", minute, exact));
  }
  $("liveSteps").replaceChildren(...items);
  $("liveStatus").textContent = liveLine(minute, active);
  const tip = ChompPlan.activeTip(session.chart, minute, session.marks);
  $("tipText").textContent = tip ? `Tip: ${tip}` : "";
  $("tipText").hidden = !tip;
  const sound = soundOn();
  $("soundBtn").textContent = sound ? "Sound on" : "Sound off";
  $("soundBtn").setAttribute("aria-pressed", sound ? "true" : "false");
}

function liveLine(minute, active) {
  if (minute < 0)
    return `Clock starts ${dayTimeLabel(new Date(session.startedAt))}.`;
  if (finished()) return "Cook complete. Plates up.";
  const due = active.filter((entry) => entry.status === "due").length;
  const late = active.filter((entry) => entry.status === "late").length;
  if (due > 1) return `${due} steps. Start them now.`;
  if (due === 1) return "Your move. Start this now.";
  if (late)
    return "Over time. Tap Done when it's done, or I'll shift the rest.";
  const heads = soundOn() ? "I'll chime" : "I'll flag it here";
  return `On schedule. ${heads} when you're needed.`;
}

function cookIsSoon(chart) {
  return suggestedFrom(chart) - Date.now() <= 2 * 3600000;
}

function renderActions() {
  const primary = $("primaryAction");
  const shift = $("shiftBtn");
  const cooking = session.stage === "cook";
  const late =
    cooking && session.chart.steps.some((step) => statusOf(step) === "late");
  const soon = !cooking && cookIsSoon(session.chart);
  shift.classList.toggle("hidden", !late);
  primary.classList.toggle("hidden", cooking);
  primary.classList.toggle("is-early", !cooking && !soon);
  primary.textContent = soon ? "Start cooking now" : "Start the clock early";
  primary.onclick = cooking ? null : beginCook;
  document.querySelector(".new-plan").textContent =
    cooking && !finished() ? "Leave this cook" : "Start a new plan";
}

function moveNowLine() {
  if (!session.chart || session.stage !== "cook") return;
  const span = Math.max(ChompPlan.spanMinutes(session.chart), 1);
  const minute = nowMinute();
  document.querySelectorAll(".now-line").forEach((line) => {
    line.style.left = `${Math.min(100, Math.max(0, (minute / span) * 100))}%`;
  });
}

// A finished plan to look at before typing anything. It opens like a shared plan and is
// only saved if the person starts cooking it.
async function openExample() {
  try {
    const response = await fetch("/examples/roast-chicken.json");
    if (!response.ok) throw new Error("missing");
    const chart = await response.json();
    // Dated so it reads like a real plan: tomorrow at 6, or the day after once tonight's
    // 7 PM dry brine has already passed.
    const day = new Date();
    day.setDate(day.getDate() + (day.getHours() >= 19 ? 2 : 1));
    chart.mealAt = `${localDay(day)}T${chart.serveAt}`;
    session.id = null;
    session.request = null;
    session.sourceText = "Example: roast chicken dinner";
    RecipeManager.currentRecipeId = null;
    openPlan(chart, "plan");
    track("example_opened");
  } catch {
    showError("The example didn't load. Check your connection.");
  }
}

function openSharedPlan() {
  const match = location.hash.match(/^#plan=(.+)$/);
  if (!match) return;
  try {
    const chart = decodeSharePayload(decodeURIComponent(match[1]));
    session.request = null;
    if (!chart || !chart.steps) throw new Error("No plan in the link.");
    const shape = (plan) =>
      JSON.stringify([
        plan.title,
        (plan.steps || []).map((step) => [step.name, step.startMinute]),
      ]);
    const saved = RecipeManager.getRecipes().find(
      (record) => record.chart && shape(record.chart) === shape(chart),
    );
    if (saved) {
      RecipeManager.currentRecipeId = saved.id;
      showStoredChart(saved);
    } else {
      receiveChart(chart);
    }
  } catch (error) {
    showError("That share link could not be read.");
  }
}

document.addEventListener("DOMContentLoaded", () => {
  $("planDayInput").addEventListener("change", (event) =>
    whenDayChanged(event.target),
  );
  setupKitchen();
  $("ingredients").addEventListener("input", renderInputKind);
  $("tweaksInput").addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      submitGuide();
    }
  });
  document
    .querySelectorAll(".kind-pill")
    .forEach((pill) =>
      pill.addEventListener("click", () => pickKind(pill.dataset.kind)),
    );
  renderInputKind();
  openSharedPlan();
});
