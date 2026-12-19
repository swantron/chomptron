// What sits around a plan: a calendar file for the days before, a picture of the chart to
// share, running the cook from across the room (big screen, voice), and a look back once
// the food is out. guide.js calls renderTools() on every render.

// The dish colors, matching .dish-0 to .dish-5 in styles.css.
// Steps for the whole meal on a menu (heating the oven, carving) are neutral.
const SHARED_COLOR = "#9a8a7e";
const DISH_COLORS = [
  "#f06a1d",
  "#2f7dd1",
  "#2e9b5f",
  "#9b59b6",
  "#c99412",
  "#d9466f",
];

function renderTools() {
  const chart = session.chart;
  const planning = session.stage === "plan" && chart;
  const cooking = session.stage === "cook" && chart;
  $("calendarBtn").classList.toggle("hidden", !planning || !chart.mealAt);
  $("imageBtn").hidden = !chart || Boolean(cooking);
  if (!cooking) {
    document.body.classList.remove("big-screen");
    stopVoice();
  }
  $("bigScreenBtn").textContent = document.body.classList.contains("big-screen")
    ? "Exit big screen"
    : "Big screen";
  $("voiceBtn").hidden = !Recognition;
  $("voiceBtn").textContent = voiceOn ? "Voice: listening" : "Voice: off";
  $("voiceBtn").setAttribute("aria-pressed", voiceOn ? "true" : "false");
  renderReview();
}

function fileName(title) {
  return (
    String(title || "plan")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "plan"
  );
}

function download(blob, name) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

// ---------- Calendar ----------

// The thaw, the brine, the start and the meal as calendar events with a reminder each.
function addToCalendar() {
  const chart = session.chart;
  if (!chart) return;
  const stamp = new Date()
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d+/, "");
  const file = ChompPlan.calendarFile(chart, stamp);
  if (!file) {
    showToast("Pick the day you eat first.");
    openWhenPanel();
    return;
  }
  download(
    new Blob([file], { type: "text/calendar" }),
    `${fileName(chart.title)}.ics`,
  );
  showToast("Calendar file saved. Open it to add the reminders.");
}

// ---------- Chart image ----------

// The plan as a picture: title, when it lands, every step as a bar in its dish's color,
// the kitchen's busiest gear, and chomptron.com in the corner.
async function saveChartImage() {
  const chart = session.chart;
  if (!chart) return;
  const canvas = drawChart(chart, await loadFace());
  const blob = await new Promise((done) => canvas.toBlob(done, "image/png"));
  if (!blob) {
    showToast("The picture didn't render.");
    return;
  }
  const name = `${fileName(chart.title)}-plan.png`;
  const file = new File([blob], name, { type: "image/png" });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: chart.title });
      return;
    } catch (error) {
      if (error && error.name === "AbortError") return;
    }
  }
  download(blob, name);
  showToast("Picture saved.");
}

function loadFace() {
  return new Promise((done) => {
    const face = new Image();
    face.onload = () => done(face);
    face.onerror = () => done(null);
    face.src = "/chomptron_192x192.png";
  });
}

