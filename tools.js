// What sits around a plan: a calendar file for the days before, running the cook from
// across the room (big screen, voice), and a look back once the food is out. guide.js calls renderTools() on every render.

function renderTools() {
  const chart = session.chart;
  const planning = session.stage === "plan" && chart;
  const cooking = session.stage === "cook" && chart;
  $("calendarBtn").classList.toggle("hidden", !planning || !chart.mealAt);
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
  renderVerdict("reviewVerdict");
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
  const list = [...lessons, ...kept].slice(0, 4);
  localStorage.setItem("chomptron_lessons", JSON.stringify(list));
  if (window.Cloud) Cloud.saveSetting("lessons", list);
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
