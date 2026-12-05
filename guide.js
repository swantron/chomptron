// Three ways in, one chart, one runner.
// build: a goal becomes a chart, then you cook it.
// plan: a recipe post becomes a chart you can stop and look at.
// guide: a recipe post becomes a chart and opens the runner.

const MODES = {
  build: {
    label: "What do you want to cook?",
    placeholder: "Thanksgiving dinner at home for 8, on the table at 4:00",
    hint: "Ctrl + Enter to build the chart",
    action: "Build the chart",
    endpoint: "/api/plan/build",
    field: "goal",
    empty: "Say what you want to cook.",
    stage: "need",
  },
  plan: {
    label: "Paste the recipe",
    placeholder: "Paste the post, including the ingredient list and the steps",
    hint: "Ctrl + Enter to make the plan",
    action: "Make the plan",
    endpoint: "/api/plan/translate",
    field: "recipe",
    empty: "Paste a recipe first.",
    stage: "plan",
  },
  guide: {
    label: "Paste the recipe",
    placeholder: "Paste the post, including the ingredient list and the steps",
    hint: "Ctrl + Enter to start the guide",
    action: "Guide me through it",
    endpoint: "/api/plan/translate",
    field: "recipe",
    empty: "Paste a recipe first.",
    stage: "need",
  },
};

const session = {
  mode: "build",
  stage: "start",
  chart: null,
  startedAt: null,
  marks: {},
  id: null,
  sourceText: "",
  timer: null,
  signature: "",
  shifting: false,
};

function $(id) {
  return document.getElementById(id);
}

function setMode(mode) {
  if (!MODES[mode]) return;
  session.mode = mode;
  Object.keys(MODES).forEach((key) => {
    const button = $("mode" + key.charAt(0).toUpperCase() + key.slice(1));
    if (!button) return;
    const on = key === mode;
    button.classList.toggle("is-active", on);
    button.setAttribute("aria-pressed", on ? "true" : "false");
  });
  const copy = MODES[mode];
  $("sourceLabel").textContent = copy.label;
  $("ingredients").placeholder = copy.placeholder;
  $("ingredients-hint").textContent = copy.hint;
  $("generateBtn").textContent = copy.action;
}

function hideError() {
  const error = $("errorMessage");
  if (error) error.classList.add("hidden");
}

function localInputValue(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function readStartInput() {
  const value = $("startInput").value;
  if (!value) return new Date();
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? new Date() : date;
}

function viewStart() {
  if (session.stage === "cook" && session.startedAt)
    return new Date(session.startedAt);
  if ($("startInput") && $("startInput").value) return readStartInput();
  return ChompPlan.suggestedStart(session.chart, new Date());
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

function statusOf(step) {
  const minute = nowMinute();
  if (minute === null) return "waiting";
  return ChompPlan.stepStatus(step, minute, session.marks[step.id]);
}

function atMinute(start, minute) {
  return new Date(start.getTime() + minute * 60000);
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
  });
  updateFavoriteButton();
}

function showChartPanel(show) {
  $("chartPanel").classList.toggle("hidden", !show);
  $("startPanel").classList.toggle("hidden", show);
  document.body.classList.toggle("has-recipe", show);
}

function receiveChart(chart, stage) {
  session.chart = ChompPlan.normalizeChart(chart);
  session.stage = stage || "plan";
  session.marks = {};
  session.startedAt = null;
  session.signature = "";
  stopClock();
  hideError();
  $("loadingIndicator").classList.add("hidden");
  showChartPanel(true);
  const start = ChompPlan.suggestedStart(session.chart, new Date());
  $("startInput").value = localInputValue(start);
  $("servingInput").value = String(session.chart.servings);
  render();
  rememberChart();
  $("chartPanel").scrollIntoView({ behavior: "smooth", block: "start" });
}

