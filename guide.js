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
  // The photo reader always writes "Ingredients" and "Steps" lines, however short the card.
  const sections =
    /^\s*ingredients:?\s*$/im.test(text) &&
    /^\s*(steps|method|directions|instructions):?\s*$/im.test(text);
  return (
    sections ||
    (lines.length >= 8 && (listed >= 4 || /ingredients/i.test(text)))
  );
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
  // Late steps a shift gave more time: step id to the minute it was given until.
  held: {},
  // Dishes waiting above the box for a menu, each what the box held when it was added.
  dishes: [],
  // When each step was really started and finished, in minutes on the cook's clock.
  log: {},
  // The recipe as it was given (book.js): { kind: "paste" | "photo" | "link", text, url }, or
  // null for a plan with no book (a meal name, a menu, an example, a share link).
  book: null,
  // The cook's marks on the book, and the marks the current plan was made with.
  bookMarks: [],
  marksPlanned: "",
  // The box holds text read from a photo, so the book it makes is a photo's.
  fromPhoto: false,
  // Pencil marks offered after a cook that the cook passed on.
  skippedPencils: new Set(),
  // Which page shows: the start screen, a recipe, or its timed plan.
  view: "start",
  // Steps the cook adds that the recipe doesn't have ("Sear it on the Blackstone").
  bookAdds: [],
  // The ingredient lines (by index) the cook has, while checking before a shop.
  have: [],
  checking: false,
  // The photos just read into the box, kept with the recipe when it's saved.
  pendingPhotos: null,
  // The open recipe's original photos, loaded from the photo store.
  photos: [],
  photosFor: null,
  // Every time the recipe was made, newest first: the day, and for a timed cook how it ran.
  cooks: [],
  // The recipe page as the ingredients and numbers ("glance") or the whole recipe ("full").
  // null lets the cook log decide: a recipe made twice opens at a glance.
  recipeMode: null,
  // The batch the glance scales the amounts to, kept with the recipe: 1 is as written.
  batch: 1,
};

function $(id) {
  return document.getElementById(id);
}

// What's in the box: a link to read, a pasted recipe, or a meal in the person's words.
// A link can carry notes around it ("for 6 on Sunday https://...").
function readInput(text) {
  // Words read from a photo are a recipe, however short, even with a link in them.
  if (session.fromPhoto && text.trim()) return { kind: "paste" };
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
  if (looksLikeRecipe(text)) return { kind: "paste" };
  // Short of a full recipe, the pill picked says which it is; with none, a few lines with
  // amounts on them are a card, and a sentence is a meal to draft.
  if (pickedPill === "describe") return { kind: "describe" };
  if (pickedPill === "paste") return { kind: "paste" };
  const lines = text.split("\n").filter((line) => line.trim());
  const amounts = lines.filter((line) =>
    /^\s*([-*•]\s*)?(\d|[½¼¾⅓⅔⅛])/.test(line),
  ).length;
  return { kind: lines.length >= 3 && amounts >= 2 ? "paste" : "describe" };
}

// Recipe sites that refuse every app. Saying so while the link is still in the box beats a
// failed save. The server names the same ones to assistants.
const BLOCKING_SITES = [
  "allrecipes.com",
  "seriouseats.com",
  "simplyrecipes.com",
  "budgetbytes.com",
];

function blocksApps(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return BLOCKING_SITES.some(
      (site) => host === site || host.endsWith(`.${site}`),
    );
  } catch {
    return false;
  }
}

function siteOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch (error) {
    return "that site";
  }
}

const DEFAULT_PLACEHOLDER = "Paste a recipe, or a link to one";
const KIND_EXAMPLES = {
  link: "Paste the link to any recipe page",
  paste: "Paste the ingredients and the steps",
  describe: "e.g. pulled pork sandwiches with tater tots for 6 on Sunday",
};

// Empty box: the last pill the person picked. Nothing is picked on a first visit, so the box
// doesn't look like a meal is already chosen; typing or pasting picks the pill.
let pickedKind = null;
// The pill the person tapped, which settles a box that could be either a short card or a meal.
let pickedPill = null;

// "Saving to: Mom's cookbook" above Save: picked once, it holds for every recipe saved after,
// so a cookbook photographed page by page lands on its shelf. Shown to someone with recipes
// already, or with one in the box; not for a draft or a menu.
let savePickKey = "";

function renderSavePick(kind) {
  const box = $("shelfPick");
  const show =
    !session.dishes.length && kind !== "describe" && kind !== "empty";
  const key = JSON.stringify([show, savingShelf(), allShelves()]);
  if (key === savePickKey) return;
  savePickKey = key;
  box.hidden = !show;
  box.replaceChildren();
  if (!show) return;
  box.append(
    "Saving to ",
    shelfPicker(
      savingShelf(),
      (name) => {
        setSavingShelf(name);
        savePickKey = "";
        renderSavePick(kind);
        box.querySelector("select").focus();
      },
      "Shelf to save to",
    ),
  );
}

function renderInputKind() {
  if (!$("ingredients").value.trim()) {
    session.fromPhoto = false;
    session.pendingPhotos = null;
  }
  renderPhotoCheck();
  const input = readInput($("ingredients").value);
  const kind = input.kind === "empty" ? pickedKind : input.kind;
  if (input.kind !== "empty") pickedKind = input.kind;
  document.querySelectorAll(".kind-pill").forEach((pill) => {
    const on = pill.dataset.kind === kind;
    pill.classList.toggle("is-on", on);
    pill.setAttribute("aria-pressed", on ? "true" : "false");
  });
  let line = "Start with one you already cook.";
  const blocked = input.kind === "link" && blocksApps(input.url);
  let action = "Save the recipe";
  if (blocked) {
    line = `${siteOf(input.url)} doesn't let apps read its recipes. Copy the recipe's text and paste it here, or take a photo or screenshot.`;
  } else if (input.kind === "link") {
    line = `Recipe on ${siteOf(input.url)}. I'll copy it here and keep the link to it.`;
  } else if (input.kind === "paste") {
    line = session.fromPhoto
      ? "Check the words against your photo, then save it."
      : "Recipe received. Save it, and cook from it whenever you like.";
    if (session.fromPhoto) action = "Looks right, save it";
  } else if (input.kind === "describe") {
    const text = $("ingredients").value;
    const missing = [
      ChompPlan.saysWhen(text) ? null : "the day",
      ChompPlan.saysPeople(text) ? null : "the headcount",
    ].filter(Boolean);
    line = `No recipe? I'll draft one and time it. A draft has no original to check against.${missing.length ? ` I'll ask for ${missing.join(" and ")} next.` : ""}`;
    action = "Draft and plan it";
  } else if (pickedKind === "describe") {
    line = "Name the meal and I'll draft a recipe and time it.";
    action = "Draft and plan it";
  } else if (pickedKind === "link") {
    line = "Paste a recipe link. I'll copy the recipe and keep the link.";
  } else if (pickedKind === "paste") {
    line = "Paste the ingredients and the steps.";
  }
  renderSavePick(input.kind);
  // A menu in progress: the count matters more than the kind of the dish in the box.
  const queued = session.dishes.length;
  if (queued) {
    const total = queued + (input.kind === "empty" ? 0 : 1);
    line =
      input.kind === "empty"
        ? `Dish ${queued + 1}. A link, a recipe, or its name.${queued >= 2 ? " Or plan the menu as it is." : " Or plan that one on its own."}`
        : `${total} dishes. I'll fit them into one kitchen.`;
    action = total >= 2 ? `Plan the menu (${total} dishes)` : action;
  }
  say(line);
  $("generateBtn").textContent = action;
  // Nothing to save, nothing to press: Save shows once the box has something (or a menu
  // is waiting to be planned).
  $("generateBtn").hidden = input.kind === "empty" && !queued;
  const draft = drafting();
  $("draftBtn").textContent = draft
    ? "I have the recipe"
    : "No recipe? I'll draft one";
  // A draft starts from the meal's name: a photo of a recipe isn't a way into one.
  document.querySelector(".entry-photo").hidden = draft;
  $("ingredientsLabel").textContent = draft
    ? "The meal to draft a recipe for"
    : "A pasted recipe or a recipe link";
  // A second dish only means something once there's a first. Next to a recipe being saved,
  // it says it's the way to a menu, not part of saving.
  $("addDishBtn").hidden = input.kind === "empty" && !queued;
  $("addDishBtn").textContent =
    !queued && (input.kind === "link" || input.kind === "paste")
      ? "+ Plan it with a second dish"
      : "+ Add a second dish";
}

// A dish for a menu, from what the box holds: a link, a pasted recipe, or a name.
function dishFromText(text) {
  const input = readInput(text);
  if (input.kind === "link") {
    return { url: input.url, notes: input.notes, label: siteOf(input.url) };
  }
  const first = text.split("\n").find((line) => line.trim()) || text;
  if (input.kind === "paste") {
    return { recipe: text, label: first.trim().slice(0, 40) };
  }
  return { meal: text, label: text.slice(0, 40) };
}

function addDish() {
  const text = $("ingredients").value.trim();
  if (!text) {
    showError("Put a dish in the box first, then add the next one.");
    $("ingredients").focus();
    return;
  }
  if (session.dishes.length >= 4) {
    showError("Five dishes is the most I plan at once.");
    return;
  }
  hideError();
  session.dishes.push(dishFromText(text));
  $("ingredients").value = "";
  renderDishes();
  renderInputKind();
  $("ingredients").focus();
}

function removeDish(index) {
  session.dishes.splice(index, 1);
  renderDishes();
  renderInputKind();
}

function renderDishes() {
  const list = $("dishList");
  list.hidden = !session.dishes.length;
  list.replaceChildren(
    ...session.dishes.map((dish, index) => {
      const item = document.createElement("li");
      item.className = `dish-chip dish-${index % 6}`;
      const label = document.createElement("span");
      label.textContent = `${index + 1}. ${dish.label}`;
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "dish-remove";
      remove.textContent = "×";
      remove.setAttribute("aria-label", `Remove ${dish.label}`);
      remove.addEventListener("click", () => removeDish(index));
      item.append(label, remove);
      return item;
    }),
  );
  $("addDishBtn").textContent = session.dishes.length
    ? "+ Add another dish"
    : "+ Add a second dish";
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

// The photo beside the words read from it, so a misread amount is caught before it's saved.
function renderPhotoCheck() {
  const box = $("photoCheck");
  const photos = session.fromPhoto ? session.pendingPhotos || [] : [];
  box.hidden = !photos.length;
  if (box.hidden) {
    $("photoThumbs").replaceChildren();
    return;
  }
  $("addPageBtn").hidden = photos.length >= MAX_PHOTOS;
  if ($("photoThumbs").childElementCount === photos.length) return;
  $("photoThumbs").replaceChildren(
    ...photos.map((photo, index) => photoImage(photo, index)),
  );
}

function photoImage(photo, index) {
  const image = document.createElement("img");
  image.src = `data:${photo.mimeType};base64,${photo.data}`;
  image.alt = `The original, photo ${index + 1}`;
  image.className = "original-photo";
  image.tabIndex = 0;
  const zoom = () => image.classList.toggle("is-zoomed");
  image.addEventListener("click", zoom);
  image.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      zoom();
    }
  });
  return image;
}

// The draft link is a way in and, once drafting (picked, or a meal name in the box), the
// way back out to pasting a recipe. Out of drafting, a meal name typed in the box goes: the
// recipe goes there instead.
function drafting() {
  const kind = readInput($("ingredients").value).kind;
  return (
    !session.dishes.length &&
    (kind === "describe" || (kind === "empty" && pickedKind === "describe"))
  );
}

function toggleDraft() {
  hideError();
  if (!drafting()) {
    pickKind("describe");
    return;
  }
  if (readInput($("ingredients").value).kind === "describe") {
    $("ingredients").value = "";
  }
  pickedKind = null;
  pickedPill = null;
  $("ingredients").placeholder = DEFAULT_PLACEHOLDER;
  $("ingredients").focus();
  renderInputKind();
}

function pickKind(kind) {
  // A photo isn't typed into the box: it opens the camera or the photo library, and what
  // chomptron reads from it lands in the box as a pasted recipe.
  if (kind === "photo") {
    // A new recipe's photos; a picker closed after "Add the next page" mustn't leave that on.
    addingPage = false;
    $("photoInput").click();
    return;
  }
  hideError();
  pickedKind = kind;
  pickedPill = kind;
  if (readInput($("ingredients").value).kind === "empty") {
    $("ingredients").placeholder = KIND_EXAMPLES[kind];
  }
  $("ingredients").focus();
  renderInputKind();
}

// Photos and screenshots of a recipe. Each is shrunk on the phone before it's sent (a camera
// photo can be 5 MB; 2000 px on the long side still reads a cookbook page), then the server
// has Gemini write the recipe out as text. The text goes in the box to check, not straight
// into a plan, so a misread amount can be fixed first.
const PHOTO_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
];
const MAX_PHOTOS = 4;

function base64Of(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function shrinkPhoto(file) {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas
      .getContext("2d")
      .drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.85),
    );
    if (blob) return { mimeType: "image/jpeg", data: await base64Of(blob) };
  } catch (error) {
    // A format this browser can't draw (HEIC outside Safari) goes as it is.
  }
  if (!PHOTO_TYPES.includes(file.type)) {
    throw new Error("That file isn't a photo I can read.");
  }
  return { mimeType: file.type, data: await base64Of(file) };
}

// A recipe that runs onto the next page: a phone's camera takes one photo at a time, so the
// next page is added to the ones already read, and all of them are read again together, in
// order, so the steps carry on across the page turn.
let addingPage = false;

function addPhotoPage() {
  addingPage = true;
  $("photoInput").click();
}

async function readPhotos(fileList) {
  const files = [...fileList].filter((file) => file.type.startsWith("image/"));
  const earlier =
    addingPage && session.fromPhoto ? session.pendingPhotos || [] : [];
  addingPage = false;
  if (!files.length) return;
  if (earlier.length + files.length > MAX_PHOTOS) {
    showError(`Up to ${MAX_PHOTOS} photos of one recipe.`);
    return;
  }
  if (!earlier.length) lastPage = null;
  let images;
  try {
    images = [...earlier, ...(await Promise.all(files.map(shrinkPhoto)))];
  } catch (error) {
    showError(error.message || "I couldn't read that photo.");
    return;
  }
  await sendPhotos(images, "");
}