function drawChart(chart, face) {
  const steps = [...chart.steps].sort((a, b) => a.startMinute - b.startMinute);
  const span = Math.max(ChompPlan.spanMinutes(chart), 1);
  const slack = ChompPlan.slackOf(chart);
  const menu = chart.dishes.length > 1;
  // Only dishes cooked on the day get a color; a dessert made ahead has no bars.
  const cooked = chart.dishes.filter((dish) =>
    steps.some((step) => step.dish === dish.id),
  );
  const width = 1200;
  const left = 56;
  const labelWidth = 380;
  const barLeft = left + labelWidth + 20;
  const barWidth = width - barLeft - left;
  const rowHeight = 40;
  // The legend wraps; measure it before laying out the page.
  const measure = document.createElement("canvas").getContext("2d");
  measure.font = '600 20px system-ui, -apple-system, "Segoe UI", sans-serif';
  const legendLines = [];
  if (menu) {
    let line = [];
    let used = 0;
    cooked.forEach((dish) => {
      const w = measure.measureText(dish.name).width + 56;
      if (used + w > width - left * 2 && line.length) {
        legendLines.push(line);
        line = [];
        used = 0;
      }
      line.push(dish);
      used += w;
    });
    if (line.length) legendLines.push(line);
  }
  const legendHeight = legendLines.length * 34 + (menu ? 14 : 0);
  const top = 200 + legendHeight;
  const height = top + steps.length * rowHeight + 110;
  const canvas = document.createElement("canvas");
  const scale = 2;
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext("2d");
  ctx.scale(scale, scale);
  const font = (size, weight = 400) =>
    `${weight} ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`;

  ctx.fillStyle = "#fffaf5";
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "#f06a1d";
  ctx.fillRect(0, 0, width, 8);

  ctx.fillStyle = "#2b1d14";
  ctx.font = font(44, 800);
  ctx.fillText(fit(ctx, chart.title, width - left * 2), left, 82);
  const facts = [
    `${chart.servings} servings`,
    `${ChompPlan.formatDuration(span)} of cooking`,
  ];
  const meal = ChompPlan.mealDate(chart);
  if (meal) facts.push(`Eat ${dayTimeLabel(meal)}`);
  ctx.font = font(24, 500);
  ctx.fillStyle = "#6b5444";
  ctx.fillText(facts.join("  ·  "), left, 124);

  ctx.font = font(20, 600);
  legendLines.forEach((line, row) => {
    let x = left;
    const y = 166 + row * 34;
    line.forEach((dish) => {
      const index = chart.dishes.indexOf(dish);
      ctx.fillStyle = DISH_COLORS[index % 6];
      ctx.beginPath();
      ctx.arc(x + 8, y, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#2b1d14";
      ctx.fillText(dish.name, x + 24, y + 7);
      x += ctx.measureText(dish.name).width + 56;
    });
  });

  // Axis: clock times when the plan has a meal time, minutes in otherwise.
  const start = meal ? new Date(meal.getTime() - span * 60000) : null;
  // The same folded time as the chart: a long wait is a short hatched break.
  const folded = ChompPlan.timeScale(chart);
  const xOf = (minute) => barLeft + folded.at(minute) * barWidth;
  const tick = ChompPlan.axisTick(folded.visible);
  ctx.font = font(18, 500);
  ctx.fillStyle = "#8a7060";
  ctx.strokeStyle = "#eadfd5";
  ctx.lineWidth = 1;
  folded.folds.forEach((fold) => {
    const x = xOf(fold.from);
    const w = xOf(fold.to) - x;
    ctx.save();
    ctx.fillStyle = "#f1e7de";
    ctx.fillRect(x, top - 14, w, steps.length * rowHeight + 14);
    const label = `⋯ ${ChompPlan.formatDuration(fold.minutes)}`;
    ctx.fillStyle = "#8a7060";
    ctx.fillText(label, x + w / 2 - ctx.measureText(label).width / 2, top - 24);
    ctx.restore();
  });
  for (let mark = 0; mark <= span; mark += tick) {
    if (folded.folded(mark)) continue;
    const x = xOf(mark);
    const label = start
      ? clockLabel(new Date(start.getTime() + mark * 60000))
      : mark
        ? `+${ChompPlan.formatDuration(mark)}`
        : "Start";
    ctx.beginPath();
    ctx.moveTo(x, top - 14);
    ctx.lineTo(x, top + steps.length * rowHeight);
    ctx.stroke();
    const w = ctx.measureText(label).width;
    // A time that would touch a fold's label keeps its line and drops its words.
    const crowded = folded.folds.some((fold) => {
      const middle = (xOf(fold.from) + xOf(fold.to)) / 2;
      const half =
        ctx.measureText(`⋯ ${ChompPlan.formatDuration(fold.minutes)}`).width /
        2;
      return Math.abs(x - middle) < half + w / 2 + 12;
    });
    if (!crowded) {
      ctx.fillText(label, Math.min(x - w / 2, width - left - w), top - 24);
    }
  }

  steps.forEach((step, index) => {
    const y = top + index * rowHeight;
    ctx.font = font(20, 600);
    ctx.fillStyle = "#2b1d14";
    ctx.fillText(fit(ctx, step.name, labelWidth), left, y + 26);
    const dish = chart.dishes.findIndex((d) => d.id === step.dish);
    const x = xOf(step.startMinute);
    const w = Math.max(xOf(step.startMinute + step.durationMinutes) - x, 6);
    ctx.fillStyle = !menu
      ? "#f06a1d"
      : dish >= 0
        ? DISH_COLORS[dish % 6]
        : SHARED_COLOR;
    roundRect(ctx, x, y + 8, w, 24, 6);
    ctx.fill();
    if (slack[step.id] === 0) {
      ctx.strokeStyle = "#2b1d14";
      ctx.lineWidth = 2;
      roundRect(ctx, x, y + 8, w, 24, 6);
      ctx.stroke();
    }
    if (step.ovenF && w > 60) {
      ctx.font = font(16, 700);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(`${step.ovenF}°`, x + 8, y + 26);
    }
  });

  const foot = top + steps.length * rowHeight + 50;
  ctx.font = font(18, 500);
  ctx.fillStyle = "#8a7060";
  ctx.fillText("Outlined bars set dinner time.", left, foot);
  ctx.font = font(24, 800);
  ctx.fillStyle = "#f06a1d";
  const brand = "chomptron.com";
  const brandWidth = ctx.measureText(brand).width;
  ctx.fillText(brand, width - left - brandWidth, foot + 4);
  if (face) {
    ctx.drawImage(face, width - left - brandWidth - 52, foot - 30, 42, 42);
  }
  return canvas;
}

function fit(ctx, text, max) {
  if (ctx.measureText(text).width <= max) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > max) {
    cut = cut.slice(0, -1);
  }
  return `${cut.trim()}…`;
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

// ---------- Big screen ----------

// The cook card, huge, for a tablet or a TV across the kitchen.
function toggleBigScreen() {
  const on = document.body.classList.toggle("big-screen");
  if (on && document.documentElement.requestFullscreen) {
    document.documentElement.requestFullscreen().catch(() => {});
  } else if (!on && document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
  }
  renderTools();
  window.scrollTo({ top: 0 });
}

// Escape or a system gesture can drop the browser out of fullscreen; the big layout stays
// until the cook taps Exit big screen, so the kitchen screen doesn't snap back to the chart.

// ---------- Voice ----------

// Hands covered in flour: "done", "start" and "what's next" work out loud, and chomptron
// reads each step as it comes up. The browser does the listening; nothing is sent to
// chomptron.
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let voiceOn = false;
let listener = null;

function toggleVoice() {
  if (voiceOn) {
    stopVoice();
    renderTools();
    return;
  }
  if (!Recognition) return;
  voiceOn = true;
  listen();
  speak("I'm listening. Say done, start, or what's next.");
  renderTools();
}

function listen() {
  if (!voiceOn || listener) return;
  try {
    listener = new Recognition();
    listener.lang = navigator.language || "en-US";
    listener.continuous = true;
    listener.interimResults = false;
    listener.onresult = (event) => {
      const result = event.results[event.results.length - 1];
      if (result && result.isFinal) heard(result[0].transcript);
    };
    listener.onerror = (event) => {
      if (
        event.error === "not-allowed" ||
        event.error === "service-not-allowed"
      ) {
        stopVoice();
        showToast(
          "Voice needs the microphone. Allow it in the browser to use it.",
        );
        renderTools();
      }
    };
    // Browsers stop listening after a quiet spell; pick it back up while voice is on.
    listener.onend = () => {
      listener = null;
      if (voiceOn) setTimeout(listen, 300);
    };
    listener.start();
  } catch (error) {
    listener = null;
  }
}

function stopVoice() {
  voiceOn = false;
  if (listener) {
    const old = listener;
    listener = null;
    old.onend = null;
    try {
      old.stop();
    } catch (error) {
      // Already stopped.
    }
  }
}

function speak(text) {
  if (!("speechSynthesis" in window) || !text) return;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(new SpeechSynthesisUtterance(text));
}

function stepsIn(...statuses) {
  return session.chart.steps
    .filter((step) => statuses.includes(statusOf(step)))
    .sort((a, b) => a.startMinute - b.startMinute);
}

function heard(words) {
  if (session.stage !== "cook" || !session.chart) return;
  const text = String(words || "").toLowerCase();
  if (/\b(done|finished|ready)\b/.test(text)) {
    const step = stepsIn("late", "running")[0];
    if (!step) return speak("Nothing is cooking right now.");
    markDone(step.id);
    return speak(`Done: ${step.name}.`);
  }
  if (/\b(start|starting|go|begin)\b/.test(text)) {
    const step = stepsIn("due")[0];
    if (!step) return speak("Nothing is up yet.");
    markRunning(step.id);
    return speak(
      `Started: ${step.name}. Done when ${lowerFirst(step.doneTest)}.`,
    );
  }
  if (/\b(next|now|repeat|again|status)\b/.test(text)) {
    const up = stepsIn("due", "late")[0];
    if (up) return speak(`${up.name}. ${up.nudge}`);
    const coming = stepsIn("waiting")[0];
    if (coming) {
      const at = atMinute(new Date(session.startedAt), coming.startMinute);
      return speak(`Next: ${coming.name} at ${clockLabel(at)}.`);
    }
    return speak("That's everything. Plates up.");
  }
}

// What chimed, read out: a step coming up, a cue inside one, or a step past its time.
function speakAlerts(keys) {
  if (!voiceOn || !session.chart) return;
  const lines = keys.map((key) => {
    const [kind, id, cue] = key.split(":");
    const step = session.chart.steps.find((s) => s.id === id);
    if (!step) return "";
    if (kind === "due") {
      return `${step.nudge}${step.adds.length ? ` You need ${step.adds.join(", ")}.` : ""}`;
    }
    if (kind === "late")
      return `${step.name} is past its time. Done when ${lowerFirst(step.doneTest)}.`;
    if (kind === "cue") return (step.cues[Number(cue)] || {}).text || "";
    return "";
  });
  speak(lines.filter(Boolean).join(" "));
}

// ---------- After the cook ----------

// Planned against what happened, and what this kitchen taught the next plan.
function renderReview() {
  const panel = $("reviewPanel");
  const show = session.stage === "cook" && session.chart && finished();
  panel.classList.toggle("hidden", !show);
  if (!show) return;
  const review = ChompPlan.reviewOf(session.chart, session.log);
  let lead = "Cook complete.";
  if (review.late !== null) {
    if (review.late > 2)
      lead = `Dinner landed ${review.late} min after the plan.`;
    else if (review.late < -2)
      lead = `Dinner landed ${-review.late} min early.`;
    else lead = "Dinner landed on time.";
  }
  $("reviewLead").textContent = lead;
  $("reviewList").replaceChildren(
    ...review.notable.slice(0, 4).map((row) => {
      const item = document.createElement("li");
      item.textContent = `${row.step.name}: planned ${ChompPlan.formatDuration(row.planned)}, took ${ChompPlan.formatDuration(row.took)}.`;
      return item;
    }),
  );
  const lessons = review.lessons;
  $("reviewLesson").textContent = lessons.length
    ? `Noted for next time: ${lessons
        .map(
          (l) =>
            `${gearName(l.uses)} ran ${Math.abs(l.percent)}% ${l.percent > 0 ? "long" : "short"}`,
        )
        .join(", ")}. Your next plan allows for it.`
    : review.rows.length && !review.notable.length
      ? "Your kitchen ran to plan. Nothing to adjust."
      : "";
  if (!session.reviewed) {
    session.reviewed = true;
    if (lessons.length) saveLessons(lessons);
    // The recipe's cook log: the day, the headcount, and how this cook ran.
    if (session.book) {
      logCook({
        at: session.startedAt,
        day: localDay(new Date(session.startedAt)),
        people: session.chart.servings,
        timed: true,
        late: review.late,
        steps: review.notable.slice(0, 3).map((row) => ({
          name: row.step.name,
          planned: row.planned,
          took: row.took,
        })),
      });
    }
  }
  renderPencils(review);
}

// A step that ran well past or short of the book's time, offered as a pencil mark on that time
// in the book. The cook decides; nothing is written in the book without a tap.
function renderPencils(review) {
  const panel = $("pencilPanel");
  const lines = session.book ? ChompBook.parseBook(session.book.text) : [];
  const day = session.startedAt ? new Date(session.startedAt) : new Date();
  const offers = session.book
    ? ChompBook.proposePencils(
        lines,
        session.chart,
        review,
        session.bookMarks,
        localDay(day),
        day.toLocaleDateString(undefined, { month: "short", day: "numeric" }),
      ).filter((offer) => !session.skippedPencils.has(offer.id))
    : [];
  panel.hidden = !offers.length;
  $("pencilList").replaceChildren(
    ...offers.map((offer) => {
      const item = document.createElement("li");
      const text = document.createElement("p");
      text.textContent = `${offer.note} The recipe says ${offer.printed}.`;
      const yes = document.createElement("button");
      yes.type = "button";
      yes.className = "btn-secondary";
      yes.textContent = `Pencil in ${offer.value}`;
      yes.addEventListener("click", () => {
        session.bookMarks = ChompBook.normalizeMarks(
          [...session.bookMarks, offer],
          lines,
        );
        rememberChart();
        showToast("Penciled into the recipe. The book's time stays beside it.");
        render();
      });
      const no = document.createElement("button");
      no.type = "button";
      no.className = "link-btn";
      no.textContent = "Not this time";
      no.addEventListener("click", () => {
        session.skippedPencils.add(offer.id);
        render();
      });
      item.append(text, yes, " ", no);
      return item;
    }),
  );
}

function gearName(uses) {
  if (uses === "burner") return "the stove";
  const item = ChompPlan.KITCHEN.find((entry) => entry.id === uses);
  return item ? `the ${item.label.toLowerCase()}` : uses;
}

function readLessons() {
  try {
    const saved = JSON.parse(localStorage.getItem("chomptron_lessons"));
    return Array.isArray(saved) ? saved.slice(0, 4) : [];
  } catch (error) {
    return [];
  }
}

// The newest measure for each piece of gear wins.
function saveLessons(lessons) {
  const kept = readLessons().filter(
    (old) => !lessons.some((fresh) => fresh.uses === old.uses),
  );
  localStorage.setItem(
    "chomptron_lessons",
    JSON.stringify([...lessons, ...kept].slice(0, 4)),
  );
}

// Same meal, another day: a fresh copy of the plan, ready for a new date and headcount.
function cookAgain() {
  const chart = session.chart;
  if (!chart) return;
  const copy = {
    ...chart,
    mealAt: null,
    ask: { ...chart.ask, when: true, day: null },
  };
  stopClock();
  session.id = null;
  openPlan(copy, "plan");
  rememberChart();
  openWhenPanel();
}