function showStoredChart(record) {
  if (record && record.chart && record.chart.steps) {
    session.chart = ChompPlan.normalizeChart(record.chart);
    session.stage =
      record.guideStage === "cook" && record.startedAt ? "cook" : "plan";
    session.marks =
      record.marks && typeof record.marks === "object"
        ? { ...record.marks }
        : {};
    session.startedAt = record.startedAt || null;
    session.id = record.id;
    session.sourceText = record.ingredients || "";
    session.signature = "";
    hideError();
    $("loadingIndicator").classList.add("hidden");
    showChartPanel(true);
    const start = session.startedAt
      ? new Date(session.startedAt)
      : ChompPlan.suggestedStart(session.chart, new Date());
    $("startInput").value = localInputValue(start);
    $("servingInput").value = String(session.chart.servings);
    render();
    if (session.stage === "cook") startClock();
    return;
  }
  showChartPanel(true);
  $("chartTitle").textContent = record.recipeName || "Saved recipe";
  $("chartSummary").textContent = "";
  $("chartClock").textContent = "";
  $("nudgeCard").classList.add("hidden");
  $("timeChart").replaceChildren();
  $("stepList").replaceChildren();
  $("needPanel").classList.add("hidden");
  const note = document.createElement("p");
  note.textContent = record.recipe || "";
  $("timeChart").append(note);
  $("primaryAction").classList.add("hidden");
  $("shiftBtn").classList.add("hidden");
}

async function submitGuide() {
  const copy = MODES[session.mode];
  const text = $("ingredients").value.trim();
  if (!text) {
    showError(copy.empty);
    $("ingredients").focus();
    return;
  }
  hideError();
  $("loadingIndicator").classList.remove("hidden");
  $("loadingIndicator").querySelector("p").textContent =
    session.mode === "build"
      ? "Building the chart…"
      : "Translating the recipe…";
  $("generateBtn").disabled = true;
  session.sourceText = text;
  session.id = null;
  try {
    const response = await fetch(copy.endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ [copy.field]: text }),
    });
    const data = await response.json();
    if (!response.ok || !data.success) {
      throw new Error(data.error || "The plan could not be built.");
    }
    receiveChart(data.chart, copy.stage);
  } catch (error) {
    $("loadingIndicator").classList.add("hidden");
    showError(error.message || "The plan could not be built.");
  } finally {
    $("generateBtn").disabled = false;
  }
}

function cookThis() {
  if (!session.chart) return;
  session.stage = "need";
  render();
}

function syncNeedEdits() {
  if (!session.chart) return;
  const servings = Math.max(
    1,
    Math.min(
      40,
      Math.round(Number($("servingInput").value) || session.chart.servings),
    ),
  );
  session.chart.servings = servings;
  const boxes = $("productList").querySelectorAll("input[type='checkbox']");
  boxes.forEach((box) => {
    const product = session.chart.products.find(
      (item) => item.name === box.value,
    );
    if (product) product.have = box.checked;
  });
}

function beginCook() {
  if (!session.chart) return;
  syncNeedEdits();
  session.startedAt = readStartInput().getTime();
  session.stage = "cook";
  session.marks = {};
  session.signature = "";
  rememberChart();
  render();
  startClock();
}

function markRunning(id) {
  session.marks[id] = "running";
  rememberChart();
  render();
}

function markDone(id) {
  session.marks[id] = "done";
  rememberChart();
  render();
}

async function shiftChart() {
  if (!session.chart || session.shifting) return;
  const minute = nowMinute();
  if (minute === null) return;
  session.shifting = true;
  $("shiftBtn").disabled = true;
  hideError();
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
    showToast("Shifted the remaining bars on this phone.");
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
  const finished =
    session.chart &&
    session.stage === "cook" &&
    session.chart.steps.every((step) => statusOf(step) === "done");
  if (session.stage === "cook" && !finished) {
    const leave = confirm("Leave this cook? It stays in history.");
    if (!leave) return;
  }
  stopClock();
  session.stage = "start";
  session.chart = null;
  session.startedAt = null;
  session.marks = {};
  session.id = null;
  showChartPanel(false);
  hideError();
  $("ingredients").focus();
}

function stopClock() {
  if (session.timer) {
    clearInterval(session.timer);
    session.timer = null;
  }
}