// The photos to the reader; want is another recipe on the same page, picked from the list
// the last read gave ("This page also has...").
async function sendPhotos(images, want) {
  hideError();
  $("loadingIndicator").classList.remove("hidden");
  $("loadingIndicator").querySelector("p").textContent = want
    ? `Reading ${want} from the photo.`
    : images.length > 1
      ? `Reading the recipe from ${images.length} photos.`
      : "Reading the recipe from your photo.";
  $("generateBtn").disabled = true;
  try {
    const response = await fetch("/api/recipe/read", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(want ? { images, want } : { images }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.success) {
      throw new Error(
        data.error ||
          (response.status === 413
            ? "Those photos are too large. Try fewer or smaller ones."
            : "I couldn't read that photo."),
      );
    }
    $("ingredients").value = data.recipe;
    session.fromPhoto = true;
    session.pendingPhotos = images;
    $("photoThumbs").replaceChildren();
    renderOtherRecipes(images, Array.isArray(data.others) ? data.others : []);
    renderInputKind();
    say(
      data.cutOff
        ? "The photo stops partway through the steps. Add the next page, or type the rest in below."
        : images.length > 1
          ? `Here's the recipe from ${images.length} photos. Check the words against them, then save it.`
          : "Here's the recipe from your photo. Check the words against it, then save it.",
    );
    $("ingredients").focus();
    $("ingredients").setSelectionRange(0, 0);
    $("ingredients").scrollTop = 0;
  } catch (error) {
    showError(error.message || "I couldn't read that photo.");
  } finally {
    $("loadingIndicator").classList.add("hidden");
    $("generateBtn").disabled = false;
  }
}

// A cookbook page with two recipes: the reader writes out the bigger one and names the rest,
// and each name reads that one from the same photos instead. The page stays in memory after
// a save, so home offers the rest of it without another photo; the next photo replaces it.
let lastPage = null;

// Titles as the reader might write them twice: "Pecan Pie" and "pecan pie." match.
function sameTitle(title) {
  return String(title || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function renderOtherRecipes(images, others) {
  const saved = lastPage && lastPage.images === images ? lastPage.saved : [];
  lastPage = others.length ? { images, others, saved } : null;
  showOtherRecipes();
}

function showOtherRecipes() {
  const box = $("otherRecipes");
  box.replaceChildren();
  const others = lastPage
    ? lastPage.others.filter(
        (title) => !lastPage.saved.includes(sameTitle(title)),
      )
    : [];
  box.hidden = !others.length;
  if (!others.length) return;
  const { images } = lastPage;
  const label = document.createElement("span");
  label.textContent = session.fromPhoto
    ? "This page also has:"
    : "Also on the last page you read:";
  box.append(label);
  others.forEach((title) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "link-btn";
    button.textContent = title;
    button.addEventListener("click", () => sendPhotos(images, title));
    box.append(" ", button);
  });
}

// A screenshot pasted or dropped into the box is read like a picked photo.
function photosFrom(transfer) {
  return transfer
    ? [...(transfer.files || [])].filter((file) =>
        file.type.startsWith("image/"),
      )
    : [];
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

// No meal time yet: the chart is a count of minutes, not a clock that looks decided.
function hasClock() {
  if (session.stage === "cook") return true;
  const chart = session.chart;
  return Boolean(chart && (chart.mealAt || chart.serveAt));
}

function minuteLabel(minute) {
  if (hasClock()) return clockLabel(atMinute(viewStart(), minute));
  if (!minute) return "Start";
  return ChompPlan.formatDuration(minute);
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
    history: readLessons(),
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
  if (window.Cloud) Cloud.saveSetting("kitchen", kitchen);
  renderKitchenSummary(kitchen);
}

// The kitchen and what past cooks taught about its gear belong to the account, so every
// device plans with them. This device keeps a copy, read when a plan is made.
function receiveSettings(box) {
  const take = (field, key) => {
    if (typeof box[field] !== "string") return false;
    if (localStorage.getItem(key) === box[field]) return false;
    localStorage.setItem(key, box[field]);
    return true;
  };
  if (take("kitchen", "chomptron_kitchen")) setupKitchen();
  take("lessons", "chomptron_lessons");
}

// Another device changed the recipe on screen: show its version, unless a note is being
// written here right now (that one is saved over it, as the newest).
function refreshOpenRecord(record) {
  if (session.id !== record.id || !session.book) return;
  if (bookEditing || addEditing) return;
  loadBook(record);
  if (session.view === "recipe") {
    bookKey = "";
    renderBook();
  }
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
function track(type, fields = {}) {
  const body = JSON.stringify({ type, ...fields });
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

// A cook left before the end counts once, with how far it got in quarters, so the count
// shows where cooks stop. Sent when the page goes away or the cook taps Leave the cook.
function trackLeft() {
  if (session.stage !== "cook" || !session.chart || session.leftTracked) return;
  if (finished()) return;
  session.leftTracked = true;
  const key = "chomptron_left";
  const id = `${session.id || session.chart.title}:${session.startedAt}`;
  try {
    const left = JSON.parse(localStorage.getItem(key) || "[]");
    if (left.includes(id)) return;
    localStorage.setItem(key, JSON.stringify([...left, id].slice(-50)));
  } catch {
    // A blocked store still counts this once per page.
  }
  const steps = session.chart.steps;
  const share =
    steps.filter((step) => statusOf(step) === "done").length / steps.length;
  const progress =
    share < 0.25
      ? "0-25"
      : share < 0.5
        ? "25-50"
        : share < 0.75
          ? "50-75"
          : "75-99";
  track("cook_left", { progress });
}

window.addEventListener("pagehide", trackLeft);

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
  if (!chart && !session.book) return;
  // A recipe is named by its own title; a draft or a menu by its plan's.
  const name = session.book ? bookTitle(session.book) : chart.title;
  const text = `**Recipe Name:** ${name}\n\n${(chart && chart.summary) || ""}\n`;
  if (!session.id) {
    session.id = RecipeManager.saveRecipe(session.sourceText || name, text, {});
    // A recipe saved with a shelf picked goes on it; a shared one or the example doesn't.
    const shelf = savingShelf();
    const record = RecipeManager.getRecipes().find((r) => r.id === session.id);
    if (
      shelf &&
      record &&
      session.book &&
      !session.book.sharedAt &&
      session.book.kind !== "example"
    ) {
      record.shelf = shelf;
    }
    // The first change to the example makes it yours: say so, since nothing else moved.
    if (session.book && session.book.kind === "example") {
      const signedOut = window.Cloud && Cloud.known && !Cloud.user;
      showToast(
        signedOut
          ? "This copy is yours. Sign in to keep it."
          : "I put your copy in Your recipes.",
      );
    }
  }
  RecipeManager.updateRecipe(session.id, {
    chart: chart || null,
    guideStage: chart ? session.stage : null,
    startedAt: session.startedAt,
    leftAt: null,
    marks: session.marks,
    log: session.log,
    book: session.book,
    bookMarks: session.bookMarks,
    bookAdds: session.bookAdds,
    have: session.have,
    cooks: session.cooks,
    batch: session.batch,
    marksPlanned: session.marksPlanned,
    recipeName: name,
    request: session.request,
  });
  RecipeManager.currentRecipeId = session.id;
  updateFavoriteButton();
}

function showView(view) {
  session.view = view;
  if (view !== "recipe" && glanceAwake) {
    glanceAwake = false;
    if (!session.timer) letSleep();
  }
  $("startPanel").classList.toggle("hidden", view !== "start");
  $("recipePanel").classList.toggle("hidden", view !== "recipe");
  $("chartPanel").classList.toggle("hidden", view !== "plan");
  document.body.classList.toggle("has-recipe", view !== "start");
}

function showRecipe() {
  if (!session.book) return;
  bookEditing = null;
  addEditing = null;
  bookKey = "";
  const planned =
    session.request &&
    session.request.payload &&
    session.request.payload.tweaks;
  $("tweaksInput").value = planned || "";
  tweaksOpen = false;
  showView("recipe");
  renderBook();
  window.scrollTo({ top: 0 });
}

function showPlan() {
  if (!session.chart) return;
  showView("plan");
  render();
  window.scrollTo({ top: 0 });
}

function openPlan(chart, stage, startedAt, marks) {
  session.chart = ChompPlan.normalizeChart(chart);
  session.stage = stage === "cook" && startedAt ? "cook" : "plan";
  session.startedAt = session.stage === "cook" ? startedAt : null;
  session.marks = marks && typeof marks === "object" ? { ...marks } : {};
  session.log = {};
  session.reviewed = false;
  session.signature = "";
  session.whenOpen = false;
  session.alerted = new Set();
  session.alertReady = false;
  session.pickedStep = null;
  session.held = {};
  session.finishTracked = false;
  stopClock();
  hideError();
  $("loadingIndicator").classList.add("hidden");
  $("favoriteBtn").hidden = false;
  $("shareBtn").hidden = false;
  showView("plan");
  render();
  if (session.stage === "cook") startClock();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

// A new plan from the server. A recipe brings its book; anything else has none.
function receiveChart(chart, book = null) {
  session.book = book;
  session.bookMarks = [];
  session.bookAdds = [];
  session.have = [];
  session.marksPlanned = "";
  session.skippedPencils = new Set();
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
}

// The recipe parts of a saved record: the book, the cook's marks and steps, the pantry check.
function loadBook(record) {
  session.book =
    record.book && typeof record.book.text === "string" ? record.book : null;
  session.bookMarks = session.book
    ? ChompBook.normalizeMarks(
        record.bookMarks,
        ChompBook.parseBook(session.book.text),
      )
    : [];
  session.bookAdds = Array.isArray(record.bookAdds)
    ? record.bookAdds.map((step) => String(step).slice(0, 300)).filter(Boolean)
    : [];
  session.have = Array.isArray(record.have)
    ? record.have.filter(Number.isInteger)
    : [];
  session.cooks = Array.isArray(record.cooks)
    ? record.cooks.filter(
        (cook) => cook && /^\d{4}-\d{2}-\d{2}$/.test(cook.day),
      )
    : [];
  session.checking = false;
  session.recipeMode = null;
  session.batch = BATCHES.some(([factor]) => factor === record.batch)
    ? record.batch
    : 1;
  session.marksPlanned = String(record.marksPlanned || "");
  session.skippedPencils = new Set();
}

// A recipe saved without a plan yet: its page, with Cook it.
function openRecipeRecord(record) {
  stopClock();
  hideError();
  $("loadingIndicator").classList.add("hidden");
  session.chart = null;
  session.stage = "plan";
  session.startedAt = null;
  session.marks = {};
  session.log = {};
  session.whenOpen = false;
  session.id = record.id || null;
  session.sourceText = record.ingredients || "";
  session.request = record.request || null;
  document.body.classList.remove("is-cooking");
  loadBook(record);
  RecipeManager.currentRecipeId = session.id;
  showRecipe();
}

function showStoredChart(record) {
  if (
    record &&
    record.book &&
    typeof record.book.text === "string" &&
    !(record.chart && record.chart.steps)
  ) {
    openRecipeRecord(record);
    return;
  }
  if (record && record.chart && record.chart.steps) {
    loadBook(record);
    openPlan(record.chart, record.guideStage, record.startedAt, record.marks);
    if (record.leftAt) RecipeManager.updateRecipe(record.id, { leftAt: null });
    session.log =
      record.log && typeof record.log === "object" ? record.log : {};
    session.id = record.id;
    session.sourceText = record.ingredients || "";
    session.request = record.request || null;
    updateFavoriteButton();
    // A recipe opens on its page; a cook under way opens on the clock.
    if (session.book && session.stage !== "cook") showRecipe();
    return;
  }
  // A recipe from before plans existed, or an old share link: show it as text.
  stopClock();
  session.chart = null;
  session.stage = "start";
  session.id = record.id || null;
  session.book = null;
  showView("plan");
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
  // One dish queued and the box empty: that dish is the plan. It goes back in the box, so a
  // failed plan still has it.
  if (!$("ingredients").value.trim() && session.dishes.length === 1) {
    const [only] = session.dishes;
    $("ingredients").value =
      only.meal ||
      only.recipe ||
      [only.url, only.notes].filter(Boolean).join("\n");
    session.dishes = [];
    renderDishes();
    renderInputKind();
  }
  const text = $("ingredients").value.trim();
  const dishes = [...session.dishes, ...(text ? [dishFromText(text)] : [])];
  if (dishes.length >= 2) {
    await submitMenu(dishes);
    return;
  }
  if (!text) {
    showError(
      pickedKind === "describe"
        ? "Name a meal first."
        : "Paste a recipe or a link first.",
    );
    $("ingredients").focus();
    return;
  }
  const input = readInput(text);
  if (input.kind === "link" || input.kind === "paste") {
    await saveBookFromBox(input);
    return;
  }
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
    const original = data.original && data.original.text ? data.original : null;
    receiveChart(
      data.chart,
      original && {
        kind:
          input.kind === "link"
            ? "link"
            : session.fromPhoto
              ? "photo"
              : "paste",
        text: original.text,
        url: original.url || null,
        savedAt: localDay(new Date()),
      },
    );
    session.fromPhoto = false;
  } catch (error) {
    $("loadingIndicator").classList.add("hidden");
    showError(error.message || "The plan could not be built.");
  } finally {
    $("generateBtn").disabled = false;
  }
}

// A recipe from the box, kept as it is: a link is copied from the page (no model call), a
// pasted recipe or one read from a photo is kept as the cook checked it. The timed plan is
// made later, from the recipe page.
async function saveBookFromBox(input) {
  const text = $("ingredients").value.trim();
  const today = localDay(new Date());
  hideError();
  let book;
  if (input.kind === "link") {
    $("loadingIndicator").classList.remove("hidden");
    $("loadingIndicator").querySelector("p").textContent =
      `Copying the recipe from ${siteOf(input.url)}.`;
    $("generateBtn").disabled = true;
    try {
      const response = await fetch("/api/recipe/link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: input.url }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.success) {
        throw new Error(data.error || "I couldn't read that page.");
      }
      book = {
        kind: "link",
        text: data.text,
        url: data.url || input.url,
        savedAt: today,
      };
    } catch (error) {
      showError(error.message || "I couldn't read that page.");
      return;
    } finally {
      $("loadingIndicator").classList.add("hidden");
      $("generateBtn").disabled = false;
    }
  } else {
    book = {
      kind: session.fromPhoto ? "photo" : "paste",
      text,
      url: null,
      savedAt: today,
    };
  }
  const photos = book.kind === "photo" ? session.pendingPhotos : null;
  if (photos && lastPage) lastPage.saved.push(sameTitle(text.split("\n")[0]));
  const source = input.kind === "link" ? input.url : text.slice(0, 200);
  clearBox();
  // Words around a link ("for 6 on Sunday") are for the cook, not the recipe.
  keepBook(book, [], [], source, photos);
  if (input.kind === "link" && input.notes)
    $("tweaksInput").value = input.notes;
  track("recipe_saved", { input: book.kind });
}

function clearBox() {
  pickedPill = null;
  $("ingredients").value = "";
  session.fromPhoto = false;
  session.pendingPhotos = null;
  showOtherRecipes();
  renderInputKind();
}

// A new recipe in Your recipes, opened on its page. The same text saved before opens that one.
// Photos it was read from are kept with it as the original.
function keepBook(book, marks, adds, source, photos = null) {
  const existing = RecipeManager.getRecipes().find(
    (record) => record.book && record.book.text === book.text,
  );
  if (existing) {
    loadRecipe(existing.id);
    showToast("That recipe is already in Your recipes.");
    return;
  }
  stopClock();
  session.chart = null;
  session.stage = "plan";
  session.startedAt = null;
  session.marks = {};
  session.log = {};
  session.request = null;
  session.id = null;
  session.sourceText = source;
  session.book = book;
  const lines = ChompBook.parseBook(book.text);
  session.bookMarks = ChompBook.normalizeMarks(marks, lines);
  session.bookAdds = adds;
  session.have = [];
  session.cooks = [];
  session.checking = false;
  session.recipeMode = null;
  session.batch = 1;
  session.marksPlanned = "";
  session.skippedPencils = new Set();
  rememberChart();
  // A saved recipe asks the browser not to clear this site's storage when space runs low.
  // Chrome decides on its own; Safari may ask. Either way nothing breaks if it says no.
  if (navigator.storage && navigator.storage.persist) {
    navigator.storage.persist().catch(() => {});
  }
  if (photos && photos.length) {
    session.photosFor = session.id;
    session.photos = photos;
    PhotoStore.put(session.id, photos);
  }
  showRecipe();
  const shelf = currentShelf();
  showToast(
    !RecipeManager.signedIn()
      ? "Ready. Sign in to keep it."
      : book.sharedAt
        ? "Saved to Your recipes."
        : shelf
          ? `Saved to ${shelf}.`
          : "Saved. It's in Your recipes.",
  );
}

// Several dishes, one kitchen: the menu planner fits them together.
async function submitMenu(dishes) {
  const payload = {
    dishes: dishes.map(({ url, recipe, meal }) =>
      url ? { url } : recipe ? { recipe } : { meal },
    ),
  };
  const notes = dishes
    .map((dish) => dish.notes)
    .filter(Boolean)
    .join(" ");
  if (notes) payload.notes = notes;
  const tweaks = $("tweaksInput").value.trim();
  if (tweaks) payload.tweaks = tweaks;
  session.request = { endpoint: "/api/plan/menu", payload };
  hideError();
  $("loadingIndicator").classList.remove("hidden");
  $("loadingIndicator").querySelector("p").textContent =
    `Fitting ${dishes.length} dishes into one kitchen.`;
  $("generateBtn").disabled = true;
  session.sourceText = dishes.map((dish) => dish.label).join(" + ");
  session.id = null;
  try {
    const response = await fetch("/api/plan/menu", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, ...startDetails() }),
    });
    const data = await response.json();
    if (!response.ok || !data.success) {
      throw new Error(data.error || "The menu could not be planned.");
    }
    session.dishes = [];
    $("ingredients").value = "";
    renderDishes();
    receiveChart(data.chart);
  } catch (error) {
    $("loadingIndicator").classList.add("hidden");
    showError(error.message || "The menu could not be planned.");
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
  let chart = session.chart;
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
  // A plan from a book scales here, from the book's own amounts: no model call, and the
  // recipe isn't rewritten. A plan from a meal name is re-planned for the headcount.
  if (people && people !== chart.servings && chart.scale) {
    session.chart = ChompPlan.normalizeChart(
      ChompBook.scaleChart(chart, people),
    );
    chart = session.chart;
    showToast(
      chart.scale.stated === false
        ? "The recipe doesn't say how many it serves, so a headcount doesn't change it. Pick a batch instead."
        : chart.scale.factor === 1
          ? `The recipe as written serves ${people}.`
          : `Amounts scaled for ${people}.`,
    );
  } else if (people && people !== chart.servings && session.request) {
    await replan(people, when || chart.mealAt);
    return;
  }
  // A loaf for 8 is still one loaf: without a "serves" number the headcount isn't the yield.
  if (people) {
    if (!(chart.scale && chart.scale.stated === false)) chart.servings = people;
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

// A question chomptron asks in the page, under the button that raised it, instead of a
// browser pop-up: one sentence and two buttons, the safe one quieter.
function askInPage(anchor, text, yes, no, onYes) {
  document.querySelectorAll(".page-ask").forEach((box) => box.remove());
  const box = document.createElement("div");
  box.className = "page-ask";
  box.setAttribute("role", "group");
  const line = document.createElement("p");
  line.textContent = text;
  const go = document.createElement("button");
  go.type = "button";
  go.className = "page-ask-yes";
  go.textContent = yes;
  const stay = document.createElement("button");
  stay.type = "button";
  stay.className = "link-btn page-ask-no";
  stay.textContent = no;
  go.addEventListener("click", () => {
    box.remove();
    onYes();
  });
  stay.addEventListener("click", () => box.remove());
  const row = document.createElement("div");
  row.className = "page-ask-row";
  row.append(go, stay);
  box.append(line, row);
  anchor.insertAdjacentElement("afterend", box);
  go.focus();
}

function beginCook() {
  if (!session.chart) return;
  const planned = suggestedFrom(session.chart);
  if (planned - Date.now() > 2 * 3600000) {
    // Starting now moves every step, dinner included. Say where dinner lands.
    const span = ChompPlan.spanMinutes(session.chart);
    const plate = atMinute(new Date(), span);
    const serve = ChompPlan.serveDate(session.chart, planned);
    const was = serve ? `Dinner is planned for ${dayTimeLabel(serve)}. ` : "";
    askInPage(
      $("primaryAction"),
      `${was}Starting the clock now moves every step, and dinner to about ${dayTimeLabel(plate)}.`,
      "Start now",
      serve ? `Keep ${dayTimeLabel(serve)}` : "Not yet",
      startCookNow,
    );
    return;
  }
  startCookNow();
}

function startCookNow() {
  if (!session.chart) return;
  unlockAudio();
  session.startedAt = Date.now();
  session.stage = "cook";
  // An example link would reopen the example on a reload, not this cook.
  if (location.search.includes("example="))
    history.replaceState(null, "", location.pathname + location.hash);
  session.marks = {};
  session.log = {};
  session.pickedStep = null;
  session.held = {};
  session.reviewed = false;
  session.signature = "";
  session.alerted = new Set();
  session.alertReady = false;
  session.finishTracked = false;
  session.leftTracked = false;
  rememberChart();
  track("cook_started");
  render();
  startClock();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function markRunning(id) {
  unlockAudio();
  session.marks[id] = "running";
  session.log[id] = { start: exactMinute() };
  rememberChart();
  render();
}

// Once the last step has begun, the food is as good as out: the cook may stop tapping. This
// marks what's left done without timing it, so the review and what it teaches the next plan
// only use steps that were really timed.
function canServe() {
  if (session.stage !== "cook" || !session.chart || finished()) return false;
  const minute = nowMinute();
  if (minute === null) return false;
  return (
    minute >= Math.max(...session.chart.steps.map((step) => step.startMinute))
  );
}

function serveNow() {
  if (!canServe()) return;
  unlockAudio();
  session.chart.steps.forEach((step) => {
    session.marks[step.id] = "done";
  });
  rememberChart();
  render();
  stopClock();
  rememberChart();
}

function markDone(id) {
  unlockAudio();
  session.marks[id] = "done";
  session.log[id] = { ...(session.log[id] || {}), done: exactMinute() };
  rememberChart();
  render();
  if (finished()) {
    stopClock();
    rememberChart();
  }
}

// A step running long: the solver places everything still to come again, fitting this kitchen
// (the oven's temperature, burners, one cook's hands), as near its old time as it can, and
// moves dinner only by what nothing else can soak up. Worked out on the phone, so it's instant
// and works with no signal. The older push-back is kept for a page without solve.js.
function shiftChart() {
  if (!session.chart) return;
  const minute = nowMinute();
  if (minute === null) return;
  const result = globalThis.ChompSolve
    ? ChompSolve.replan(session.chart, minute, session.marks, readKitchen())
    : ChompPlan.replanLate(session.chart, minute, session.marks);
  if (!result.late.length) return;
  session.chart = result.chart;
  session.held = { ...session.held, ...(result.heldUntil || {}) };
  const lateNames = nameList(result.late.map((step) => lowerFirst(step.name)));
  // A long list of names is a wall in a toast: past three, say how many moved.
  const movedNames = !result.moved.length
    ? "Nothing else waits on it."
    : result.moved.length > 3
      ? `I moved the ${result.moved.length} steps that wait on it.`
      : `I moved ${nameList(result.moved.map((step) => lowerFirst(step.name)))}.`;
  const serve = atMinute(
    new Date(session.startedAt),
    ChompPlan.spanMinutes(session.chart),
  );
  const meal = result.delay
    ? `Dinner moves ${result.delay} min, to ${clockLabel(serve)}.`
    : "Dinner time holds.";
  session.shiftNote = `${capitalize(lateNames)} ran long. ${movedNames} ${meal}`;
  showToast(session.shiftNote);
  session.signature = "";
  rememberChart();
  render();
}

function capitalize(text) {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "";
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
    askInPage(
      document.querySelector(
        session.view === "recipe" ? ".recipe-done" : ".new-plan",
      ),
      "Leave this cook? It stays in Your recipes, and opening it picks the clock back up.",
      "Leave the cook",
      "Keep cooking",
      () => {
        trackLeft();
        // Your recipes says it was left, not that it's cooking.
        if (session.id)
          RecipeManager.updateRecipe(session.id, { leftAt: Date.now() });
        resetToStart();
      },
    );
    return;
  }
  resetToStart();
}

const HOME_TITLE = document.title;

function resetToStart() {
  document.title = HOME_TITLE;
  document.body.classList.remove("is-cooking");
  document.querySelectorAll(".page-ask").forEach((box) => box.remove());
  stopClock();
  session.stage = "start";
  session.chart = null;
  session.startedAt = null;
  session.marks = {};
  session.id = null;
  session.whenOpen = false;
  session.request = null;
  session.book = null;
  session.bookMarks = [];
  session.marksPlanned = "";
  session.fromPhoto = false;
  session.bookAdds = [];
  session.have = [];
  session.cooks = [];
  session.checking = false;
  session.recipeMode = null;
  session.batch = 1;
  session.pendingPhotos = null;
  RecipeManager.currentRecipeId = null;
  // Home starts empty: a meal name left in the box kept the page in draft mode, with the
  // button still saying "Draft and plan it" and the draft link doing nothing.
  $("ingredients").value = "";
  $("ingredients").placeholder = DEFAULT_PLACEHOLDER;
  pickedKind = null;
  pickedPill = null;
  session.dishes = [];
  renderDishes();
  renderInputKind();
  showOtherRecipes();
  showView("start");
  hideError();
  // Home has no link of its own: an ?example= left in the address would reopen it on reload.
  if (location.hash || location.search)
    history.replaceState(null, "", location.pathname);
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

// Keeping the screen on while cooking, and while the recipe is open at a glance (read with
// floury hands); the browser drops the lock when the tab hides.
let wakeLock = null;
let glanceAwake = false;

async function keepAwake() {
  if (
    !("wakeLock" in navigator) ||
    wakeLock ||
    !(session.stage === "cook" || glanceAwake)
  )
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
  if (document.visibilityState === "visible" && (session.timer || glanceAwake))
    keepAwake();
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
  if (fresh.length && session.alertReady) {
    chime();
    speakAlerts(fresh);
  }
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

// The earliest work before the cooking day that is still ahead, with its clock time.
function nextPrep(chart, now) {
  const start = suggestedFrom(chart);
  return (
    chart.prep
      .filter((item) => item.kind !== "shop" && !item.done)
      .map((item) => ({ item, at: ChompPlan.prepAt(chart, item) }))
      .filter(({ at }) => at && at >= now && at < start)
      .sort((a, b) => a.at - b.at)[0] || null
  );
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
    .filter((item) => item.kind !== "shop" && !item.done)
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
  } else if (nextPrep(chart, now)) {
    // A multi-day meal: the next job is a card before the day (salt the roast Wednesday), not
    // the cooking-day start, so say that one.
    const { item, at } = nextPrep(chart, now);
    line = `Next: ${item.name}, ${dayTimeLabel(at)}.`;
    more = `Then I'll take the cook from ${dayTimeLabel(suggestedFrom(chart))}.`;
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
  renderBook();
  if (!chart) return;
  $("chartTitle").textContent = chart.title;
  // The tab names the meal on screen, so a cook with several tabs can find it.
  if (session.view === "plan") document.title = `${chart.title} - Chomptron`;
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
  renderPlanRecipe();
  renderChomp();
  renderLive();
  renderActions();
  // At the stove the header holds nothing to tap by mistake; Your recipes keeps its copy.
  const cooking = session.stage === "cook";
  $("favoriteBtn").hidden = cooking;
  $("shareBtn").hidden = cooking;
  document.body.classList.toggle("is-cooking", cooking);
  renderTools();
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
      ? `Here's the plan for ${day}. What time do you eat, and how many people?`
      : `Here's the plan for ${day}. What time do you eat?`;
  } else if (needsDay(chart)) {
    note = askPeople
      ? `Here's the plan. ${out}, so I need the day you eat, and how many people.`
      : `Here's the plan. ${out}. Give me the day you eat and I'll date every step.`;
  } else if (askWhen && askPeople) {
    note = `Here's the plan for ${chart.servings}. When do you eat, and how many people? I'll lock in the timing and the amounts.`;
  } else if (askWhen) {
    note = "Here's the plan. When do you eat? I'll time every step to it.";
  } else if (askPeople) {
    note = `Here's the plan for ${chart.servings}. How many people are eating?`;
  }
  $("whenNote").textContent = note;
  if (wasHidden) {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    // The chips above already show the next time it could be; the question starts there
    // too, so the answer is one tap, not a day picked to match what's on screen.
    const shown = ChompPlan.serveDate(chart, new Date());
    const pickDay = passed
      ? localDay(tomorrow)
      : chart.ask.day || (shown && !needsDay(chart) ? localDay(shown) : null);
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
  const cooking = session.stage === "cook";
  // Every job before the day shows, planning or cooking. Once the clock runs (started early,
  // say), the ones not checked off lead the heading, since the season step counts on the
  // brine; a checked one stays as a short struck row, so a mis-tap can be unticked.
  const items = chart.prep.filter((item) => item.kind !== "shop");
  const show = (session.stage === "plan" || cooking) && items.length > 0;
  $("prepPanel").classList.toggle("hidden", !show);
  const list = $("prepList");
  list.replaceChildren();
  if (!show) return;
  const open = items.some((item) => !item.done);
  $("prepHeading").textContent = !cooking
    ? "Before the day"
    : open
      ? "Not checked off yet"
      : "Before the day, checked off";
  $("prepNote").hidden = !cooking || !open;
  const now = new Date();
  items.forEach((item) => {
    const row = document.createElement("li");
    row.className = `prep-item kind-${item.kind}`;
    row.classList.toggle("is-done", item.done);
    const top = document.createElement("label");
    top.className = "prep-top";
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = item.done;
    box.addEventListener("change", () => {
      item.done = box.checked;
      rememberChart();
      render();
    });
    const text = document.createElement("span");
    text.className = "prep-text";
    const when = document.createElement("span");
    when.className = "prep-when";
    when.textContent = prepWhen(item);
    const name = document.createElement("strong");
    name.textContent = item.name;
    text.append(when, name);
    top.append(box, text);
    row.append(top);
    const at = ChompPlan.prepAt(chart, item);
    // Started early: a job planned for after the clock started has no time of its own
    // any more. It was due before cooking, so it's due now.
    const overtaken =
      cooking && session.startedAt && at && at > new Date(session.startedAt);
    if (overtaken) when.textContent = "Before cooking";
    if (!item.done && at && (at < now || overtaken)) {
      row.classList.add("is-past");
      const late = document.createElement("span");
      late.className = "prep-late";
      late.textContent = overtaken
        ? "The clock started before this. Do it now."
        : "This time has passed. Do it now.";
      row.append(late);
    }
    if (item.detail && !item.done) {
      const detail = document.createElement("p");
      detail.textContent = item.detail;
      row.append(detail);
    }
    list.append(row);
  });
}

// ---------- The book ----------

// The span being marked: { line, start, end, note } (note: a note on the whole line).
let bookEditing = null;
let bookKey = "";

function bookLines() {
  return session.book ? ChompBook.parseBook(session.book.text) : [];
}

// What a plan was made with, to tell whether the marks have changed since.
function marksSignature(marks) {
  return marks
    .map(
      (mark) =>
        `${mark.line}:${mark.start}:${mark.end}:${mark.value}:${mark.note}`,
    )
    .join("|");
}

function bookDate(day) {
  const match = String(day || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return "";
  return new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
  ).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function bookTitle(book) {
  const first = ChompBook.parseBook(book.text).find(
    (line) => line.kind === "title",
  );
  const name = first ? first.text.replace(/^[#*\s]+|[*\s]+$/g, "") : "";
  return (name || "Recipe").slice(0, 80);
}

// What the plan is made from: the book with the cook's marks in it, and their own steps.
function recipeSignature() {
  const marks = marksSignature(session.bookMarks);
  return session.bookAdds.length
    ? `${marks}+${session.bookAdds.join("|")}`
    : marks;
}

function plannedText() {
  const text = ChompBook.markedText(bookLines(), session.bookMarks);
  if (!session.bookAdds.length) return text;
  return `${text}\n\nThe cook's own steps, which the recipe leaves out:\n${session.bookAdds
    .map((step) => `- ${step}`)
    .join("\n")}`;
}

function plannedTweaks() {
  return (
    (session.request &&
      session.request.payload &&
      session.request.payload.tweaks) ||
    ""
  );
}

function currentShelf() {
  const record = RecipeManager.getRecipes().find((r) => r.id === session.id);
  return record ? cleanShelf(record.shelf) : "";
}

// The recipe's shelf, changed from its page: a recipe saved before shelves, or on the wrong one.
let shelfLineKey = "";

function renderShelfLine() {
  const line = $("shelfLine");
  const show = Boolean(session.id && session.book);
  const key = JSON.stringify([show, session.id, currentShelf(), allShelves()]);
  if (key === shelfLineKey) return;
  shelfLineKey = key;
  line.hidden = !show;
  line.replaceChildren();
  if (!show) return;
  line.append(
    "Shelf ",
    shelfPicker(
      currentShelf(),
      (name) => {
        RecipeManager.updateRecipe(session.id, { shelf: name });
        shelfLineKey = "";
        renderShelfLine();
        line.querySelector("select").focus();
        showToast(name ? `On ${name}.` : "Off the shelf.");
      },
      "Shelf for this recipe",
    ),
  );
}

// Where the recipe came from, with the page linked: the cite that travels with it.
function renderBookSource(book) {
  const line = $("bookSource");
  line.replaceChildren();
  const when = book.savedAt ? ` on ${bookDate(book.savedAt)}` : "";
  if (book.sharedAt) {
    line.append(`Shared with you on ${bookDate(book.sharedAt)}. `);
  }
  if (book.url) {
    const link = document.createElement("a");
    link.href = book.url;
    link.target = "_blank";
    link.rel = "noopener";
    link.textContent = siteOf(book.url);
    if (book.sharedAt) {
      line.append("The recipe is from ", link, ".");
    } else {
      line.append(
        "Copied from ",
        link,
        `${when}. Kept here, so it stays if the page goes.`,
      );
    }
  } else if (book.kind === "photo") {
    line.append(
      book.sharedAt
        ? "Read from a photo of the card; the photo stayed with whoever sent it."
        : `Read from your photo${when}. If a word was misread, tap it and tick "read wrong".`,
    );
  } else if (book.kind === "example") {
    line.append(
      session.id
        ? "Your copy of the example. The card stays as printed; your marks go on this one."
        : "An example. Mark it up, check the ingredients, or cook it with the clock.",
    );
  } else if (!book.sharedAt) {
    line.append(`As you pasted it${when}.`);
  }
}

// The original beside the copy: the card's photos, for the example the card itself, and for
// a pasted or copied recipe the text as it came in, without your marks.
function renderOriginal(book) {
  const figure = $("bookOriginal");
  figure.classList.remove("is-text");
  if (book.kind === "example") {
    figure.hidden = false;
    $("bookPhotos").replaceChildren(exampleCard(bookLines()));
    return;
  }
  if (book.kind === "paste" || book.kind === "link") {
    figure.hidden = false;
    figure.classList.add("is-text");
    $("bookPhotos").replaceChildren(textOriginal(book));
    return;
  }
  if (book.kind !== "photo" || !session.id) {
    figure.hidden = true;
    return;
  }
  if (session.photosFor !== session.id) {
    const id = session.id;
    session.photosFor = id;
    session.photos = [];
    figure.hidden = true;
    PhotoStore.get(id).then((images) => {
      if (session.id !== id || session.photosFor !== id) return;
      session.photos = images;
      if (session.book) renderOriginal(session.book);
    });
    return;
  }
  figure.hidden = !session.photos.length;
  $("bookPhotos").replaceChildren(
    ...session.photos.map((photo, index) => photoImage(photo, index)),
  );
}

// A text original folds on a phone, where it would print the recipe a second time down the
// page; beside the copy on a wider screen it starts open.
function textOriginal(book) {
  const fold = document.createElement("details");
  fold.className = "original-fold";
  fold.dataset.recipe = session.id || "";
  const before = $("bookPhotos").querySelector(".original-fold");
  fold.open =
    before && before.dataset.recipe === fold.dataset.recipe
      ? before.open
      : window.matchMedia("(min-width: 601px)").matches;
  const summary = document.createElement("summary");
  summary.textContent = book.url
    ? `The original, as copied from ${siteOf(book.url)}`
    : "The original, as you pasted it";
  fold.append(summary, exampleCard(bookLines()));
  return fold;
}

let addEditing = null;

function renderBook() {
  if (!session.book || session.view !== "recipe") {
    bookKey = "";
    return;
  }
  const book = session.book;
  const signature = recipeSignature();
  // Drawn again only when something it shows changed: the cook clock re-renders every
  // minute, and that would throw away a mark being typed.
  const key = JSON.stringify([
    session.id,
    book.text.length,
    signature,
    bookEditing,
    addEditing,
    session.stage,
    Boolean(session.chart),
    session.marksPlanned,
    session.checking,
    session.have,
    session.cooks.map((cook) => cook.verdict || (cook.skipped ? "-" : "")),
    session.recipeMode,
    session.batch,
  ]);
  if (key === bookKey) return;
  bookKey = key;
  const lines = bookLines();
  const title = bookTitle(book);
  $("recipeTitle").textContent = title;
  document.title = `${title} - Chomptron`;
  renderBookSource(book);
  renderShelfLine();
  const glance = glanceShown(lines);
  $("recipeGlance").hidden = !glance;
  $("bookSheet").hidden = glance;
  $("glanceBtn").hidden = glance || !canGlance(lines) || session.checking;
  glanceAwake = glance;
  if (glance) {
    renderGlance(lines);
    keepAwake();
  } else {
    if (!session.timer) letSleep();
    renderOriginal(book);
    $("bookLines").replaceChildren(
      ...lines.map((line, index) => bookRow(lines, session.bookMarks, index)),
    );
    renderAdds();
    renderShopping(lines);
  }
  renderCookIt();
  renderCookLog();
  renderNextTime();
  renderVerdict("cookVerdict");
  updateRecipeFavorite();
  const field =
    document.querySelector("#recipePanel .mark-editor input") ||
    document.querySelector("#recipePanel .add-editor input");
  if (field && ((bookEditing && bookEditing.focus) || addEditing !== null)) {
    if (bookEditing) bookEditing.focus = false;
    field.focus();
  }
}

// ---------- At a glance ----------
// A recipe you know by heart still needs its numbers: how much water to the rice, the oven
// you've learned runs hot. The glance is the ingredients with the cook's own amounts, scaled to
// the batch, the honest ratio, and the method folded away. The source stays above it.

const BATCHES = [
  [0.5, "½"],
  [1, "1"],
  [1.5, "1½"],
  [2, "2"],
  [3, "3"],
];

function canGlance(lines) {
  return lines.filter((line) => line.kind === "ingredient").length >= 2;
}

function glanceShown(lines) {
  if (session.checking || !canGlance(lines)) return false;
  if (session.recipeMode) return session.recipeMode === "glance";
  return session.cooks.length >= 2;
}

function showGlance() {
  session.recipeMode = "glance";
  bookEditing = null;
  addEditing = null;
  renderBook();
  window.scrollTo({ top: 0 });
}

function showFullRecipe() {
  session.recipeMode = "full";
  bookEditing = null;
  renderBook();
  window.scrollTo({ top: 0 });
}

function setGlanceBatch(factor) {
  session.batch = factor;
  bookEditing = null;
  rememberChart();
  renderBook();
}

function timesText(count) {
  return count === 1 ? "once" : count === 2 ? "twice" : `${count} times`;
}

function renderGlance(lines) {
  const marks = session.bookMarks;
  const factor = session.batch;
  const cooks = session.cooks;
  const last = cooks[0];
  $("glanceMade").textContent = cooks.length
    ? `Made ${timesText(cooks.length)}, last on ${bookDate(last.day)}${last.verdict === "keeper" ? ": a keeper" : last.verdict === "miss" ? ": a miss" : ""}.`
    : "";
  $("glanceMade").hidden = !cooks.length;
  $("glanceBatch").replaceChildren(
    ...BATCHES.map(([value, label]) => {
      const pick = document.createElement("button");
      pick.type = "button";
      pick.className = "glance-batch-pick";
      pick.textContent = label;
      pick.setAttribute("aria-pressed", value === factor ? "true" : "false");
      pick.setAttribute(
        "aria-label",
        value === 1 ? "As written" : `${batchWords(value)} batch`,
      );
      pick.addEventListener("click", () => setGlanceBatch(value));
      return pick;
    }),
  );
  const serves = ChompBook.statedServings(session.book.text);
  $("glanceServes").textContent = serves
    ? `Serves ${Math.round(serves * factor * 10) / 10}`
    : factor === 1
      ? "As written"
      : `${batchWords(factor)} batch`;
  const rows = ChompBook.glanceRows(lines, marks);
  $("glanceList").replaceChildren(
    ...rows.map((row) => glanceRow(lines, row, factor)),
  );
  const ratio = ChompBook.ratioOf(rows);
  const ratioLine = $("glanceRatio");
  ratioLine.hidden = !ratio;
  ratioLine.replaceChildren();
  if (ratio) {
    const head = document.createElement("strong");
    head.textContent = ratio.family === "volume" ? "By volume:" : "By weight:";
    ratioLine.append(
      head,
      ` ${ratio.parts.map((part) => `${part.name} ${part.ratio}`).join(" to ")}.`,
    );
    if (ratio.left.length) {
      const left = document.createElement("span");
      left.className = "glance-left";
      left.textContent = ` Not in it: ${ratio.left.join(", ")}, measured another way.`;
      ratioLine.append(left);
    }
  }
  const steps = lines
    .map((line, index) => ({ line, index }))
    .filter((item) => item.line.kind === "step" || item.line.kind === "note");
  const method = $("glanceMethod");
  method.hidden = !steps.length;
  const stepCount = steps.filter((item) => item.line.kind === "step").length;
  $("glanceMethodHead").textContent = stepCount
    ? `Method · ${stepCount} ${stepCount === 1 ? "step" : "steps"}`
    : "Method and notes";
  const methodNote = $("glanceMethodNote");
  methodNote.hidden = factor === 1;
  methodNote.textContent =
    "Amounts in the method are for one batch, and times are the recipe's: a fuller pan can take longer.";
  $("glanceSteps").replaceChildren(
    ...steps.map((item) => glanceStep(lines, item.index)),
  );
  const adds = $("glanceAdds");
  adds.hidden = !session.bookAdds.length;
  $("glanceAddsHead").textContent = `Your steps · ${session.bookAdds.length}`;
  $("glanceAddList").replaceChildren(
    ...session.bookAdds.map((step) => {
      const item = document.createElement("li");
      item.className = "ink-pen";
      item.textContent = step;
      return item;
    }),
  );
}

function batchWords(factor) {
  if (factor === 0.5) return "Half a";
  if (factor === 1.5) return "One and a half";
  if (factor === 2) return "A double";
  if (factor === 3) return "A triple";
  return "As written";
}

// One ingredient: the amount the cook makes it with, what it is, and under it the recipe's own
// number and the cook's notes. Tap the amount to mark it, here on the glance.
function glanceRow(lines, row, factor) {
  const item = document.createElement("li");
  if (row.group) {
    item.className = "glance-group";
    item.textContent = row.group;
    return item;
  }
  item.className = "glance-row";
  const text = lines[row.index].text;
  const scaled = row.span
    ? ChompBook.glanceLine(row.amount, text.slice(row.span.end), factor)
    : null;
  let amount;
  if (row.span) {
    amount = document.createElement("button");
    amount.type = "button";
    amount.className = `glance-amount${row.mark ? ` ink-${row.mark.ink}` : ""}`;
    amount.textContent = scaled.amount;
    amount.setAttribute(
      "aria-label",
      `${amount.textContent} ${row.name}: ${row.mark ? "edit your mark" : "write yours beside it"}`,
    );
    amount.addEventListener("click", () =>
      editMark({
        line: row.index,
        start: row.span.start,
        end: row.span.end,
        note: false,
      }),
    );
  } else {
    amount = document.createElement("span");
    amount.className = "glance-amount is-empty";
  }
  const name = document.createElement("span");
  name.className = "glance-name";
  name.textContent = scaled ? scaled.rest : row.line;
  const note = document.createElement("button");
  note.type = "button";
  note.className = "book-note-btn";
  note.textContent = "✎";
  note.setAttribute("aria-label", `Note on ${row.name}`);
  note.addEventListener("click", () =>
    editMark({ line: row.index, start: 0, end: text.length, note: true }),
  );
  item.append(amount, name, note);
  const under = [];
  if (row.mark) {
    const printed = document.createElement("s");
    printed.textContent = ChompBook.scaleLine(row.printed, factor);
    under.push(
      "The recipe: ",
      printed,
      row.mark.ink === "pencil" ? ", trying yours" : "",
    );
  }
  row.notes.forEach((mark) => {
    if (under.length) under.push(" · ");
    const words = document.createElement("span");
    words.className = `ink-${mark.ink}`;
    words.textContent = mark.note;
    under.push(words);
  });
  if (under.length) {
    const small = document.createElement("div");
    small.className = "glance-under";
    small.append(...under);
    item.append(small);
  }
  if (bookEditing && bookEditing.line === row.index) {
    item.append(markEditor(lines, bookEditing));
  }
  return item;
}

// A step of the method with the cook's values in place and their notes after it.
function glanceStep(lines, index) {
  const row = document.createElement("p");
  row.className = `glance-step kind-${lines[index].kind}`;
  ChompBook.segmentsOf(lines, session.bookMarks, index).forEach((part) => {
    if (!part.mark) {
      row.append(part.text);
      return;
    }
    const value = document.createElement("span");
    value.className = `ink-${part.mark.ink}`;
    value.textContent = part.mark.value;
    value.title = `The recipe says ${part.mark.printed}`;
    row.append(value);
  });
  session.bookMarks
    .filter((mark) => mark.line === index && mark.note)
    .forEach((mark) => {
      const words = document.createElement("span");
      words.className = `glance-step-note ink-${mark.ink}`;
      words.textContent = ` ${mark.note}`;
      row.append(words);
    });
  return row;
}

// The button under the recipe: cook it with the clock, open the plan it has, or get back to
// a cook under way. A plan made before the latest marks or steps offers to plan again.
// "For this cook" stays folded behind a link until it's opened or has something in it.
let tweaksOpen = false;

function openTweaks() {
  tweaksOpen = true;
  renderCookIt();
  $("tweaksInput").focus();
}

function renderCookIt() {
  if (!session.book) return;
  const button = $("cookItBtn");
  const planned = $("bookPlanned");
  const cooking = session.stage === "cook" && session.chart;
  const open = tweaksOpen || Boolean($("tweaksInput").value.trim());
  $("tweaksRow").hidden = Boolean(cooking) || !open;
  $("tweaksToggle").hidden = Boolean(cooking) || open;
  planned.replaceChildren();
  if (cooking) {
    button.textContent = "Back to the cook";
    planned.hidden = true;
    return;
  }
  if (!session.chart) {
    button.textContent = "Cook it";
    planned.hidden = false;
    planned.append("I'll time every step to your kitchen.");
    return;
  }
  const changed =
    recipeSignature() !== session.marksPlanned ||
    $("tweaksInput").value.trim() !== plannedTweaks();
  button.textContent = changed
    ? "Plan it again with my changes"
    : "Open the timed plan";
  planned.hidden = !changed;
  if (changed) {
    const earlier = document.createElement("button");
    earlier.type = "button";
    earlier.className = "link-btn";
    earlier.textContent = "Open the plan as it was";
    earlier.addEventListener("click", showPlan);
    planned.append(
      "The timed plan was made before your latest changes. ",
      earlier,
    );
  }
}

// Make the timed plan from the recipe as the cook has it: the book, their marks, their own
// steps and this cook's notes. The book itself never changes.
async function cookIt() {
  if (!session.book) return;
  const chart = session.chart;
  if (chart && session.stage === "cook") {
    showPlan();
    return;
  }
  const signature = recipeSignature();
  const tweaks = $("tweaksInput").value.trim();
  if (
    chart &&
    signature === session.marksPlanned &&
    tweaks === plannedTweaks()
  ) {
    showPlan();
    return;
  }
  const text = plannedText();
  // The marks and own steps again, apart from the text: the server keeps them in the plan in
  // code, since the model has dropped them.
  const changes = ChompBook.cookChanges(
    bookLines(),
    session.bookMarks,
    session.bookAdds,
  );
  const button = $("cookItBtn");
  button.disabled = true;
  $("cookItLoading").classList.remove("hidden");
  try {
    const response = await fetch("/api/plan/translate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        recipe: text,
        changes,
        ...startDetails(),
        ...(chart && !chart.ask.people ? { people: chart.servings } : {}),
        ...(chart && chart.mealAt ? { mealAt: chart.mealAt } : {}),
        ...(tweaks ? { tweaks } : {}),
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.success) {
      throw new Error(data.error || "The plan could not be built.");
    }
    session.request = {
      endpoint: "/api/plan/translate",
      payload: { recipe: text, changes, ...(tweaks ? { tweaks } : {}) },
    };
    session.marksPlanned = signature;
    openPlan(data.chart, "plan");
    rememberChart();
  } catch (error) {
    showToast(error.message || "The plan could not be built.");
  } finally {
    button.disabled = false;
    $("cookItLoading").classList.add("hidden");
  }
}

// ---------- How it went ----------
// After a cook, one card asks how it went: a keeper, fine or a miss, which pencil marks it
// tried stay (inked in pen) or go, and a line for next time. Nothing is asked twice: Not now
// waves it off, and a cook older than two weeks isn't asked about.

let verdictDraft = null;
const verdictKeys = {};

function renderVerdicts() {
  renderVerdict("cookVerdict");
  renderVerdict("reviewVerdict");
}

function renderVerdict(boxId) {
  const box = $(boxId);
  const cook =
    session.book && !(session.stage === "cook" && session.chart && !finished())
      ? ChompBook.cookToRate(session.cooks, localDay(new Date()))
      : null;
  if (!cook) {
    box.hidden = true;
    box.replaceChildren();
    verdictKeys[boxId] = "";
    return;
  }
  if (!verdictDraft || verdictDraft.at !== cook.at) {
    verdictDraft = {
      at: cook.at,
      verdict: null,
      choices: {},
      took: {},
      next: "",
    };
  }
  const draft = verdictDraft;
  const pencils = ChompBook.pencilMarks(session.bookMarks);
  // The clock already knows how a timed cook ran; one made without it has to be asked.
  const asks = cook.timed
    ? []
    : ChompBook.timesToAsk(bookLines(), session.bookMarks);
  const key = JSON.stringify([
    cook.at,
    draft.verdict,
    draft.choices,
    pencils.map((mark) => `${mark.id}:${mark.value}`),
    asks.map((ask) => `${ask.id}:${ask.says}`),
  ]);
  if (verdictKeys[boxId] === key && !box.hidden) return;
  verdictKeys[boxId] = key;
  box.hidden = false;
  const head = document.createElement("h4");
  head.textContent =
    cook.day === localDay(new Date())
      ? "How was it today?"
      : `How was it on ${bookDate(cook.day)}?`;
  const picks = document.createElement("div");
  picks.className = "verdict-picks";
  picks.setAttribute("role", "group");
  picks.setAttribute("aria-label", "How it went");
  [
    ["keeper", "A keeper"],
    ["fine", "Fine"],
    ["miss", "A miss"],
  ].forEach(([value, label]) => {
    const pick = document.createElement("button");
    pick.type = "button";
    pick.className = "verdict-pick";
    pick.textContent = label;
    pick.setAttribute("aria-pressed", String(draft.verdict === value));
    pick.addEventListener("click", () => {
      draft.verdict = draft.verdict === value ? null : value;
      renderVerdicts();
    });
    picks.append(pick);
  });
  const parts = [head, picks];
  if (pencils.length) {
    const lead = document.createElement("p");
    lead.className = "verdict-lead";
    lead.textContent =
      pencils.length === 1
        ? "You were trying a pencil mark. Keep it?"
        : "You were trying these pencil marks. Keep them?";
    const list = document.createElement("ul");
    list.className = "verdict-marks";
    pencils.forEach((mark) => {
      const item = document.createElement("li");
      const what = document.createElement("p");
      const value = document.createElement("span");
      value.className = "ink-pencil verdict-value";
      value.textContent = mark.value || mark.note;
      what.append(value);
      if (mark.value) {
        what.append(` (the recipe says ${mark.printed})`);
        if (mark.note) what.append(`: ${mark.note}`);
      } else {
        what.append(
          ` (a note on "${bookLines()[mark.line].text.slice(0, 40)}")`,
        );
      }
      const choose = document.createElement("div");
      choose.className = "verdict-choose";
      [
        ["pen", "Keep it, in pen"],
        ["erase", mark.prev ? `Go back to ${mark.prev.value}` : "Erase it"],
      ].forEach(([value, label]) => {
        const pick = document.createElement("button");
        pick.type = "button";
        pick.className = "link-btn verdict-choice";
        pick.textContent = label;
        pick.setAttribute(
          "aria-pressed",
          String(draft.choices[mark.id] === value),
        );
        pick.addEventListener("click", () => {
          if (draft.choices[mark.id] === value) delete draft.choices[mark.id];
          else draft.choices[mark.id] = value;
          renderVerdicts();
        });
        choose.append(pick);
      });
      item.append(what, choose);
      list.append(item);
    });
    parts.push(lead, list);
  }
  if (asks.length) parts.push(...tookFields(asks, draft));
  const label = document.createElement("label");
  label.className = "verdict-next";
  label.append("Next time");
  const input = document.createElement("input");
  input.type = "text";
  input.maxLength = 200;
  input.enterKeyHint = "done";
  input.placeholder = "Less salt. Start the rice sooner.";
  input.value = draft.next;
  input.addEventListener("input", () => {
    draft.next = input.value;
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      saveVerdict();
    }
  });
  label.append(input);
  const save = document.createElement("button");
  save.type = "button";
  save.className = "btn-secondary";
  save.textContent = "Save";
  save.addEventListener("click", saveVerdict);
  const later = document.createElement("button");
  later.type = "button";
  later.className = "link-btn";
  later.textContent = "Not now";
  later.addEventListener("click", () => {
    const result = ChompBook.rateCook(
      session.cooks,
      session.bookMarks,
      cook.at,
      {
        skip: true,
      },
    );
    session.cooks = result.cooks;
    verdictDraft = null;
    afterVerdict();
  });
  const actions = document.createElement("div");
  actions.className = "verdict-actions";
  actions.append(save, later);
  parts.push(label, actions);
  box.replaceChildren(...parts);
}

// "Did anything run long or short?": the recipe's times, each with a box for the real minutes.
function tookFields(asks, draft) {
  const lead = document.createElement("p");
  lead.className = "verdict-lead";
  lead.textContent =
    "Did anything run long or short? Fill in only what did. The next plan uses it.";
  const list = document.createElement("ul");
  list.className = "verdict-times";
  asks.forEach((ask) => {
    const item = document.createElement("li");
    const label = document.createElement("label");
    const step = document.createElement("span");
    const printed = document.createElement("strong");
    printed.textContent = ask.says;
    step.append(ask.before, printed);
    const took = document.createElement("span");
    took.className = "verdict-took";
    const input = document.createElement("input");
    input.type = "number";
    input.setAttribute(
      "aria-label",
      `${ask.before}${ask.says}: minutes it took`,
    );
    input.inputMode = "numeric";
    input.min = "1";
    input.max = "1440";
    input.placeholder = String(Math.round(ask.range.high));
    input.value = draft.took[ask.id] || "";
    input.addEventListener("input", () => {
      draft.took[ask.id] = input.value;
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        saveVerdict();
      }
    });
    took.append(input, "min");
    label.append(step, took);
    item.append(label);
    list.append(item);
  });
  return [lead, list];
}

function saveVerdict() {
  const draft = verdictDraft;
  if (!draft) return;
  const next = draft.next.trim();
  const cook = session.cooks.find((item) => item.at === draft.at);
  const ran =
    cook && !cook.timed
      ? ChompBook.tookMarks(
          bookLines(),
          session.bookMarks,
          draft.took,
          cook.day,
          bookDate(cook.day),
        )
      : [];
  // A new time for a mark settles it: today's number goes in pencil in its place.
  const replaced = new Set(
    session.bookMarks
      .filter((mark) =>
        ran.some(
          (time) =>
            time.line === mark.line &&
            time.start === mark.start &&
            time.end === mark.end,
        ),
      )
      .map((mark) => mark.id),
  );
  const chose = (choice) =>
    Object.keys(draft.choices).filter(
      (id) => draft.choices[id] === choice && !replaced.has(id),
    );
  const keep = chose("pen");
  const drop = chose("erase");
  const back = session.bookMarks.filter(
    (mark) => drop.includes(mark.id) && mark.prev,
  ).length;
  const erased = drop.length - back;
  if (!draft.verdict && !next && !keep.length && !drop.length && !ran.length) {
    showToast("Say how it went, or tap Not now.");
    return;
  }
  const result = ChompBook.rateCook(
    session.cooks,
    session.bookMarks,
    draft.at,
    {
      verdict: draft.verdict,
      next,
      keep,
      drop,
    },
  );
  session.cooks = result.cooks;
  session.bookMarks = ChompBook.normalizeMarks(
    [...result.marks, ...ran],
    bookLines(),
  );
  verdictDraft = null;
  const said = ["Saved to the cook log."];
  if (keep.length) {
    said.push(
      `${keep.length === 1 ? "The mark is" : `${keep.length} marks are`} in pen now.`,
    );
  }
  if (erased)
    said.push(`${erased === 1 ? "A mark" : `${erased} marks`} erased.`);
  if (back)
    said.push(
      `${back === 1 ? "Your earlier time is" : `${back} earlier times are`} back.`,
    );
  if (ran.length)
    said.push(
      `${ran.length === 1 ? "Your time is" : `${ran.length} of your times are`} in pencil. The next plan uses ${ran.length === 1 ? "it" : "them"}.`,
    );
  if (next) said.push("Your note shows on the recipe next time.");
  afterVerdict();
  showToast(said.join(" "));
}

function afterVerdict() {
  rememberChart();
  bookKey = "";
  renderBook();
  renderVerdicts();
  if (session.view === "plan") render();
}

// The last rated cook's line for next time, at the top of the recipe until a later cook is rated.
function renderNextTime() {
  const note = $("nextTime");
  const next = ChompBook.nextTime(session.cooks);
  note.hidden = !next;
  if (!next) return;
  const label = document.createElement("strong");
  label.textContent = "Next time: ";
  note.replaceChildren(
    label,
    `${next.text.replace(/[.\s]+$/, "")}.`,
    ` (from ${bookDate(next.day)})`,
  );
}

// ---------- The cook log ----------

// Each time the recipe was made. A timed cook says how it ran (dinner on time or not, the
// steps that ran long or short); one made by heart is just the day.
function logCook(entry) {
  if (!session.book) return;
  const at = entry.at || Date.now();
  if (session.cooks.some((cook) => cook.at === at)) return;
  const days = new Set(session.cooks.map((cook) => cook.day));
  session.cooks = [{ ...entry, at }, ...session.cooks].slice(0, 50);
  rememberChart();
  // Whether people come back to a recipe: its first, second or later day. Not which recipe.
  if (!days.has(entry.day) && session.book.kind !== "example") {
    track("recipe_cooked", {
      times: days.size >= 2 ? "3+" : String(days.size + 1),
    });
  }
}

function madeItToday() {
  logCook({ day: localDay(new Date()), timed: false });
  renderBook();
  showToast("Logged. How did it go?");
}

const VERDICT_WORDS = { keeper: "A keeper.", fine: "Fine.", miss: "A miss." };

// What a rating added to a cook: the verdict, the marks it settled, the line for next time.
function verdictLine(cook) {
  const parts = [];
  if (VERDICT_WORDS[cook.verdict]) parts.push(VERDICT_WORDS[cook.verdict]);
  const kept = (cook.kept || []).length;
  const dropped = (cook.dropped || []).length;
  if (kept)
    parts.push(`Inked ${kept === 1 ? "a mark" : `${kept} marks`} in pen.`);
  if (dropped)
    parts.push(`Erased ${dropped === 1 ? "a mark" : `${dropped} marks`}.`);
  if (cook.next) parts.push(`Next time: ${cook.next.replace(/[.\s]+$/, "")}.`);
  return parts.join(" ");
}

function cookLine(cook) {
  const said = verdictLine(cook);
  return said ? `${madeLine(cook)} ${said}` : madeLine(cook);
}

function madeLine(cook) {
  const parts = [bookDate(cook.day)];
  if (cook.people) parts.push(`for ${cook.people}`);
  if (!cook.timed) return `${parts.join(", ")}, made by heart.`;
  const ran = [];
  if (typeof cook.late === "number") {
    ran.push(
      cook.late > 2
        ? `dinner ${cook.late} min late`
        : cook.late < -2
          ? `dinner ${-cook.late} min early`
          : "dinner on time",
    );
  }
  (cook.steps || []).forEach((step) =>
    ran.push(
      `${lowerFirst(step.name)} took ${ChompPlan.formatDuration(step.took)} (planned ${ChompPlan.formatDuration(step.planned)})`,
    ),
  );
  return `${parts.join(", ")}, timed${ran.length ? `: ${ran.join("; ")}` : ""}.`;
}

// "Made 4 times, a keeper 3 of 4 times" (of the cooks that were rated).
function keeperText(tally) {
  if (!tally.keepers) return "";
  if (tally.keepers === tally.rated) {
    return tally.rated > 1 ? ", a keeper every time" : ", a keeper";
  }
  return `, a keeper ${tally.keepers} of ${tally.rated} times`;
}

function renderCookLog() {
  const cooks = session.cooks;
  const box = $("cookLog");
  const cooking = session.stage === "cook" && session.chart && !finished();
  $("madeItBtn").hidden = Boolean(cooking);
  const tally = ChompBook.verdictTally(cooks);
  $("cookLogHead").textContent = cooks.length
    ? `Made ${cooks.length === 1 ? "once" : cooks.length === 2 ? "twice" : `${cooks.length} times`}${keeperText(tally)}`
    : "Not made yet";
  box.replaceChildren(
    ...cooks.slice(0, 10).map((cook) => {
      const item = document.createElement("li");
      item.textContent = cookLine(cook);
      return item;
    }),
  );
  box.hidden = !cooks.length;
}

// Steps the recipe leaves out, in the cook's hand: the Blackstone part, the rice cooker.
function renderAdds() {
  const list = $("bookAdds");
  const rows = session.bookAdds.map((step, index) => {
    if (addEditing === index) return addEditor(step, index);
    const row = document.createElement("div");
    row.className = "book-add";
    const text = document.createElement("button");
    text.type = "button";
    text.className = "book-add-text ink-pen";
    text.textContent = step;
    text.setAttribute("aria-label", `Your step: ${step}. Edit it`);
    text.addEventListener("click", () => {
      addEditing = index;
      renderBook();
    });
    row.append(text);
    return row;
  });
  if (addEditing === "new") rows.push(addEditor("", "new"));
  list.replaceChildren(...rows);
  list.hidden = !rows.length;
  $("addStepBtn").hidden = addEditing !== null;
}

function addOwnStep() {
  addEditing = "new";
  bookEditing = null;
  renderBook();
}

function addEditor(step, index) {
  const box = document.createElement("form");
  box.className = "add-editor";
  const label = document.createElement("label");
  label.textContent = "Your step: ";
  const input = document.createElement("input");
  input.type = "text";
  input.maxLength = 300;
  input.value = step;
  input.placeholder = "Sear the chicken on the Blackstone, 4 min a side";
  label.append(input);
  const buttons = document.createElement("div");
  buttons.className = "mark-buttons";
  const save = document.createElement("button");
  save.type = "submit";
  save.textContent = "Save";
  buttons.append(save);
  if (index !== "new") {
    const erase = document.createElement("button");
    erase.type = "button";
    erase.className = "btn-secondary";
    erase.textContent = "Remove";
    erase.addEventListener("click", () => saveAdd(index, ""));
    buttons.append(erase);
  }
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "link-btn";
  cancel.textContent = "Cancel";
  cancel.addEventListener("click", () => {
    addEditing = null;
    renderBook();
  });
  buttons.append(cancel);
  box.append(label, buttons);
  box.addEventListener("submit", (event) => {
    event.preventDefault();
    saveAdd(index, input.value);
  });
  box.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    addEditing = null;
    renderBook();
  });
  return box;
}

function saveAdd(index, raw) {
  const step = String(raw || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
  const adds = [...session.bookAdds];
  if (index === "new") {
    if (step) adds.push(step);
  } else if (step) {
    adds[index] = step;
  } else {
    adds.splice(index, 1);
  }
  session.bookAdds = adds.slice(0, 20);
  addEditing = null;
  rememberChart();
  render();
  renderBook();
}

// Before the shop: tick what's in the kitchen, and what's left is the list. Coconut oil you
// don't have is a store run, found the day before, not at the stove.
function renderShopping(lines) {
  const ingredients = lines
    .map((line, index) => ({ line, index }))
    .filter((item) => item.line.kind === "ingredient");
  const box = $("bookShop");
  box.hidden = !ingredients.length;
  if (box.hidden) return;
  const toggle = $("checkBtn");
  toggle.textContent = session.checking
    ? "Done checking"
    : session.have.length
      ? "Check the ingredients again"
      : "Check the ingredients";
  toggle.setAttribute("aria-pressed", session.checking ? "true" : "false");
  const summary = $("shopSummary");
  summary.replaceChildren();
  if (!session.checking && !session.have.length) {
    summary.hidden = true;
    return;
  }
  summary.hidden = false;
  const need = ingredients.filter((item) => !session.have.includes(item.index));
  if (!need.length) {
    summary.append("You have everything.");
    return;
  }
  const share = document.createElement("button");
  share.type = "button";
  share.className = "btn-secondary";
  share.textContent = "Send the list";
  share.addEventListener("click", () => shareShopping(need));
  // While checking, the ticks on the recipe's own lines are the list: a second copy above
  // them, every ingredient before the first tick, only repeated it. A count says where it
  // stands; the list itself is shown once checking is done.
  if (session.checking) {
    const count = document.createElement("p");
    count.className = "shop-count";
    count.textContent = `Tick what you have. ${need.length} left to get.`;
    summary.append(count, share);
    return;
  }
  const list = document.createElement("ul");
  list.className = "shop-list";
  need.forEach((item) => {
    const entry = document.createElement("li");
    entry.textContent = shopLine(item.line.text);
    list.append(entry);
  });
  summary.append(`To get (${need.length}):`, list, share);
}

function shopLine(text) {
  return text.replace(/^[-•*]\s*/, "");
}

// Opening the checklist changes nothing that's kept, so it never saves: on the example (not
// saved yet) it put a copy in Your recipes. Ticking what you have does save (setHave).
function toggleChecking() {
  session.checking = !session.checking;
  bookEditing = null;
  renderBook();
}

function setHave(index, has) {
  const have = session.have.filter((item) => item !== index);
  session.have = has ? [...have, index].sort((a, b) => a - b) : have;
  rememberChart();
  renderBook();
}

async function shareShopping(need) {
  const title = bookTitle(session.book);
  const text = `For ${title}:\n${need.map((item) => `- ${shopLine(item.line.text)}`).join("\n")}`;
  await sendOut({ title: `Shopping for ${title}`, text }, "List copied.");
}

// The phone's share sheet (a text to whoever's at the store), or the clipboard.
async function sendOut(data, copied) {
  if (navigator.share && window.matchMedia("(pointer: coarse)").matches) {
    try {
      await navigator.share(data);
      return;
    } catch (error) {
      if (error && error.name === "AbortError") return;
    }
  }
  const text = [data.text, data.url].filter(Boolean).join("\n");
  try {
    await navigator.clipboard.writeText(text);
    showToast(copied);
  } catch {
    showToast(text);
  }
}

// ---------- Sharing a recipe ----------

// A recipe travels in the link itself: the text, where it's from, the marks and the cook's
// own steps, squeezed with the browser's deflate. No server keeps it. The photo stays here.
function toBase64Url(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i++)
    binary += String.fromCharCode(bytes[i]);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function fromBase64Url(text) {
  const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function packRecipe(data) {
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  if (window.CompressionStream) {
    const stream = new Blob([bytes])
      .stream()
      .pipeThrough(new CompressionStream("deflate-raw"));
    return `z${toBase64Url(new Uint8Array(await new Response(stream).arrayBuffer()))}`;
  }
  return `j${toBase64Url(bytes)}`;
}

async function unpackRecipe(packed) {
  const bytes = fromBase64Url(packed.slice(1));
  if (packed[0] === "z") {
    const stream = new Blob([bytes])
      .stream()
      .pipeThrough(new DecompressionStream("deflate-raw"));
    return JSON.parse(await new Response(stream).text());
  }
  return JSON.parse(new TextDecoder().decode(bytes));
}

async function shareRecipe() {
  const book = session.book;
  if (!book) return;
  const title = bookTitle(book);
  const data = {
    v: 1,
    text: book.text,
    url: book.url || null,
    kind: book.kind === "example" ? "paste" : book.kind,
    marks: session.bookMarks.map(
      ({ line, start, end, printed, value, note, ink, kind }) => ({
        line,
        start,
        end,
        printed,
        value,
        note,
        ink,
        kind,
      }),
    ),
    adds: session.bookAdds,
  };
  const link = `${location.origin}${location.pathname}#recipe=${await packRecipe(data)}`;
  track("recipe_shared");
  await sendOut(
    {
      title,
      text: book.url ? `${title}, from ${siteOf(book.url)}` : title,
      url: link,
    },
    "Link copied. It carries the recipe, where it's from, and your marks.",
  );
}

function safeLink(raw) {
  try {
    const url = new URL(String(raw || ""));
    return /^https?:$/.test(url.protocol) ? url.toString() : null;
  } catch {
    return null;
  }
}

// A recipe someone sent: saved to Your recipes with where it came from, their marks in it.
async function openSharedRecipe() {
  const match = location.hash.match(/^#recipe=([A-Za-z0-9_-]+)/);
  if (!match) return;
  // The hash goes once it's read (after the first await, so a reload mid-cook doesn't jump
  // into the cook over the recipe someone sent).
  const clear = () =>
    history.replaceState(null, "", location.pathname + location.search);
  try {
    const data = await unpackRecipe(match[1]);
    clear();
    const text = String((data && data.text) || "").slice(0, 30000);
    if (!text.trim()) throw new Error("No recipe in the link.");
    const today = localDay(new Date());
    const book = {
      kind: ["link", "photo", "paste"].includes(data.kind)
        ? data.kind
        : "paste",
      text,
      url: safeLink(data.url),
      savedAt: today,
      sharedAt: today,
    };
    const marks = (Array.isArray(data.marks) ? data.marks : []).map((mark) => ({
      ...mark,
      from: "shared",
      at: today,
    }));
    const adds = (Array.isArray(data.adds) ? data.adds : [])
      .map((step) => String(step).replace(/\s+/g, " ").trim().slice(0, 300))
      .filter(Boolean)
      .slice(0, 20);
    keepBook(book, marks, adds, book.url || bookTitle(book));
  } catch {
    clear();
    showError("That recipe link could not be read.");
  }
}

function updateRecipeFavorite() {
  const button = $("recipeFavoriteBtn");
  const record =
    session.id &&
    RecipeManager.getRecipes().find((item) => item.id === session.id);
  button.hidden = !record;
  // The example isn't in Your recipes: nothing to star, and nothing of yours to share yet.
  $("recipeShareBtn").hidden =
    !record && Boolean(session.book) && session.book.kind === "example";
  const on = Boolean(record && record.favorite);
  button.textContent = on ? "★ Favorite" : "☆ Favorite";
  button.setAttribute("aria-pressed", on ? "true" : "false");
}

function toggleRecipeFavoriteHere() {
  if (!session.id) return;
  toggleRecipeFavorite(session.id);
  updateRecipeFavorite();
}

// ---------- The plan's link back to its recipe ----------

function renderPlanRecipe() {
  const bar = $("planRecipe");
  bar.hidden = !session.book;
  if (!session.book) return;
  const count = session.bookMarks.length + session.bookAdds.length;
  $("planMarks").textContent =
    recipeSignature() !== session.marksPlanned
      ? "The recipe has changed since this plan."
      : count
        ? `Timed with your ${count} change${count > 1 ? "s" : ""} to it.`
        : "Timed from the recipe as written.";
  renderScaleLine();
}

function renderScaleLine() {
  const scale = session.chart.scale;
  const planning = session.stage === "plan";
  const scaled = $("bookScale");
  scaled.replaceChildren();
  scaled.hidden = !scale || (scale.stated !== false && scale.factor === 1);
  if (scaled.hidden) return;
  if (scale.stated === false) {
    // No "serves" number in the recipe: the cook picks the batch, the headcount doesn't.
    scaled.append(
      scale.factor === 1
        ? "The recipe doesn't say how many it serves, so the plan makes it as written. "
        : `The plan makes ${batchName(scale.factor)} the recipe's own amounts are on its page. `,
    );
    if (!planning) return;
    [
      [0.5, "Half"],
      [1, "As written"],
      [1.5, "One and a half"],
      [2, "Double"],
      [3, "Triple"],
    ]
      .filter(([factor]) => factor !== scale.factor)
      .forEach(([factor, label], index) => {
        if (index) scaled.append(" · ");
        const pick = document.createElement("button");
        pick.type = "button";
        pick.className = "link-btn";
        pick.textContent = label;
        pick.addEventListener("click", () => setBatch(factor));
        scaled.append(pick);
      });
    return;
  }
  scaled.append(
    `The recipe serves ${scale.bookServings}. The plan's amounts are scaled for ${session.chart.servings}; the recipe's own are on its page. `,
  );
  if (planning) {
    const back = document.createElement("button");
    back.type = "button";
    back.className = "link-btn";
    back.textContent = `Cook it as written, for ${scale.bookServings}`;
    back.addEventListener("click", cookAsWritten);
    scaled.append(back);
  }
}

function bookRow(lines, marks, index) {
  const line = lines[index];
  const wrap = document.createElement("div");
  wrap.className = `book-row kind-${line.kind}`;
  const row = document.createElement("p");
  row.className = "book-line";
  wrap.append(row);
  if (
    line.kind === "cutoff" ||
    line.kind === "heading" ||
    line.kind === "title"
  ) {
    row.textContent = line.text;
    return wrap;
  }
  if (session.checking && line.kind === "ingredient") {
    const check = document.createElement("input");
    check.type = "checkbox";
    check.className = "have-check";
    check.checked = session.have.includes(index);
    check.setAttribute("aria-label", `Have it: ${line.text}`);
    check.addEventListener("change", () => setHave(index, check.checked));
    row.append(check, " ");
    wrap.classList.add("is-checking");
  } else if (line.kind === "ingredient" && session.have.length) {
    wrap.classList.toggle("is-need", !session.have.includes(index));
  }
  const own = marks.filter((mark) => mark.line === index);
  const pieces = own
    .filter((mark) => mark.value)
    .map((mark) => ({ start: mark.start, end: mark.end, mark }));
  ChompBook.spansOf(line).forEach((span) => {
    if (
      !pieces.some((piece) => span.start < piece.end && span.end > piece.start)
    ) {
      pieces.push({ start: span.start, end: span.end, span });
    }
  });
  pieces.sort((a, b) => a.start - b.start);
  let at = 0;
  pieces.forEach((piece) => {
    if (piece.start < at) return;
    if (piece.start > at) row.append(line.text.slice(at, piece.start));
    row.append(
      piece.mark
        ? markView(piece.mark)
        : spanButton(index, piece.start, piece.end, piece.span.text),
    );
    at = piece.end;
  });
  if (at < line.text.length) row.append(line.text.slice(at));
  const note = document.createElement("button");
  note.type = "button";
  note.className = "book-note-btn";
  note.textContent = "✎";
  note.setAttribute("aria-label", "Note on this line");
  note.addEventListener("click", () =>
    editMark({ line: index, start: 0, end: line.text.length, note: true }),
  );
  row.append(" ", note);
  own
    .filter((mark) => mark.note)
    .forEach((mark) => {
      const margin = document.createElement("button");
      margin.type = "button";
      margin.className = `book-margin ink-${mark.ink}`;
      margin.textContent = mark.note;
      margin.setAttribute(
        "aria-label",
        `Your ${mark.ink} note: ${mark.note}. Edit it`,
      );
      margin.addEventListener("click", () =>
        editMark({
          line: index,
          start: mark.start,
          end: mark.end,
          note: !mark.value,
        }),
      );
      wrap.append(margin);
    });
  if (bookEditing && bookEditing.line === index) {
    wrap.append(markEditor(lines, bookEditing));
  }
  return wrap;
}

function spanButton(line, start, end, text) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "book-span";
  button.textContent = text;
  button.setAttribute("aria-label", `${text}: write yours beside it`);
  button.addEventListener("click", () =>
    editMark({ line, start, end, note: false }),
  );
  return button;
}

function markView(mark) {
  const view = document.createElement("span");
  view.className = `book-mark ink-${mark.ink} kind-${mark.kind}`;
  const printed = document.createElement("s");
  printed.className = "book-printed";
  printed.textContent = mark.printed;
  const value = document.createElement("button");
  value.type = "button";
  value.className = "mark-value";
  value.textContent = mark.value;
  value.title =
    mark.kind === "reading"
      ? "The photo was read wrong; the card says this."
      : mark.from === "shared"
        ? `In ${mark.ink}, from whoever shared the recipe.`
        : mark.ink === "pen"
          ? "In pen: how this kitchen cooks it."
          : "In pencil: trying it.";
  value.setAttribute(
    "aria-label",
    `The recipe says ${mark.printed}; your ${mark.ink} mark says ${mark.value}. Edit it`,
  );
  value.addEventListener("click", () =>
    editMark({
      line: mark.line,
      start: mark.start,
      end: mark.end,
      note: false,
    }),
  );
  view.append(printed, " ", value);
  return view;
}

function editMark(target) {
  bookEditing = { ...target, focus: true };
  renderBook();
}

function markEditor(lines, target) {
  const existing = session.bookMarks.find(
    (mark) =>
      mark.line === target.line &&
      mark.start === target.start &&
      mark.end === target.end,
  );
  const printed = lines[target.line].text.slice(target.start, target.end);
  const box = document.createElement("form");
  box.className = "mark-editor";
  box.setAttribute(
    "aria-label",
    target.note ? "Note on this line" : `Mark ${printed}`,
  );
  let value = null;
  if (!target.note) {
    const label = document.createElement("label");
    label.textContent =
      session.batch !== 1 && glanceShown(lines)
        ? `The recipe says ${printed} for one batch. Yours, for one batch: `
        : `The recipe says ${printed}. Yours: `;
    value = document.createElement("input");
    value.type = "text";
    value.value = existing ? existing.value : "";
    value.placeholder = printed;
    value.maxLength = 80;
    label.append(value);
    box.append(label);
  }
  const noteLabel = document.createElement("label");
  noteLabel.textContent = target.note ? "Note: " : "Why (optional): ";
  const note = document.createElement("input");
  note.type = "text";
  note.value = existing ? existing.note : "";
  // The example fits what's marked: an oven runs hot, a step runs long, a recipe's too sweet.
  const span = ChompBook.spansOf(lines[target.line]).find(
    (item) => item.start === target.start && item.end === target.end,
  );
  note.placeholder = target.note
    ? "Use the dark pan"
    : span && span.kind === "temp"
      ? "Runs hot, check at 40"
      : span && span.kind === "time"
        ? "Took longer in my oven"
        : "Less is plenty";
  note.maxLength = 200;
  noteLabel.append(note);
  box.append(noteLabel);
  const inks = document.createElement("div");
  inks.className = "mark-inks";
  const name = `ink-${target.line}-${target.start}`;
  const ink = existing ? existing.ink : "pencil";
  [
    ["pencil", "Pencil: trying it"],
    ["pen", "Pen: how we cook it"],
  ].forEach(([id, text]) => {
    const option = document.createElement("label");
    const radio = document.createElement("input");
    radio.type = "radio";
    radio.name = name;
    radio.value = id;
    radio.checked = ink === id;
    option.append(radio, ` ${text}`);
    inks.append(option);
  });
  box.append(inks);
  let reading = null;
  if (!target.note && session.book.kind === "photo") {
    const option = document.createElement("label");
    option.className = "mark-reading";
    reading = document.createElement("input");
    reading.type = "checkbox";
    reading.checked = Boolean(existing && existing.kind === "reading");
    option.append(reading, " The photo was read wrong (the card says this)");
    box.append(option);
  }
  const buttons = document.createElement("div");
  buttons.className = "mark-buttons";
  const save = document.createElement("button");
  save.type = "submit";
  save.textContent = "Save";
  buttons.append(save);
  if (existing) {
    const erase = document.createElement("button");
    erase.type = "button";
    erase.className = "btn-secondary";
    erase.textContent = "Erase";
    erase.addEventListener("click", () => saveMark(target, null));
    buttons.append(erase);
  }
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "link-btn";
  cancel.textContent = "Cancel";
  cancel.addEventListener("click", () => {
    bookEditing = null;
    renderBook();
  });
  buttons.append(cancel);
  box.append(buttons);
  box.addEventListener("submit", (event) => {
    event.preventDefault();
    const picked = box.querySelector(`input[name="${name}"]:checked`);
    saveMark(target, {
      line: target.line,
      start: target.start,
      end: target.end,
      printed,
      value: value ? value.value : "",
      note: note.value,
      ink: picked ? picked.value : "pencil",
      kind: reading && reading.checked ? "reading" : "book",
      from: "you",
      at: localDay(new Date()),
    });
  });
  box.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    bookEditing = null;
    renderBook();
  });
  return box;
}

// raw null erases the mark on that span. A mark with neither a value nor a note erases too.
function saveMark(target, raw) {
  const lines = bookLines();
  const others = session.bookMarks.filter(
    (mark) =>
      !(
        mark.line === target.line &&
        mark.start === target.start &&
        mark.end === target.end
      ),
  );
  session.bookMarks = ChompBook.normalizeMarks(
    raw ? [...others, raw] : others,
    lines,
  );
  bookEditing = null;
  rememberChart();
  render();
}

function batchName(factor) {
  if (factor === 0.5) return "half a batch;";
  if (factor === 1.5) return "a batch and a half;";
  if (factor === 2) return "a double batch;";
  if (factor === 3) return "a triple batch;";
  return `${factor} batches;`;
}

// A batch the cook picks, for a book that doesn't say how many it serves.
function setBatch(factor) {
  if (!session.chart || !session.chart.scale) return;
  session.chart = ChompPlan.normalizeChart(
    ChompBook.scaleBy(session.chart, factor),
  );
  session.signature = "";
  rememberChart();
  render();
  showToast(
    factor === 1
      ? "Back to the recipe's amounts."
      : `Amounts set to ${batchName(factor).replace(";", "")}.`,
  );
}

function cookAsWritten() {
  const chart = session.chart;
  if (!chart || !chart.scale) return;
  session.chart = ChompPlan.normalizeChart(
    ChompBook.scaleChart(chart, chart.scale.bookServings),
  );
  session.signature = "";
  rememberChart();
  render();
  showToast(`Back to the recipe's amounts, for ${chart.scale.bookServings}.`);
}

// How much the plan makes, for a recipe that gives no "serves" number: "Makes 2 loaves" from
// "Makes 1 loaf" at a double batch. A headcount doesn't scale those, so it isn't servings.
function yieldText(chart) {
  const scale = chart.scale;
  if (!scale || scale.stated !== false || !session.book) return null;
  const factor = scale.factor || 1;
  const line = bookLines().find((item) => item.kind === "yield");
  const said = line
    ? line.text.replace(/^(makes|yields?|yield)\s*:?\s*/i, "").trim()
    : "";
  if (!said) {
    return factor === 1 ? "As written" : `${batchWords(factor)} batch`;
  }
  const scaled = ChompBook.scaleLine(said, factor);
  return factor === 1 || scaled !== said
    ? `Makes ${scaled}`
    : `Makes ${said}, ${batchWords(factor).toLowerCase()} batch`;
}

// When you eat leads, large; when to start is next; the batch and the length are plain facts
// after them. Four equal pills read as four equal questions.
function renderClockLine() {
  const chart = session.chart;
  const span = ChompPlan.spanMinutes(chart);
  const facts = [
    yieldText(chart) ||
      `${chart.servings} ${chart.servings === 1 ? "serving" : "servings"}${chart.ask.people ? " (assumed)" : ""}`,
  ];
  let eat = "";
  let start = "";
  if (session.stage === "cook") {
    const began = new Date(session.startedAt);
    const minute = nowMinute();
    const plate = atMinute(began, span);
    // Started off the plan's own clock: say dinner moved, not two equal facts.
    const serve = ChompPlan.serveDate(chart, began);
    const moved = chart.mealAt && serve && Math.abs(serve - plate) > 5 * 60000;
    start =
      minute < 0
        ? `starts ${dayTimeLabel(began)}`
        : `${ChompPlan.formatDuration(minute)} in`;
    eat = moved
      ? `eat around ${dayTimeLabel(plate)}, moved from ${dayTimeLabel(serve)}`
      : `eat around ${dayTimeLabel(plate)}`;
  } else {
    facts.push(`${ChompPlan.formatDuration(span)} of cooking`);
    if (needsDay(chart)) {
      if (chart.serveAt) eat = `eat at ${timeLabel(chart.serveAt)} on the day`;
    } else {
      const now = new Date();
      const serve = ChompPlan.serveDate(chart, now);
      if (serve) {
        const from = suggestedFrom(chart);
        if (from < now - 60000) {
          start = "start now";
          eat = `eat around ${dayTimeLabel(atMinute(now, span))}`;
        } else {
          start = `start ${dayTimeLabel(from)}`;
          eat = `eat ${dayTimeLabel(serve)}`;
        }
      }
    }
  }
  const piece = (text, kind) => {
    const part = document.createElement("span");
    part.className = kind;
    part.textContent = text.charAt(0).toUpperCase() + text.slice(1);
    return part;
  };
  const clock = $("chartClock");
  clock.replaceChildren(
    ...(eat ? [piece(eat, "clock-eat")] : []),
    ...(start ? [piece(start, "clock-start")] : []),
    piece(facts.join(" · "), "clock-facts"),
  );
}

function dishIndex(id) {
  const index = session.chart.dishes.findIndex((dish) => dish.id === id);
  return index < 0 ? 0 : index % 6;
}

// The kitchen at a glance: a thin row per oven, burner, piece of gear and cook, so a clash
// or a gap shows before it happens. Oven bars carry their temperature.
// Times across the chart line up with the clock: lines on the hour (or the half hour, or
// every 15 minutes for a short cook), not every so many minutes from whenever it started.
function spanMarks(start, span, visible = span) {
  if (hasClock()) return clockMarks(start, span, visible);
  const tick =
    [5, 15, 30, 60, 120, 360, 720, 1440].find((step) => step >= visible / 6) ||
    1440;
  const marks = [];
  for (let mark = tick; mark < span; mark += tick) marks.push(mark);
  return marks;
}

function clockMarks(start, span, visible = span) {
  // About five marks across what's drawn: an hour apart for a five-hour roast, closer when a
  // long wait is folded out of it.
  const tick =
    [5, 15, 30, 60, 120, 360, 720, 1440].find((step) => step >= visible / 6) ||
    1440;
  const clock = start.getHours() * 60 + start.getMinutes();
  const offset = tick < 1440 ? (tick - (clock % tick)) % tick : 0;
  const marks = [];
  for (let mark = offset; mark <= span; mark += tick) marks.push(mark);
  return marks;
}

function addGridLines(track, marks, fit) {
  marks.forEach((mark) => {
    if (mark <= 0 || mark >= fit.span || fit.folded(mark)) return;
    const line = document.createElement("div");
    line.className = "grid-line";
    line.style.left = `${fit.at(mark) * 100}%`;
    track.append(line);
  });
  // A folded wait shows as a hatched break, so the shortened time never reads as real.
  fit.folds.forEach((fold) => {
    const band = document.createElement("div");
    band.className = "fold-band";
    band.style.left = `${fit.at(fold.from) * 100}%`;
    band.style.width = `${(fit.at(fold.to) - fit.at(fold.from)) * 100}%`;
    track.append(band);
  });
}

// Short clock labels so several fit on a phone: "8 PM", "8:30", "9 PM".
function axisTime(date, span) {
  if (span > 1440) return clockLabel(date);
  const hour = date.getHours();
  const minutes = date.getMinutes();
  if (minutes) return `${hour % 12 || 12}:${String(minutes).padStart(2, "0")}`;
  return `${hour % 12 || 12} ${hour < 12 ? "AM" : "PM"}`;
}

// Labels at the clock marks. Near the Now tag a label steps aside rather than hide under it.
function axisLabels(axis, start, marks, fit, minute = null) {
  const span = fit.span;
  marks.forEach((mark) => {
    if (minute !== null && Math.abs(fit.at(mark) - fit.at(minute)) < 0.15)
      return;
    const label = document.createElement("span");
    const at = fit.at(mark);
    label.style.left = `${at * 100}%`;
    if (at > 0.85) label.className = "at-end";
    else if (at < 0.06) label.className = "at-start";
    label.textContent = hasClock()
      ? axisTime(atMinute(start, mark), span)
      : minuteLabel(mark);
    axis.append(label);
  });
}

function nowPercent(minute, fit) {
  return `${fit.at(minute) * 100}%`;
}

// The start, the round times across the cook, and the moment it finishes.
// A round mark that would land on either end is left off so two labels don't share a spot.
function axisMarks(start, fit) {
  // Each fold's label sits mid-break and is wider than a time, so no time sits next to it,
  // not even the start.
  const crowds = (mark) =>
    fit.folds.some(
      (fold) =>
        Math.abs(fit.at(mark) - fit.at((fold.from + fold.to) / 2)) < 0.17,
    );
  const inner = spanMarks(start, fit.span, fit.visible).filter((mark) => {
    const at = fit.at(mark);
    return !fit.folded(mark) && at > 0.12 && at < 0.88;
  });
  return [0, ...inner, fit.span].filter((mark) => !crowds(mark));
}

// The time a folded break stands for, written on the axis over it.
function foldLabels(axis, fit) {
  fit.folds.forEach((fold) => {
    const label = document.createElement("span");
    label.className = "fold-tag";
    label.style.left = `${fit.at((fold.from + fold.to) / 2) * 100}%`;
    label.textContent = `⋯ ${ChompPlan.formatDuration(fold.minutes)}`;
    label.title = `${ChompPlan.formatDuration(fold.minutes)} with nothing to do, drawn short`;
    axis.append(label);
  });
}

// Where the step happens, in the words a cook uses. The temperature rides with the oven.
function stationLabel(step) {
  if (step.uses === "oven") return step.ovenF ? `Oven ${step.ovenF}°` : "Oven";
  if (step.uses === "burner") return "Stove";
  if (step.uses === "hands") return "Hands";
  if (step.uses === "none") return "Rest";
  return step.lane || "";
}

// What a row says about its step during the cook: nothing while it waits its turn (the time
// says when), and the state once it's this step's moment.
function stepState(step, status, exact) {
  if (status === "done") return "Done";
  if (status === "due") return "Start now";
  if (status === "late") return "Running long";
  if (status === "running") {
    const left = Math.ceil(step.startMinute + step.durationMinutes - exact);
    return left > 0 ? `${ChompPlan.formatDuration(left)} left` : "Almost done";
  }
  const blocker = ChompPlan.blockedBy(session.chart, step, session.marks);
  if (blocker && nowMinute() >= step.startMinute) {
    return `After ${lowerFirst(blocker.name)}`;
  }
  return "";
}

function progressOf(step, exact, fit) {
  // Across a folded break the bar isn't drawn to scale, so its fill follows the drawing.
  const end = step.startMinute + step.durationMinutes;
  const part = fit
    ? (fit.at(exact) - fit.at(step.startMinute)) /
      Math.max(fit.at(end) - fit.at(step.startMinute), 0.0001)
    : (exact - step.startMinute) / step.durationMinutes;
  return `${Math.round(Math.min(1, Math.max(0, part)) * 100)}%`;
}

function renderChart() {
  const chart = session.chart;
  const root = $("timeChart");
  root.replaceChildren();
  $("dayHeading").classList.toggle("hidden", session.stage !== "plan");
  const fit = ChompPlan.timeScale(chart);
  const start = viewStart();
  const minute = nowMinute();
  const exact = exactMinute();
  const cooking = session.stage === "cook";
  const marks = spanMarks(start, fit.span, fit.visible);
  const slack = ChompPlan.slackOf(chart);
  const menu = chart.dishes.length > 1;
  const flow = ChompPlan.flowOf(chart);
  // Time order is the cook. At one minute, the hands work comes before the thing you start
  // and leave, and a long step sits above a short one so the bar that spans is the anchor.
  const steps = [...chart.steps].sort(
    (a, b) =>
      a.startMinute - b.startMinute ||
      (a.uses === "hands" ? 0 : 1) - (b.uses === "hands" ? 0 : 1) ||
      b.durationMinutes - a.durationMinutes,
  );

  if (menu) {
    const legend = document.createElement("ul");
    legend.className = "dish-legend";
    chart.dishes
      .filter((dish) => steps.some((step) => step.dish === dish.id))
      .forEach((dish) => {
        const item = document.createElement("li");
        item.className = `dish-${dishIndex(dish.id)}`;
        const early = dish.before
          ? ` · out ${ChompPlan.formatDuration(dish.before)} early`
          : "";
        item.textContent = dish.name + early;
        legend.append(item);
      });
    root.append(legend);
  }

  const keys = [];
  if (!cooking && steps.some((step) => slack[step.id] === 0)) {
    keys.push("An outlined step can't run late without moving dinner.");
  }
  if (fit.folds.length) {
    keys.push("Hatched breaks are long waits, drawn short.");
  }
  if (keys.length) {
    const key = document.createElement("p");
    key.className = "chart-key";
    key.textContent = keys.join(" ");
    root.append(key);
  }

  const scale = document.createElement("div");
  scale.className = "chart-scale";
  scale.setAttribute("aria-hidden", "true");
  const axis = document.createElement("div");
  axis.className = "chart-axis";
  axisLabels(axis, start, axisMarks(start, fit), fit, minute);
  foldLabels(axis, fit);
  if (minute !== null) {
    const tag = document.createElement("span");
    tag.className = "now-tag";
    tag.textContent = "Now";
    tag.style.left = nowPercent(minute, fit);
    axis.append(tag);
  }
  scale.append(axis);
  root.append(scale);

  steps.forEach((step) => {
    const status = cooking ? statusOf(step) : "planned";
    const at = minuteLabel(step.startMinute);
    const where = stationLabel(step);
    const length = ChompPlan.formatDuration(step.durationMinutes);
    const state = cooking ? stepState(step, status, exact) : "";
    const picked = session.pickedStep === step.id;
    const row = document.createElement("div");
    row.className = `step-row is-pickable is-${status}`;
    row.classList.toggle("is-picked", picked);
    // A step with no dish of its own takes the dish its food comes from (carving the rib).
    const dish = step.dish || flow.dishes[step.id] || "";
    if (menu) {
      row.classList.add(dish ? `dish-${dishIndex(dish)}` : "is-shared");
    }
    row.dataset.step = step.id;
    row.tabIndex = 0;
    row.setAttribute("role", "button");
    row.setAttribute("aria-pressed", picked ? "true" : "false");
    row.setAttribute("aria-label", `${at}, ${step.name}, ${where}, ${length}`);
    const choose = () => pickStep(step.id);
    row.addEventListener("click", choose);
    row.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      choose();
    });

    const name = document.createElement("div");
    name.className = "step-name";
    const time = document.createElement("time");
    time.className = "step-at";
    time.textContent = at;
    const title = document.createElement("span");
    title.className = "step-title";
    title.textContent = step.name;
    const into = intoLine(step, flow.exits[step.id]);
    if (into) title.append(into);
    const side = document.createElement("span");
    side.className = state ? "step-side step-state" : "step-side step-length";
    side.textContent = state || (where ? `${where} · ${length}` : length);
    name.append(time, title, side);

    const track = document.createElement("div");
    track.className = "track";
    addGridLines(track, marks, fit);
    const bar = document.createElement("div");
    bar.className = `bar ${status}`;
    if (menu) {
      bar.classList.add(dish ? `dish-${dishIndex(dish)}` : "is-shared");
    }
    if (!cooking && slack[step.id] === 0) bar.classList.add("is-critical");
    if (flow.exits[step.id]) bar.classList.add("is-exit");
    if (status === "running") {
      bar.dataset.start = String(step.startMinute);
      bar.dataset.length = String(step.durationMinutes);
      bar.style.setProperty("--progress", progressOf(step, exact, fit));
    }
    const from = fit.at(step.startMinute);
    const to = fit.at(step.startMinute + step.durationMinutes);
    bar.style.left = `${from * 100}%`;
    bar.style.width = `${Math.max((to - from) * 100, 1.2)}%`;
    track.append(bar);
    step.cues.forEach((cue) => {
      const clue = document.createElement("div");
      clue.className = "cue-mark";
      clue.style.left = `${fit.at(step.startMinute + cue.afterMinutes) * 100}%`;
      clue.title = cue.text;
      track.append(clue);
    });
    if (minute !== null) {
      const line = document.createElement("div");
      line.className = "now-line";
      line.style.left = nowPercent(minute, fit);
      track.append(line);
    }
    row.append(name, track);
    root.append(row);
    // A tapped step explains itself right where the finger is, not in a card off screen.
    if (picked) root.append(stepDetail(step));
  });
  drawFlow();
  watchFlow(root);
}

// Under a step's name: what goes in there, and the dish that leaves when its chain ends.
function intoLine(step, exit) {
  const names = step.adds.map(ChompPlan.shortIngredient).filter(Boolean);
  if (!names.length && !exit) return null;
  const line = document.createElement("span");
  line.className = "step-in";
  if (names.length) {
    const adds = document.createElement("span");
    adds.textContent =
      names.length > 4
        ? `+ ${names.slice(0, 4).join(", ")} and ${names.length - 4} more`
        : `+ ${names.join(", ")}`;
    line.append(adds);
  }
  if (exit) {
    const out = document.createElement("span");
    out.className = "step-out";
    out.textContent = `→ ${exit}`;
    line.append(out);
  }
  return line;
}

// The food's path, drawn over the chart like a recipe flowchart on a clock: a line runs from
// the end of each step to the start of the step its food goes on to. Joins on the plate are
// dashed. The tapped step's lines light up.
function drawFlow() {
  const root = $("timeChart");
  const old = root.querySelector(".flow-links");
  if (old) old.remove();
  const chart = session.chart;
  if (!chart || !root.offsetParent) return;
  const box = root.getBoundingClientRect();
  const barOf = (id) =>
    root.querySelector(`.step-row[data-step="${CSS.escape(id)}"] .bar`);
  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("class", "flow-links");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("width", String(box.width));
  svg.setAttribute("height", String(box.height));
  ChompPlan.flowOf(chart).edges.forEach((edge) => {
    const from = barOf(edge.from);
    const to = barOf(edge.to);
    if (!from || !to) return;
    const a = from.getBoundingClientRect();
    const b = to.getBoundingClientRect();
    const down = b.top >= a.top;
    const x1 = a.right - box.left;
    const y1 = (down ? a.bottom : a.top) - box.top;
    const x2 = b.left - box.left;
    const y2 = (down ? b.top : b.bottom) - box.top;
    const bend = (y2 - y1) / 2;
    const lit =
      session.pickedStep === edge.from || session.pickedStep === edge.to;
    const kind = `${edge.join ? " is-join" : ""}${lit ? " is-lit" : ""}`;
    const path = document.createElementNS(svgNS, "path");
    path.setAttribute("class", `flow-link${kind}`);
    path.setAttribute(
      "d",
      `M${x1} ${y1} C${x1} ${y1 + bend} ${x2} ${y2 - bend} ${x2} ${y2}`,
    );
    const dot = document.createElementNS(svgNS, "circle");
    dot.setAttribute("class", `flow-dot${kind}`);
    dot.setAttribute("cx", String(x2));
    dot.setAttribute("cy", String(y2));
    dot.setAttribute("r", "2.5");
    svg.append(path, dot);
  });
  root.append(svg);
}

// Rows change height when the page reflows (a rotated phone, a font arriving), so the lines
// are redrawn whenever the chart's size changes.
let flowWatcher = null;
function watchFlow(root) {
  if (flowWatcher || typeof ResizeObserver !== "function") return;
  flowWatcher = new ResizeObserver(() => drawFlow());
  flowWatcher.observe(root);
}

function stepDetail(step) {
  const box = document.createElement("div");
  box.className = "step-detail";
  box.setAttribute("aria-live", "polite");
  const say = document.createElement("p");
  say.className = "step-detail-say";
  say.textContent = step.nudge || step.name;
  const test = document.createElement("p");
  test.className = "step-detail-test";
  test.textContent = `Done when ${lowerFirst(step.doneTest)}.`.replace(
    /\.\.$/,
    ".",
  );
  box.append(say);
  if (step.adds.length) box.append(addsList(step));
  if (step.cues.length) {
    const cues = document.createElement("ul");
    cues.className = "step-cues";
    step.cues.forEach((cue) => {
      const item = document.createElement("li");
      const when = cue.afterMinutes
        ? `At ${ChompPlan.formatDuration(cue.afterMinutes)}: `
        : "";
      item.textContent = when + cue.text;
      cues.append(item);
    });
    box.append(cues);
  }
  box.append(test);
  const slack = ChompPlan.slackOf(session.chart)[step.id];
  const give = document.createElement("p");
  give.className = "step-detail-slack";
  give.textContent =
    slack === 0
      ? "This one sets dinner time. If it runs long, dinner waits."
      : `It can slip ${ChompPlan.formatDuration(slack)} without holding up dinner.`;
  box.append(give);
  const dish = (session.chart.dishes || []).find(
    (item) => item.id === step.dish,
  );
  if (dish && dish.note) {
    const note = document.createElement("p");
    note.className = "step-detail-tip";
    note.textContent = dish.note;
    box.append(note);
  }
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

// The ingredients, tucked under the timeline: what the meal uses, for checking and copying.
// Chomptron's job is the timing; this isn't a shopping trip.
// The shopping list, open on the plan: plan the cook, decide, buy, then cook it later. Totals
// grouped by store aisle, one box per thing; ticking it means you have it, and the plan
// remembers. What the plan already counted as on hand (salt, oil, what you said you had)
// sits at the bottom, ticked, in case it isn't. By step is the recipe-card view, for seeing
// an ingredient split across steps before measuring.
function renderNeed() {
  const panel = $("needPanel");
  const products = session.chart.products;
  const show = session.stage === "plan" && products.length > 0;
  panel.classList.toggle("hidden", !show);
  if (!show) return;
  const toBuy = products.filter((product) => !product.have);
  $("needCount").textContent = toBuy.length
    ? `${toBuy.length} to buy`
    : "You have everything";
  const bySteps =
    needView === "steps" && session.chart.steps.some((s) => s.adds.length);
  $("needStepsTab").setAttribute("aria-selected", String(bySteps));
  $("needTotalsTab").setAttribute("aria-selected", String(!bySteps));
  $("stepIngredients").hidden = !bySteps;
  $("productList").hidden = bySteps;
  $("copyListBtn").hidden = !toBuy.length;
  if (bySteps) {
    renderStepIngredients();
    return;
  }
  const groups = ChompPlan.SECTIONS.map((section) => ({
    title: section,
    items: toBuy.filter((product) => product.section === section),
  })).filter((group) => group.items.length);
  const onHand = products.filter((product) => product.have);
  if (onHand.length) groups.push({ title: "Already on hand", items: onHand });
  $("productList").replaceChildren(
    ...groups.map((group) => {
      const box = document.createElement("div");
      box.className = "product-aisle";
      const title = document.createElement("h4");
      title.className = "product-section";
      title.textContent = group.title;
      const list = document.createElement("ul");
      list.append(...group.items.map(productRow));
      box.append(title, list);
      return box;
    }),
  );
}

function productRow(product) {
  const row = document.createElement("li");
  row.className = "product-row";
  row.classList.toggle("is-have", product.have);
  const label = document.createElement("label");
  const box = document.createElement("input");
  box.type = "checkbox";
  box.checked = product.have;
  box.addEventListener("change", () => {
    product.have = box.checked;
    rememberChart();
    renderNeed();
  });
  const name = document.createElement("span");
  name.className = "product-name";
  name.textContent = product.name;
  label.append(box, name);
  row.append(label);
  if (product.amount) {
    const amount = document.createElement("span");
    amount.className = "product-amount";
    amount.textContent = product.amount;
    row.append(amount);
  }
  return row;
}

// Totals by aisle open first: the list is for the store. By step is a tap away.
let needView = "totals";

function setNeedView(view) {
  needView = view === "steps" ? "steps" : "totals";
  renderNeed();
}

// "1 small clove" and "garlic (minced)" from "1 small clove garlic (minced)".
function splitAdd(line, product) {
  const text = String(line);
  const lower = text.toLowerCase();
  const name = product ? product.name : ChompPlan.shortIngredient(text);
  const at = name ? lower.indexOf(name.toLowerCase()) : -1;
  if (at <= 0) {
    // The line words the product its own way ("1 teaspoon fresh minced ginger" for "fresh
    // ginger"): take the leading number and unit as the amount.
    const lead = text.match(
      /^([\d½¼¾⅓⅔⅛.\/\s–-]+(?:(?:small |large )?(?:cups?|tablespoons?|teaspoons?|tbsps?|tsps?|pounds?|lbs?|ounces?|oz|grams?|g|kg|ml|cloves?|cans?|sprigs?|pinch(?:es)?)\b)?)\s*(.+)$/i,
    );
    if (lead && /\d|½|¼|¾/.test(lead[1])) {
      return { amount: lead[1].trim(), name: lead[2].trim() };
    }
    return { amount: "", name: text };
  }
  return { amount: text.slice(0, at).trim(), name: text.slice(at).trim() };
}

function stepIngredientGroups(chart) {
  const steps = [...chart.steps]
    .filter((step) => step.adds.length)
    .sort((a, b) => a.startMinute - b.startMinute);
  const groups = steps.map((step) => ({
    step,
    items: step.adds.map((line) => {
      const product = ChompPlan.productOf(line, chart.products);
      return { line, product, ...splitAdd(line, product) };
    }),
  }));
  const stepsOf = new Map();
  groups.forEach((group) =>
    group.items.forEach((item) => {
      if (!item.product) return;
      const list = stepsOf.get(item.product) || [];
      if (!list.includes(group.step)) list.push(group.step);
      stepsOf.set(item.product, list);
    }),
  );
  const unused = chart.products.filter((product) => !stepsOf.has(product));
  return { groups, stepsOf, unused };
}

function showStepInChart(id) {
  if (session.pickedStep !== id) pickStep(id);
  const row = document.querySelector(
    `.step-row[data-step="${CSS.escape(id)}"]`,
  );
  if (row) row.scrollIntoView({ behavior: "smooth", block: "center" });
}

function renderStepIngredients() {
  const chart = session.chart;
  const box = $("stepIngredients");
  const { groups, stepsOf, unused } = stepIngredientGroups(chart);
  const menu = chart.dishes.length > 1;
  const flow = ChompPlan.flowOf(chart);
  const sections = groups.map(({ step, items }) => {
    const section = document.createElement("section");
    section.className = "ingredient-step";
    const dish = step.dish || flow.dishes[step.id] || "";
    if (menu && dish) section.classList.add(`dish-${dishIndex(dish)}`);
    const head = document.createElement("button");
    head.type = "button";
    head.className = "ingredient-step-head";
    head.addEventListener("click", () => showStepInChart(step.id));
    const at = document.createElement("time");
    at.textContent = minuteLabel(step.startMinute);
    const name = document.createElement("span");
    name.textContent = step.name;
    head.append(at, name);
    const list = document.createElement("ul");
    items.forEach((item) => {
      const row = document.createElement("li");
      row.className = "ingredient-line";
      const what = document.createElement("span");
      what.className = "ingredient-name";
      what.textContent = item.name;
      const amount = document.createElement("span");
      amount.className = "ingredient-amount";
      amount.textContent = item.amount;
      row.append(amount, what);
      const others = item.product
        ? (stepsOf.get(item.product) || []).filter((other) => other !== step)
        : [];
      if (others.length) {
        row.classList.add("is-split");
        const split = document.createElement("span");
        split.className = "ingredient-split";
        const total = item.product.amount
          ? `${item.product.amount} in all · `
          : "";
        split.textContent = `${total}also in ${others
          .map((other) => lowerFirst(other.name))
          .join(", ")}`;
        row.append(split);
      }
      list.append(row);
    });
    section.append(head, list);
    return section;
  });
  if (unused.length) {
    const section = document.createElement("section");
    section.className = "ingredient-step";
    const head = document.createElement("p");
    head.className = "ingredient-step-head";
    head.textContent = "Also on the list";
    const list = document.createElement("ul");
    unused.forEach((product) => {
      const row = document.createElement("li");
      row.className = "ingredient-line";
      const amount = document.createElement("span");
      amount.className = "ingredient-amount";
      amount.textContent = product.amount || "";
      const what = document.createElement("span");
      what.className = "ingredient-name";
      what.textContent = product.name;
      row.append(amount, what);
      list.append(row);
    });
    section.append(head, list);
    sections.push(section);
  }
  box.replaceChildren(...sections);
}

// What's left to buy, by aisle, for a notes app or a text to whoever is going to the store.
function ingredientsText() {
  const chart = session.chart;
  const toBuy = chart.products.filter((item) => !item.have);
  const lines = [`${chart.title}: shopping list`];
  ChompPlan.SECTIONS.forEach((section) => {
    const items = toBuy.filter((item) => item.section === section);
    if (!items.length) return;
    lines.push("", section);
    items.forEach((item) =>
      lines.push(`- ${item.name}${item.amount ? ` (${item.amount})` : ""}`),
    );
  });
  return lines.join("\n");
}

function copyIngredients() {
  if (!session.chart) return;
  const text = ingredientsText();
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(
      () => showToast("Shopping list copied."),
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
    meta.textContent = isHeld(step, minute)
      ? `${step.lane} · Running over`
      : status === "late"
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
  // The fix for a late step sits on the step, not at the foot of the chart.
  if (status === "late" && !isHeld(step, minute)) {
    const shift = document.createElement("button");
    shift.type = "button";
    shift.className = "link-btn live-shift";
    shift.textContent = "Running long? Shift the rest";
    shift.addEventListener("click", shiftChart);
    copy.append(shift);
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

// A late step the last shift made room for, and still inside that room.
function isHeld(step, minute) {
  return (session.held[step.id] ?? -Infinity) > minute;
}

function needsShift(minute) {
  return session.chart.steps.some(
    (step) => statusOf(step) === "late" && !isHeld(step, minute),
  );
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
  // One Shift the rest moves everything that ran long: offer it once.
  items
    .flatMap((item) => [...item.querySelectorAll(".live-shift")])
    .slice(1)
    .forEach((link) => link.remove());
  $("liveSteps").replaceChildren(...items);
  $("liveStatus").textContent = liveLine(minute, active);
  const tip = ChompPlan.activeTip(session.chart, minute, session.marks);
  $("tipText").textContent = tip ? `Tip: ${tip}` : "";
  $("tipText").hidden = !tip;
  // Once plates are up, the cook's controls have nothing left to do.
  const over = finished();
  $("soundBtn").hidden = over;
  // (Big screen stays reachable while it's on, so it can be turned off.)
  document.querySelector(".cook-tools").hidden =
    over && !document.body.classList.contains("big-screen");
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
  if (late && needsShift(minute))
    return "Running long. Tap Done when it's done, or Shift the rest and I'll move only what waits on it.";
  if (late) return "Running over. The rest is moved; tap Done when it's done.";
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
  const late = cooking && needsShift(nowMinute());
  const soon = !cooking && cookIsSoon(session.chart);
  shift.classList.toggle("hidden", !late);
  $("eatingBtn").classList.toggle("hidden", !canServe());
  primary.classList.toggle("hidden", cooking);
  primary.classList.toggle("is-early", !cooking && !soon);
  primary.textContent = soon ? "Start cooking now" : "Start the clock early";
  primary.onclick = cooking ? null : beginCook;
  // Planning, the way to start sits under the clock line, not after the whole chart. Cooking,
  // Shift and We're eating stay under the chart they act on.
  const actions = document.querySelector("#chartPanel .recipe-actions");
  const anchor = cooking ? document.querySelector(".new-plan") : $("whenPanel");
  if (actions.nextElementSibling !== anchor)
    anchor.parentElement.insertBefore(actions, anchor);
  document.querySelector(".new-plan").textContent =
    cooking && !finished() ? "Leave this cook" : "Add another recipe";
}

function moveNowLine() {
  if (!session.chart || session.stage !== "cook") return;
  const fit = ChompPlan.timeScale(session.chart);
  const minute = nowMinute();
  document.querySelectorAll(".now-line, .now-tag").forEach((line) => {
    line.style.left = nowPercent(minute, fit);
  });
  const exact = exactMinute();
  document.querySelectorAll(".bar.running[data-start]").forEach((bar) => {
    const step = {
      startMinute: Number(bar.dataset.start),
      durationMinutes: Number(bar.dataset.length),
    };
    bar.style.setProperty("--progress", progressOf(step, exact, fit));
  });
}

// A finished plan to look at before typing anything. It opens like a shared plan and is
// only saved if the person starts cooking it.
const EXAMPLES = {
  "roast-chicken": "Example: roast chicken dinner",
  enchiladas: "Example: chicken enchiladas with rice and a chopped salad",
  "spaghetti-and-meatballs":
    "Example: spaghetti and meatballs with garlic bread and Caesar salad",
  "pancake-breakfast": "Example: pancake breakfast",
  "christmas-dinner": "Example: Christmas prime rib dinner",
  "christmas-ham": "Example: Christmas ham dinner",
  "christmas-morning": "Example: Christmas morning breakfast",
  "new-years-eve": "Example: New Year's Eve steak and lobster for two",
};

// The first screen shows one recipe in use: the card, the copy you cook from, and a mark in
// pen beside the printed time. The plan it makes is the roast chicken example, so the mark
// matches it: the card says 1 hr 10 min, the cook's pen says 1 hr 15, and the plan roasts 75.
const EXAMPLE_BOOK = `Sunday Roast Chicken
Serves 4
1 whole chicken, about 4 lb
1 tbsp plus 1 tsp kosher salt
1 tsp black pepper
4 tbsp olive oil
1 lemon, halved
2 lb Yukon Gold potatoes
1 tsp dried rosemary
1 lb green beans
2 cloves garlic, minced
1 tbsp butter
2 tbsp flour
1 1/2 cups chicken broth
The night before, pat the chicken dry, rub it with 1 tbsp of the salt, and leave it uncovered in the fridge.
Heat the oven to 425°F. Rub the chicken with 2 tbsp oil and the pepper, and put the lemon inside.
Roast 1 hr 10 min, until the thigh reads 165°F. Rest it 15 min before carving.
Cut the potatoes, toss them with the rest of the oil and salt and the rosemary, and roast alongside for 45 min.
Stir the flour into the pan juices, whisk in the broth, and simmer 10 min for gravy.
Cook the green beans with the butter and garlic, 8 min.`;
const EXAMPLE_MARK = {
  printed: "1 hr 10 min",
  value: "1 hr 15 min",
  note: "Took longer in my oven",
};

function exampleMarks(lines) {
  const line = lines.findIndex((item) =>
    item.text.includes(EXAMPLE_MARK.printed),
  );
  if (line < 0) return [];
  const start = lines[line].text.indexOf(EXAMPLE_MARK.printed);
  return ChompBook.normalizeMarks(
    [
      {
        ...EXAMPLE_MARK,
        line,
        start,
        end: start + EXAMPLE_MARK.printed.length,
        ink: "pen",
        kind: "book",
        from: "you",
        at: localDay(new Date()),
      },
    ],
    lines,
  );
}

// The original, as printed: the same lines, no marks.
function exampleCard(lines) {
  const card = document.createElement("div");
  card.className = "index-card";
  lines.forEach((line) => {
    const row = document.createElement("p");
    row.className = line.kind === "title" ? "card-title" : "";
    row.textContent = line.text;
    card.append(row);
  });
  return card;
}

function renderExampleCard() {
  const lines = ChompBook.parseBook(EXAMPLE_BOOK);
  const marks = exampleMarks(lines);
  const roast = marks.length ? marks[0].line : 0;
  const only = [0, 1, roast];
  const original = $("exampleOriginal");
  if (original) {
    original.replaceChildren(
      ...only.map((index) => {
        const line = lines[index];
        const row = document.createElement("p");
        row.className = line.kind === "title" ? "card-title" : "";
        row.textContent = line.text;
        return row;
      }),
    );
  }
  // The copy, read-only: the printed time struck through, the pen beside it.
  $("exampleCopy").replaceChildren(
    ...only.map((index) => {
      const line = lines[index];
      const row = document.createElement("p");
      row.className = `book-line kind-${line.kind}`;
      ChompBook.segmentsOf(lines, marks, index).forEach((part) => {
        if (!part.mark) {
          row.append(part.text);
          return;
        }
        const mark = document.createElement("span");
        mark.className = "book-mark ink-pen";
        const printed = document.createElement("s");
        printed.className = "book-printed";
        printed.textContent = part.mark.printed;
        const value = document.createElement("span");
        value.className = "mark-value";
        value.textContent = part.mark.value;
        mark.append(printed, " ", value);
        row.append(mark);
      });
      if (index === roast && marks.length) {
        const note = document.createElement("span");
        note.className = "book-margin ink-pen";
        note.textContent = marks[0].note;
        row.append(" ", note);
      }
      return row;
    }),
  );
}

// Dated so it reads like a real plan: far enough out that the first job before the day
// (tonight's dry brine, a two-day salt) hasn't already passed.
// A holiday plan is for its holiday: New Year's Eve opens on Dec 31 while there's still time
// for its prep, and only after that on the soonest day, like the rest.
const EXAMPLE_HOLIDAYS = {
  "christmas-dinner": [12, 25],
  "christmas-ham": [12, 25],
  "christmas-morning": [12, 25],
  "new-years-eve": [12, 31],
};

function dateExample(chart, name, now = new Date()) {
  const lead = Math.max(0, ...chart.prep.map((item) => item.daysBefore));
  const first = chart.prep.find((item) => item.daysBefore === lead);
  const day = new Date(now);
  const late =
    first && day.getHours() * 60 + day.getMinutes() >= toMinutes(first.time);
  day.setDate(day.getDate() + lead + (late || !first ? 1 : 0));
  const holiday = EXAMPLE_HOLIDAYS[name];
  if (holiday) {
    const date = new Date(now.getFullYear(), holiday[0] - 1, holiday[1]);
    if (localDay(date) >= localDay(day)) day.setTime(date.getTime());
  }
  chart.mealAt = `${localDay(day)}T${chart.serveAt}`;
  return chart;
}

// The example recipe, on its page, with the plan it makes already there. Nothing is saved
// until the cook marks it or cooks it.
async function openRecipeExample(view = "recipe") {
  try {
    const response = await fetch("/examples/roast-chicken.json");
    if (!response.ok) throw new Error("missing");
    const chart = dateExample(await response.json());
    session.id = null;
    session.request = null;
    session.sourceText = "Sunday Roast Chicken (example)";
    session.book = {
      kind: "example",
      text: EXAMPLE_BOOK,
      url: null,
      savedAt: localDay(new Date()),
    };
    session.bookMarks = exampleMarks(bookLines());
    session.bookAdds = [];
    session.have = [];
    session.cooks = [];
    session.checking = false;
    session.recipeMode = null;
    session.batch = 1;
    session.skippedPencils = new Set();
    RecipeManager.currentRecipeId = null;
    openPlan(chart, "plan");
    session.marksPlanned = recipeSignature();
    if (view === "recipe") showRecipe();
    else render();
    track("example_opened");
  } catch {
    showError("The example didn't load. Check your connection.");
  }
}

// "1201-1225": the first to the 25th of December. A season can run over New Year ("1226-0101").
function inSeason(season, now = new Date()) {
  const [from, to] = season.split("-").map(Number);
  const day = (now.getMonth() + 1) * 100 + now.getDate();
  return from <= to ? day >= from && day <= to : day >= from || day <= to;
}

// The start screen shows a holiday meal only in its season, so the list doesn't read as a
// Christmas app in December or a stale one in March.
function showSeasonal(now = new Date()) {
  for (const meal of document.querySelectorAll("[data-season]")) {
    meal.hidden = !inSeason(meal.dataset.season, now);
  }
}

async function openExample(name = "roast-chicken") {
  if (!EXAMPLES[name]) return;
  try {
    const response = await fetch(`/examples/${name}.json`);
    if (!response.ok) throw new Error("missing");
    const chart = dateExample(await response.json(), name);
    session.id = null;
    session.request = null;
    session.sourceText = EXAMPLES[name];
    session.book = null;
    session.bookMarks = [];
    RecipeManager.currentRecipeId = null;
    openPlan(chart, "plan");
    track("example_opened");
  } catch {
    showError("The example didn't load. Check your connection.");
  }
}

function toMinutes(clock) {
  const [h, m] = String(clock || "09:00")
    .split(":")
    .map(Number);
  return h * 60 + m;
}

function openSharedPlan() {
  const match = location.hash.match(/^#plan=([^&]+)(.*)$/);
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
  // The logo goes home. With a recipe or a plan open, home is the start of this page, which
  // a reload of "/" never reached: it reopened what was open. A cook asks first, as
  // "Add another recipe" does.
  document
    .querySelector(".site-header .brand")
    .addEventListener("click", (event) => {
      if (!document.body.classList.contains("has-recipe")) return;
      event.preventDefault();
      backToStart();
      window.scrollTo(0, 0);
    });
  // Changing what's in the box answers the last error (a blocked link replaced by another).
  $("ingredients").addEventListener("input", () => {
    hideError();
    renderInputKind();
  });
  $("photoInput").addEventListener("change", (event) => {
    const files = [...event.target.files];
    event.target.value = "";
    readPhotos(files);
  });
  $("ingredients").addEventListener("paste", (event) => {
    // Text copied from Word, Excel or a web page can carry a picture of itself; the text wins.
    const text =
      event.clipboardData && event.clipboardData.getData("text/plain");
    if (text && text.trim()) return;
    const photos = photosFrom(event.clipboardData);
    if (!photos.length) return;
    event.preventDefault();
    readPhotos(photos);
  });
  $("ingredients").addEventListener("dragover", (event) => {
    if ([...event.dataTransfer.items].some((item) => item.kind === "file")) {
      event.preventDefault();
    }
  });
  $("ingredients").addEventListener("drop", (event) => {
    const photos = photosFrom(event.dataTransfer);
    if (!photos.length) return;
    event.preventDefault();
    readPhotos(photos);
  });
  $("tweaksInput").addEventListener("input", renderCookIt);
  $("tweaksInput").addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      cookIt();
    }
  });
  document
    .querySelectorAll(".kind-pill")
    .forEach((pill) =>
      pill.addEventListener("click", () => pickKind(pill.dataset.kind)),
    );
  renderInputKind();
  renderDishes();
  renderExampleCard();
  openSharedPlan();
  openSharedRecipe();
  // A link opened in a tab that already has chomptron only changes the hash: no reload.
  window.addEventListener("hashchange", () => {
    openSharedPlan();
    openSharedRecipe();
  });
  showSeasonal();
  const params = new URLSearchParams(location.search);
  const example = params.get("example");
  // The roast chicken is also the recipe on the home page: a link to it opens its plan, like
  // every other example, with that recipe a tap behind it.
  if (example && !location.hash) {
    if (example === "roast-chicken") openRecipeExample("plan");
    else openExample(example);
  } else if (
    !location.hash &&
    !params.has("ingredients") &&
    !params.has("recipe")
  )
    resumeLiveCook();
});

// A reload mid-cook (a tap on refresh, the phone dropping the tab) lands back in the cook,
// clock intact. Only a cook still running counts: one the cook left, or long over, waits in
// Your recipes.
function resumeLiveCook() {
  const live = RecipeManager.getRecipes()
    .filter((record) => planStatus(record).label === "Cooking now")
    .sort((a, b) => b.startedAt - a.startedAt)[0];
  if (!live) return;
  RecipeManager.currentRecipeId = live.id;
  showStoredChart(live);
  showToast("Back in your cook. The clock kept running.");
}