function startClock() {
  stopClock();
  session.timer = setInterval(tick, 1000);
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

function buyNames() {
  return session.chart.products
    .filter((item) => !item.have)
    .map((item) => item.name);
}

function render() {
  const chart = session.chart;
  if (!chart) return;
  $("chartTitle").textContent = chart.title;
  $("chartSummary").textContent = chart.summary;
  renderClockLine();
  renderChart();
  renderNeed();
  renderLive();
  renderActions();
}

function renderClockLine() {
  const chart = session.chart;
  const start = viewStart();
  const span = ChompPlan.spanMinutes(chart);
  const plate = atMinute(start, span);
  const parts = [
    `${ChompPlan.formatDuration(span)} on the clock`,
    `plate around ${clockLabel(plate)}`,
  ];
  if (chart.serveAt) {
    const [hour, minute] = chart.serveAt.split(":").map(Number);
    const serve = new Date();
    serve.setHours(hour, minute, 0, 0);
    parts.push(`aimed at ${clockLabel(serve)}`);
  }
  if (session.stage === "cook") {
    const minute = nowMinute();
    parts.unshift(
      minute < 0
        ? `Starts in ${ChompPlan.formatDuration(-minute)}`
        : `${ChompPlan.formatDuration(minute)} in`,
    );
  }
  $("chartClock").textContent =
    `${chart.servings} servings · ${parts.join(" · ")}`;
}

function renderChart() {
  const chart = session.chart;
  const root = $("timeChart");
  root.replaceChildren();
  const span = Math.max(ChompPlan.spanMinutes(chart), 1);
  const start = viewStart();
  const minute = nowMinute();

  const axis = document.createElement("div");
  axis.className = "chart-axis";
  const tick = ChompPlan.axisTick(span);
  for (let mark = 0; mark <= span; mark += tick) {
    const label = document.createElement("span");
    label.style.left = `${(mark / span) * 100}%`;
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
      const copy = document.createElement("div");
      copy.className = "step-copy";
      const name = document.createElement("div");
      name.className = "step-name";
      name.textContent = step.name;
      const test = document.createElement("div");
      test.className = "step-test";
      test.textContent = step.doneTest;
      copy.append(name, test);
      if (step.cues.length) {
        const clue = document.createElement("div");
        clue.className = "step-test";
        clue.textContent = step.cues.map((cue) => cue.text).join(" ");
        copy.append(clue);
      }

      const track = document.createElement("div");
      track.className = "track";
      const bar = document.createElement("div");
      const status = session.stage === "cook" ? statusOf(step) : "planned";
      bar.className = `bar ${status}`;
      bar.style.left = `${(step.startMinute / span) * 100}%`;
      bar.style.width = `${Math.max((step.durationMinutes / span) * 100, 1.2)}%`;
      bar.title = `${step.name}. ${step.doneTest}. ${ChompPlan.formatDuration(step.durationMinutes)}.`;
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
    });
    root.append(block);
  });

  renderStepList();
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
      const label = document.createElement("div");
      const name = document.createElement("strong");
      name.textContent = step.name;
      const meta = document.createElement("span");
      meta.textContent = ` ${statusWord(status)} · ${step.doneTest}`;
      label.append(name, meta);
      row.append(label);
      if (status === "due") {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "step-action";
        button.textContent = "Start";
        button.addEventListener("click", () => markRunning(step.id));
        row.append(button);
      } else if (status === "running" || status === "late") {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "step-action";
        button.textContent = "Done";
        button.addEventListener("click", () => markDone(step.id));
        row.append(button);
      }
      list.append(row);
    });
}

function statusWord(status) {
  if (status === "due") return "Due";
  if (status === "running") return "Running";
  if (status === "late") return "Late";
  if (status === "done") return "Done";
  return "Waiting";
}

function renderNeed() {
  const panel = $("needPanel");
  const show = session.stage === "need";
  panel.classList.toggle("hidden", !show);
  if (!show) return;
  const list = $("productList");
  list.replaceChildren();
  session.chart.products.forEach((product) => {
    const label = document.createElement("label");
    label.className = "product-row";
    const box = document.createElement("input");
    box.type = "checkbox";
    box.value = product.name;
    box.checked = product.have !== false;
    box.addEventListener("change", () => {
      product.have = box.checked;
      renderBuyLine();
    });
    label.append(box, document.createTextNode(product.name));
    list.append(label);
  });
  renderBuyLine();
  const start = readStartInput();
  const plate = atMinute(start, ChompPlan.spanMinutes(session.chart));
  $("plateNote").textContent =
    `Starting then, you plate around ${clockLabel(plate)}.`;
}

function renderBuyLine() {
  const missing = buyNames();
  $("buyLine").textContent = missing.length
    ? `Buy before you start: ${missing.join(", ")}.`
    : "You have what this chart uses.";
}

function renderLive() {
  const card = $("nudgeCard");
  const cooking = session.stage === "cook";
  card.classList.toggle("hidden", !cooking);
  if (!cooking) return;
  const minute = nowMinute();
  const nudges = ChompPlan.dueNudges(session.chart, minute, session.marks);
  const cues =
    exactMinute() === null
      ? []
      : ChompPlan.activeCues(session.chart, exactMinute(), session.marks);
  const spoken = nudges.concat(cues);
  const tip = ChompPlan.activeTip(session.chart, minute, session.marks);
  $("liveStatus").textContent = liveLine(minute);
  $("nudgeText").textContent = spoken.join(" ");
  $("tipText").textContent = tip;
  $("nudgeText").hidden = spoken.length === 0;
  $("tipText").hidden = !tip;
}

function liveLine(minute) {
  if (minute < 0)
    return `The clock starts at ${clockLabel(new Date(session.startedAt))}.`;
  const steps = session.chart.steps;
  if (steps.every((step) => statusOf(step) === "done"))
    return "Plated. This cook is in history.";
  const due = steps.filter((step) => statusOf(step) === "due");
  if (due.length)
    return due.length === 1
      ? "One step is due."
      : `${due.length} steps are due.`;
  const late = steps.filter((step) => statusOf(step) === "late");
  if (late.length) return `${late[0].name} is past its time.`;
  const running = steps
    .filter((step) => statusOf(step) === "running")
    .sort(
      (a, b) =>
        a.startMinute + a.durationMinutes - (b.startMinute + b.durationMinutes),
    );
  if (running.length) {
    const step = running[0];
    const left = step.startMinute + step.durationMinutes - minute;
    return `${step.name} is running. ${ChompPlan.formatDuration(left)} left.`;
  }
  const waiting = steps
    .filter((step) => statusOf(step) === "waiting")
    .sort((a, b) => a.startMinute - b.startMinute);
  if (waiting.length) {
    return `Next is ${waiting[0].name} at ${clockLabel(atMinute(new Date(session.startedAt), waiting[0].startMinute))}.`;
  }
  return "The chart is quiet.";
}

function renderActions() {
  const primary = $("primaryAction");
  const shift = $("shiftBtn");
  const minute = nowMinute();
  const late =
    minute !== null &&
    session.chart.steps.some((step) => statusOf(step) === "late");
  shift.classList.toggle("hidden", !late);
  if (session.stage === "plan") {
    primary.classList.remove("hidden");
    primary.textContent = "Cook this";
    primary.onclick = cookThis;
  } else if (session.stage === "need") {
    primary.classList.remove("hidden");
    primary.textContent = "Start cooking";
    primary.onclick = beginCook;
  } else if (
    session.stage === "cook" &&
    session.chart.steps.every((step) => statusOf(step) === "done")
  ) {
    primary.classList.remove("hidden");
    primary.textContent = "Start over";
    primary.onclick = backToStart;
  } else {
    primary.classList.add("hidden");
    primary.onclick = null;
  }
}

function moveNowLine() {
  if (!session.chart || session.stage !== "cook") return;
  const span = Math.max(ChompPlan.spanMinutes(session.chart), 1);
  const minute = nowMinute();
  document.querySelectorAll(".now-line").forEach((line) => {
    line.style.left = `${Math.min(100, Math.max(0, (minute / span) * 100))}%`;
  });
}

function openSharedPlan() {
  const match = location.hash.match(/^#plan=(.+)$/);
  if (!match) return;
  try {
    const chart = decodeSharePayload(decodeURIComponent(match[1]));
    if (chart && chart.steps) receiveChart(chart, "plan");
  } catch (error) {
    showError("That share link could not be read.");
  }
}

document.addEventListener("DOMContentLoaded", () => {
  const startInput = $("startInput");
  if (startInput) {
    startInput.addEventListener("change", () => {
      if (session.stage === "need") {
        renderClockLine();
        renderChart();
        renderNeed();
      }
    });
  }
  const servings = $("servingInput");
  if (servings) {
    servings.addEventListener("input", () => {
      if (!session.chart) return;
      const count = Math.max(
        1,
        Math.min(40, Math.round(Number(servings.value) || 1)),
      );
      session.chart.servings = count;
      renderClockLine();
    });
  }
  openSharedPlan();
});
