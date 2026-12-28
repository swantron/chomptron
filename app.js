// The photos a recipe was read from, kept as the original. Signed in, they're stored with
// the recipe in the account (cloud.js); this browser keeps a copy in IndexedDB, keyed by the
// recipe's id, so a recipe opens with its pictures offline and a photo waits here until it's
// uploaded. Every call fails soft: a browser that refuses IndexedDB (private mode in some)
// still keeps the recipe, and the pictures come from the account.
const PhotoStore = {
  open() {
    if (this.ready) return this.ready;
    this.ready = new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error("No IndexedDB"));
      const request = indexedDB.open("chomptron", 1);
      request.onupgradeneeded = () =>
        request.result.createObjectStore("originals");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    this.ready.catch(() => {
      this.ready = null;
    });
    return this.ready;
  },

  async run(mode, work) {
    try {
      const db = await this.open();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction("originals", mode);
        const request = work(tx.objectStore("originals"));
        tx.oncomplete = () => resolve(request ? request.result : undefined);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    } catch (error) {
      console.warn("Photo store:", error && error.message);
      return undefined;
    }
  },

  // images: [{ mimeType, data }], data in base64, as the page shrank them for reading.
  // uploaded: already in the account, so nothing waits on this copy.
  put(id, images, uploaded = false) {
    if (!uploaded && window.Cloud) Cloud.photosAdded(id, images);
    return this.run("readwrite", (store) =>
      store.put({ images, savedAt: Date.now(), uploaded }, String(id)),
    );
  },

  async entry(id) {
    const entry = await this.run("readonly", (store) => store.get(String(id)));
    return entry && Array.isArray(entry.images) ? entry : null;
  },

  // This browser's copy, or the account's when this browser has none (and then it keeps one).
  async get(id, { local = false } = {}) {
    const entry = await this.entry(id);
    if (entry && entry.images.length) return entry.images;
    if (local || !window.Cloud) return [];
    const record = RecipeManager.getRecipes().find(
      (r) => String(r.id) === String(id),
    );
    const images = await Cloud.downloadPhotos(record);
    if (images.length) this.put(id, images, true);
    return images;
  },

  async markUploaded(id) {
    const entry = await this.entry(id);
    if (entry) await this.put(id, entry.images, true);
  },

  remove(id) {
    return this.run("readwrite", (store) => store.delete(String(id)));
  },

  clear() {
    return this.run("readwrite", (store) => store.clear());
  },
};

// Your recipes, as records the page works with. Signed in, they come from the account and each
// change is saved to it (cloud.js); this list is what's on screen. Signed out, saving needs an
// account: a recipe made then lasts until the tab closes, and is kept the moment the person
// signs in.
const RecipeManager = {
  records: [],
  trash: [],
  currentRecipeId: null,

  getRecipes() {
    return this.records;
  },

  signedIn() {
    return Boolean(window.Cloud && Cloud.user);
  },

  // Recipes made before signing in, waiting for an account.
  unsaved() {
    return this.records.filter((r) => !r.ownerUid);
  },

  save(id) {
    if (window.Cloud) Cloud.save(id);
    renderKeepNote();
  },

  // A restored backup: every record it adds is saved.
  write(recipes) {
    const known = new Set(this.records.map((r) => r.id));
    this.records = [...recipes];
    for (const r of this.records) if (!known.has(r.id)) this.save(r.id);
    return this.records;
  },

  saveRecipe(ingredients, recipe, dietaryPreferences = {}) {
    const id = Date.now().toString();
    const recipeName = this.extractRecipeName(recipe);
    const parsedRecipe = parseRecipe(recipe);

    this.records.unshift({
      id,
      ingredients,
      recipe,
      recipeName,
      timestamp: new Date().toISOString(),
      favorite: false,
      rating: 0,
      servingSize: parsedRecipe.servingSize || null,
      dietaryPreferences: dietaryPreferences,
    });
    this.currentRecipeId = id;
    this.save(id);
    return id;
  },

  updateRecipe(id, updates) {
    const recipe = this.records.find((r) => r.id === id);
    if (recipe) {
      Object.assign(recipe, updates);
      this.save(id);
    }
  },

  extractRecipeName(recipe) {
    return cleanRecipeName(parseRecipe(recipe).name);
  },

  toggleFavorite(id) {
    const recipe = this.records.find((r) => r.id === id);
    if (recipe) {
      recipe.favorite = !recipe.favorite;
      this.save(id);
    }
    return recipe?.favorite;
  },

  // Signed in, a deleted recipe goes to the trash, where it can be brought back.
  deleteRecipe(id) {
    const recipe = this.records.find((r) => r.id === id);
    this.records = this.records.filter((r) => r.id !== id);
    if (recipe && recipe.ownerUid) {
      this.trash.unshift(recipe);
      Cloud.trash(id);
    }
    renderKeepNote();
  },

  restoreRecipe(id) {
    const recipe = this.trash.find((r) => r.id === id);
    if (!recipe) return;
    this.trash = this.trash.filter((r) => r.id !== id);
    this.records.unshift(recipe);
    this.records.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    Cloud.trash(id, true);
  },

  // What the account holds. A record this page is still sending stays as it is here; a
  // recipe made before signing in joins the account.
  receive(records, trash, changed) {
    const here = new Map(this.records.map((r) => [r.id, r]));
    const changes = new Set(changed);
    const next = records.map((r) =>
      here.has(r.id) && (!changes.has(r.id) || Cloud.isQueued(r.id))
        ? Object.assign(here.get(r.id), {
            ownerUid: r.ownerUid,
            photoPaths: r.photoPaths,
          })
        : r,
    );
    const inAccount = new Set([...records, ...trash].map((r) => r.id));
    const joining = this.records.filter(
      (r) => !r.ownerUid && !inAccount.has(r.id),
    );
    for (const r of joining) {
      r.ownerUid = Cloud.user.uid;
      next.push(r);
    }
    this.records = next.sort((a, b) =>
      String(b.timestamp).localeCompare(String(a.timestamp)),
    );
    this.trash = trash.sort((a, b) =>
      String(b.timestamp).localeCompare(String(a.timestamp)),
    );
    joining.forEach((r) => Cloud.save(r.id));
    if (joining.length) {
      showToast(
        `Kept ${joining.length === 1 ? "it" : `all ${joining.length}`} in your account.`,
      );
    }
    return next.filter((r) => changes.has(r.id) && here.get(r.id) !== r);
  },

  // Signing out takes the account's recipes off the screen with it.
  forget() {
    this.records = [];
    this.trash = [];
  },

  clearAll(anchor) {
    askInPage(
      anchor,
      `Close every recipe made in this tab? None of them were saved.${this.currentRecipeId ? " The one on screen closes too." : ""}`,
      "Close them all",
      "Keep them",
      () => {
        this.records = [];
        if (this.currentRecipeId) resetToStart();
        this.currentRecipeId = null;
        renderHistory();
        renderKeepNote();
      },
    );
  },
};

let historyFilter = "all"; // 'all' or 'favorites'
let currentServingMultiplier = 1;
let currentRecipeData = null;

// Light or dark follows the phone's setting, dark when it has none (the page's own script sets
// it before the first paint). A print is always light.
const lightScheme = window.matchMedia("(prefers-color-scheme: light)");
function followScheme() {
  document.body.classList.toggle("dark-mode", !lightScheme.matches);
}
followScheme();
lightScheme.addEventListener("change", followScheme);
window.addEventListener("beforeprint", () =>
  document.body.classList.remove("dark-mode"),
);
window.addEventListener("afterprint", followScheme);

function stripMarkdown(line) {
  return String(line || "")
    .replace(/\*\*/g, "")
    .replace(/^#+\s*/, "")
    .trim();
}

function cleanRecipeName(name) {
  const cleaned = stripMarkdown(name)
    .replace(/^recipe name\s*:\s*/i, "")
    .trim();
  return cleaned || "Untitled Recipe";
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function sectionName(line) {
  return stripMarkdown(line).replace(/:$/, "").trim().toLowerCase();
}

// Recipe Parsing. Gemini wraps labels in **bold**, so headers are matched
// after the markdown is stripped.
function parseRecipe(recipeText) {
  const parsed = {
    name: "",
    servingSize: null,
    prepTime: null,
    cookTime: null,
    totalTime: null,
    ingredients: [],
    instructions: [],
    tips: [],
    raw: recipeText,
  };

  const lines = String(recipeText || "").split("\n");
  let currentSection = null;

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i].trim();
    if (!rawLine) continue;
    const plain = stripMarkdown(rawLine);

    if (/^recipe name\b/i.test(plain)) {
      parsed.name = plain.replace(/^recipe name\s*:\s*/i, "").trim();
      currentSection = null;
      continue;
    }

    const servingMatch = plain.match(/^serving size\s*:\s*(\d+(?:\.\d+)?)/i);
    if (servingMatch) {
      parsed.servingSize = parseFloat(servingMatch[1]);
      currentSection = null;
      continue;
    }

    const prepMatch = plain.match(/^prep time\s*:\s*(\d+)/i);
    if (prepMatch) {
      parsed.prepTime = prepMatch[1];
      currentSection = null;
      continue;
    }
    const cookMatch = plain.match(/^cook time\s*:\s*(\d+)/i);
    if (cookMatch) {
      parsed.cookTime = cookMatch[1];
      currentSection = null;
      continue;
    }
    const totalMatch = plain.match(/^total time\s*:\s*(\d+)/i);
    if (totalMatch) {
      parsed.totalTime = totalMatch[1];
      currentSection = null;
      continue;
    }

    const header = sectionName(rawLine);
    if (header === "ingredients" || header === "ingredient") {
      currentSection = "ingredients";
      continue;
    }
    if (
      header === "instructions" ||
      header === "instruction" ||
      header === "steps" ||
      header === "step" ||
      header === "directions" ||
      header === "method"
    ) {
      currentSection = "instructions";
      continue;
    }
    if (header === "tips" || header === "tip" || header === "notes") {
      currentSection = "tips";
      continue;
    }

    if (currentSection === "ingredients") {
      const item = plain
        .replace(/^[-*•]\s*/, "")
        .replace(/^\d+\.\s*/, "")
        .trim();
      if (item) parsed.ingredients.push(item);
    } else if (currentSection === "instructions") {
      const step = plain
        .replace(/^\d+\.\s*/, "")
        .replace(/^[-*•]\s*/, "")
        .trim();
      if (step) parsed.instructions.push(step);
    } else if (currentSection === "tips") {
      const tip = plain.replace(/^[-*•]\s*/, "").trim();
      if (tip) parsed.tips.push(tip);
    } else if (
      !parsed.name &&
      plain.length > 3 &&
      plain.length < 100 &&
      !plain.includes(":")
    ) {
      parsed.name = plain;
    }
  }

  parsed.name = cleanRecipeName(parsed.name);
  return parsed;
}

const MIN_SERVING_MULTIPLIER = 0.5;
const MAX_SERVING_MULTIPLIER = 4;

function scaledServingCount(parsed) {
  if (!parsed || !parsed.servingSize) return null;
  return Math.max(1, Math.round(parsed.servingSize * currentServingMultiplier));
}

function updateServingControls() {
  const down = document.getElementById("servingDown");
  const up = document.getElementById("servingUp");
  const countEl = document.getElementById("servingCount");
  if (!down || !up || !countEl) return;

  const parsed = currentRecipeData && currentRecipeData.parsed;
  const count = scaledServingCount(parsed);
  if (count) {
    countEl.textContent = String(count);
    countEl.setAttribute(
      "aria-label",
      `${count} serving${count === 1 ? "" : "s"}`,
    );
  } else {
    countEl.textContent = "—";
    countEl.removeAttribute("aria-label");
  }

  down.disabled = currentServingMultiplier <= MIN_SERVING_MULTIPLIER;
  up.disabled = currentServingMultiplier >= MAX_SERVING_MULTIPLIER;
}

// Recipe Scaling
function adjustServings(delta) {
  const next = Math.round((currentServingMultiplier + delta) * 2) / 2;
  currentServingMultiplier = Math.max(
    MIN_SERVING_MULTIPLIER,
    Math.min(MAX_SERVING_MULTIPLIER, next),
  );
  updateScaledRecipe();
}

function updateScaledRecipe() {
  if (!currentRecipeData || !currentRecipeData.parsed) {
    updateServingControls();
    return;
  }

  const scaledIngredients = currentRecipeData.parsed.ingredients.map((ing) => {
    return scaleIngredientText(ing, currentServingMultiplier);
  });

  displayRecipe(
    currentRecipeData.recipe,
    currentRecipeData.parsed,
    scaledIngredients,
    { animate: false },
  );
}

// Recipe Rating
function rateRecipe(rating) {
  if (!RecipeManager.currentRecipeId) return;

  RecipeManager.updateRecipe(RecipeManager.currentRecipeId, { rating });

  paintStars(rating);
}

function paintStars(rating) {
  const stars = document.querySelectorAll(".recipe-rating .star");
  stars.forEach((star, index) => {
    const filled = index < rating;
    star.textContent = filled ? "★" : "☆";
    star.classList.toggle("filled", filled);
    star.setAttribute("aria-pressed", filled ? "true" : "false");
  });
}

const DIET_LABELS = {
  vegan: "Vegan",
  vegetarian: "Vegetarian",
  glutenFree: "Gluten-free",
  dairyFree: "Dairy-free",
  nutFree: "Nut-free",
  shellfishFree: "Shellfish-free",
  eggFree: "Egg-free",
  soyFree: "Soy-free",
};

const DIET_CONFLICTS = {
  vegan: [
    "chicken",
    "beef",
    "pork",
    "bacon",
    "ham",
    "turkey",
    "lamb",
    "steak",
    "sausage",
    "fish",
    "salmon",
    "tuna",
    "shrimp",
    "prawn",
    "anchovy",
    "egg",
    "eggs",
    "milk",
    "cheese",
    "butter",
    "yogurt",
    "cream",
    "honey",
  ],
  vegetarian: [
    "chicken",
    "beef",
    "pork",
    "bacon",
    "ham",
    "turkey",
    "lamb",
    "steak",
    "sausage",
    "fish",
    "salmon",
    "tuna",
    "shrimp",
    "prawn",
    "anchovy",
  ],
  glutenFree: [
    "pasta",
    "bread",
    "flour",
    "wheat",
    "noodle",
    "noodles",
    "barley",
    "couscous",
    "tortilla",
  ],
  dairyFree: ["milk", "cheese", "butter", "cream", "yogurt"],
  nutFree: [
    "peanut",
    "peanuts",
    "almond",
    "almonds",
    "cashew",
    "cashews",
    "walnut",
    "walnuts",
    "pecan",
    "pecans",
    "pistachio",
    "pistachios",
    "hazelnut",
    "hazelnuts",
  ],
  shellfishFree: [
    "shrimp",
    "prawn",
    "crab",
    "lobster",
    "clam",
    "clams",
    "mussel",
    "mussels",
    "oyster",
    "oysters",
    "scallop",
    "scallops",
  ],
  eggFree: ["egg", "eggs"],
  soyFree: ["soy", "tofu", "edamame", "miso", "tempeh"],
};

// Dietary Preferences Dropdown
function toggleDietaryDropdown() {
  const options = document.getElementById("dietaryOptions");
  const toggle = document.querySelector(".dietary-toggle");
  const open = options.classList.contains("hidden");
  options.classList.toggle("hidden", !open);
  toggle.classList.toggle("open", open);
  toggle.setAttribute("aria-expanded", open ? "true" : "false");
}

function onDietChange(event) {
  const vegan = document.getElementById("diet-vegan");
  const vegetarian = document.getElementById("diet-vegetarian");
  if (event && event.target === vegan && vegan.checked) {
    vegetarian.checked = true;
  }
  if (event && event.target === vegetarian && !vegetarian.checked) {
    vegan.checked = false;
  }
  vegetarian.disabled = vegan.checked;
  updateDietaryCount();
  updateDietConflict();
}

function updateDietaryCount() {
  const checkboxes = document.querySelectorAll(
    ".dietary-checkboxes input[type='checkbox']",
  );
  const checked = Array.from(checkboxes).filter((cb) => cb.checked);
  const countEl = document.getElementById("dietaryCount");
  if (checked.length === 0) {
    countEl.textContent = "Optional";
    return;
  }
  const names = checked.map((cb) => DIET_LABELS[cb.value] || cb.value);
  countEl.textContent =
    names.length <= 2
      ? names.join(", ")
      : `${names.slice(0, 2).join(", ")} +${names.length - 2}`;
}

function updateDietConflict() {
  const notice = document.getElementById("dietConflict");
  if (!notice) return;
  const text = document.getElementById("ingredients").value.toLowerCase();
  const messages = [];
  const reported = new Set();

  Object.keys(DIET_CONFLICTS).forEach((key) => {
    const box = document.getElementById("diet-" + key);
    if (!box || !box.checked) return;
    const hits = DIET_CONFLICTS[key].filter((word) => {
      if (reported.has(word)) return false;
      return new RegExp(`\\b${word}\\b`, "i").test(text);
    });
    hits.forEach((word) => reported.add(word));
    if (hits.length) {
      messages.push(
        `${[...new Set(hits)].join(", ")} conflicts with ${DIET_LABELS[key].toLowerCase()}`,
      );
    }
  });

  if (messages.length === 0) {
    notice.hidden = true;
    notice.textContent = "";
    return;
  }
  notice.hidden = false;
  notice.textContent =
    messages.join(". ") +
    (messages.length === 1
      ? ". The recipe will leave it out."
      : ". The recipe will leave them out.");
}

function encodeSharePayload(data) {
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function decodeSharePayload(encoded) {
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return JSON.parse(new TextDecoder().decode(bytes));
}

function decodeShareParam(encoded) {
  try {
    const data = decodeSharePayload(encoded);
    if (data && typeof data === "object" && data.recipe) return data;
  } catch (e) {
    /* Older links percent-encoded the JSON before base64. */
  }
  try {
    return JSON.parse(decodeURIComponent(atob(encoded)));
  } catch (e) {
    return null;
  }
}

// Print Recipe
function printRecipe() {
  window.print();
}

// Load recipe from URL
function loadRecipeFromURL() {
  const params = new URLSearchParams(window.location.search);

  // Check for simple ingredients parameter (from tronswan widget)
  const ingredientsParam = params.get("ingredients");
  if (ingredientsParam) {
    document.getElementById("ingredients").value = ingredientsParam;
    document.getElementById("ingredients").focus();
    return;
  }

  // Check for full recipe parameter (from share link)
  const recipeParam = params.get("recipe");
  if (recipeParam) {
    const recipeData = decodeShareParam(recipeParam);
    if (recipeData && recipeData.recipe) {
      showSharedRecipe(recipeData);
    } else {
      showError("That share link could not be read.");
    }
  }
}

// Share links from the old recipe generator still open, as plain text. Opening one doesn't
// add anything to Your recipes.
function showSharedRecipe(recipeData) {
  const parsed = parseRecipe(recipeData.recipe);
  showStoredChart({
    recipeName: parsed.name || "Shared recipe",
    recipe: recipeData.recipe,
  });
}

function setHistoryOpen(open) {
  const panel = document.getElementById("historyPanel");
  const backdrop = document.getElementById("historyBackdrop");
  const toggleBtn = document.querySelector(".history-toggle");
  panel.classList.toggle("open", open);
  backdrop.classList.toggle("show", open);
  toggleBtn.classList.toggle("panel-open", open);
  toggleBtn.setAttribute("aria-expanded", open ? "true" : "false");
  panel.inert = !open;
  panel.setAttribute("aria-hidden", open ? "false" : "true");
  if (open) {
    renderHistory(document.getElementById("historySearch").value);
    // Focus moves into the panel; on a touch screen, not into the search, which would
    // open the keyboard over the list.
    const search = document.getElementById("historySearch");
    const typing =
      !search.hidden && window.matchMedia("(pointer: fine)").matches;
    (typing
      ? search
      : document.querySelector("[aria-label='Close your recipes']")
    ).focus();
  }
}

function toggleHistory() {
  const panel = document.getElementById("historyPanel");
  const open = !panel.classList.contains("open");
  setHistoryOpen(open);
  if (!open) {
    document.querySelector(".history-toggle").focus();
  }
}

function renderHistory(searchQuery = "") {
  const recipes = RecipeManager.getRecipes();
  const historyList = document.getElementById("historyList");
  renderAccount();
  renderHome();
  placeAccountBox(recipes.length);
  if (historyFilter === "trash") {
    renderTrash(historyList);
    return;
  }

  let filtered = recipes;

  // Apply favorites filter
  if (historyFilter === "favorites") {
    filtered = recipes.filter((r) => r.favorite);
  }

  renderShelfFilter();
  if (shelfFilter) {
    filtered = filtered.filter((r) =>
      shelfFilter === NO_SHELF
        ? !cleanShelf(r.shelf)
        : cleanShelf(r.shelf) === shelfFilter,
    );
    // A cookbook's shelf reads in the book's order; recipes with no page go after, by name.
    if (shelfFilter !== NO_SHELF) {
      filtered = [...filtered].sort(
        (a, b) =>
          (bookPage(a) ?? Infinity) - (bookPage(b) ?? Infinity) ||
          cleanRecipeName(a.recipeName).localeCompare(
            cleanRecipeName(b.recipeName),
          ),
      );
    }
  }

  // Apply search filter
  if (searchQuery) {
    const query = searchQuery.toLowerCase();
    filtered = filtered.filter(
      (r) =>
        r.recipeName.toLowerCase().includes(query) ||
        cleanShelf(r.shelf).toLowerCase().includes(query) ||
        r.ingredients.toLowerCase().includes(query) ||
        r.recipe.toLowerCase().includes(query) ||
        // A word from the book finds it ("buttermilk", "Aunt Jo").
        Boolean(r.book && String(r.book.text).toLowerCase().includes(query)),
    );
  }

  historyList.replaceChildren();
  const search = document.getElementById("historySearch");
  search.hidden = recipes.length < 6 && !searchQuery;
  document.querySelector(".history-footer").hidden = false;
  document.getElementById("backupBtn").hidden = recipes.length === 0;
  // Signed in, recipes are deleted one at a time, into the trash. Signed out, nothing was
  // saved, so closing them all is all there is.
  document.getElementById("clearAllBtn").hidden =
    RecipeManager.signedIn() || recipes.length === 0;
  const trashBtn = document.getElementById("trashBtn");
  trashBtn.hidden = !RecipeManager.trash.length;
  trashBtn.setAttribute("aria-pressed", "false");
  if (typeof renderBackupNote === "function") renderBackupNote(recipes.length);
  // The All / Favorites switch only matters once something is starred.
  document.querySelector(".history-buttons").hidden =
    historyFilter !== "favorites" && !recipes.some((r) => r.favorite);

  if (filtered.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-history";
    const title = document.createElement("p");
    title.className = "empty-title";
    title.textContent =
      historyFilter === "favorites"
        ? "No favorite recipes yet"
        : searchQuery
          ? "No recipes match that search"
          : "No recipes yet";
    const hint = document.createElement("p");
    hint.className = "empty-hint";
    hint.textContent =
      historyFilter === "favorites"
        ? "Star a recipe and it shows up here."
        : searchQuery
          ? "Try a meal name or an ingredient."
          : RecipeManager.signedIn()
            ? "Save a recipe and it's kept in your account."
            : "Recipes you open stay here until you close the tab. Sign in above to keep them.";
    empty.append(title, hint);
    historyList.append(empty);
    return;
  }

  // One kitchen, one cook: an older cook nobody finished was left when a newer one began.
  const liveCook = recipes
    .filter((r) => planStatus(r).label === "Cooking now")
    .sort((a, b) => b.startedAt - a.startedAt)[0];

  filtered.forEach((r) => {
    const item = document.createElement("div");
    item.className = "recipe-item";

    const header = document.createElement("div");
    header.className = "recipe-item-header";

    const name = document.createElement("button");
    name.type = "button";
    name.className = "recipe-name";
    name.textContent = cleanRecipeName(r.recipeName);
    name.addEventListener("click", () => loadRecipe(r.id));

    const actions = document.createElement("div");
    actions.className = "recipe-item-actions";

    const favorite = document.createElement("button");
    favorite.type = "button";
    favorite.className = "favorite-btn";
    favorite.textContent = r.favorite ? "★" : "☆";
    favorite.setAttribute(
      "aria-label",
      r.favorite ? "Remove from favorites" : "Add to favorites",
    );
    favorite.addEventListener("click", (event) => {
      event.stopPropagation();
      toggleRecipeFavorite(r.id);
    });

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "item-delete";
    remove.textContent = "Delete";
    remove.addEventListener("click", (event) => {
      event.stopPropagation();
      deleteHistoryRecipe(r.id, item);
    });

    actions.append(favorite, remove);
    header.append(name, actions);

    const time = document.createElement("div");
    time.className = "recipe-timestamp";
    let status = planStatus(r);
    if (status.label === "Cooking now" && r !== liveCook)
      status = { kind: "cooking", label: "Left mid-cook" };
    const badge = document.createElement("span");
    badge.className = `plan-status is-${status.kind}`;
    badge.textContent = status.label;
    const saved = new Date(r.timestamp).toLocaleDateString([], {
      month: "short",
      day: "numeric",
    });
    // Signed out, nothing is saved: the list says so instead of giving it a date.
    time.append(badge, r.ownerUid ? ` Saved ${saved}` : " This tab only");

    const preview = document.createElement("div");
    preview.className = "recipe-ingredients-preview";
    const source = recipeWhere(r);
    preview.textContent =
      source.length > 60 ? source.substring(0, 60) + "..." : source;

    item.append(header, time, preview);
    historyList.append(item);
  });
}

// ---------- Shelves ----------
// A shelf is where a recipe is kept, like the cookbook it came from ("Mom's cookbook"). It's a
// field of the recipe, apart from its text, so the recipe stays as printed. A shelf is there
// while a recipe is on it, or while it's picked for saving.
const SHELF_KEY = "chomptron_shelf";
const NEW_SHELF = "\u0000new";
const NO_SHELF = "\u0000none";
let shelfFilter = "";

function cleanShelf(name) {
  return String(name || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
}

function savingShelf() {
  try {
    return cleanShelf(localStorage.getItem(SHELF_KEY));
  } catch {
    return "";
  }
}

function setSavingShelf(name) {
  try {
    if (name) localStorage.setItem(SHELF_KEY, name);
    else localStorage.removeItem(SHELF_KEY);
  } catch {
    // Private browsing: the pick lasts until the page reloads.
  }
}

function allShelves() {
  const names = new Set(
    RecipeManager.getRecipes()
      .map((r) => cleanShelf(r.shelf))
      .filter(Boolean),
  );
  if (savingShelf()) names.add(savingShelf());
  return [...names].sort((a, b) => a.localeCompare(b));
}

// The page a recipe is on in its book, from the photo reader's "Page 112" or "Pages 112-113".
function bookPage(record) {
  const text = record && record.book ? String(record.book.text || "") : "";
  const found = text.match(/^\s*(?:pages?|p\.)\s*(\d{1,4})\b/im);
  return found ? Number(found[1]) : null;
}

// Pick a shelf, or start a new one typed in place (no browser prompt, which blocks the page).
function shelfPicker(current, onPick, label) {
  const wrap = document.createElement("span");
  wrap.className = "shelf-picker";
  const option = (value, text) => {
    const entry = document.createElement("option");
    entry.value = value;
    entry.textContent = text;
    return entry;
  };
  const shelves = allShelves();
  if (current && !shelves.includes(current)) shelves.push(current);
  const select = document.createElement("select");
  select.setAttribute("aria-label", label);
  select.append(
    option("", "No shelf"),
    ...shelves.map((name) => option(name, name)),
    option(NEW_SHELF, "New shelf…"),
  );
  select.value = current || "";
  const form = document.createElement("span");
  form.className = "shelf-new";
  form.hidden = true;
  const input = document.createElement("input");
  input.type = "text";
  input.maxLength = 60;
  input.placeholder = "Like Mom's cookbook";
  input.setAttribute("aria-label", "New shelf name");
  const add = document.createElement("button");
  add.type = "button";
  add.className = "btn-secondary";
  add.textContent = "Add";
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "link-btn";
  cancel.textContent = "Cancel";
  const close = () => {
    form.hidden = true;
    select.hidden = false;
    select.value = current || "";
    select.focus();
  };
  const finish = () => {
    const name = cleanShelf(input.value);
    if (!name) {
      input.focus();
      return;
    }
    onPick(name);
  };
  add.addEventListener("click", finish);
  cancel.addEventListener("click", close);
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      finish();
    } else if (event.key === "Escape") {
      close();
    }
  });
  select.addEventListener("change", () => {
    if (select.value === NEW_SHELF) {
      select.hidden = true;
      form.hidden = false;
      input.focus();
      return;
    }
    onPick(select.value);
  });
  form.append(input, " ", add, " ", cancel);
  wrap.append(select, form);
  return wrap;
}

// The list's shelf switch: every recipe, one shelf (in page order), or those on none.
function renderShelfFilter() {
  const select = document.getElementById("shelfFilter");
  const shelves = allShelves().filter((name) =>
    RecipeManager.getRecipes().some((r) => cleanShelf(r.shelf) === name),
  );
  if (
    shelfFilter &&
    shelfFilter !== NO_SHELF &&
    !shelves.includes(shelfFilter)
  ) {
    shelfFilter = "";
  }
  select.hidden = !shelves.length;
  const option = (value, text) => {
    const entry = document.createElement("option");
    entry.value = value;
    entry.textContent = text;
    return entry;
  };
  select.replaceChildren(
    option("", "Every shelf"),
    ...shelves.map((name) => option(name, name)),
    option(NO_SHELF, "Not on a shelf"),
  );
  select.value = shelfFilter;
}

function pickShelfFilter(select) {
  shelfFilter = select.value;
  renderHistory(document.getElementById("historySearch").value);
}

// A recipe says where it's kept, or where it's from; a draft or a menu shows what was asked for.
function recipeWhere(r) {
  const shelf = cleanShelf(r.shelf);
  const page = bookPage(r);
  if (shelf) return `${shelf}${page ? `, page ${page}` : ""}`;
  return r.book ? recipeOrigin(r.book) : r.ingredients || "";
}

// ---------- Your recipes, on the start screen ----------
// Signed in with recipes, home leads with them: what's cooking or planned next, then the
// latest saved, and the shelves. The example card is for people with nothing here yet.
const HOME_RECENT = 5;

// Cooking now first, then the next planned meal, then the newest saved.
function homeRecipes(
  recipes,
  status = planStatus,
  mealAt = ChompPlan.mealDate,
) {
  const rank = (r) => {
    const label = status(r).label;
    return label === "Cooking now"
      ? 0
      : label.startsWith("Planned for")
        ? 1
        : 2;
  };
  const meal = (r) => (r.chart ? Number(mealAt(r.chart)) || 0 : 0);
  return [...recipes]
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        (rank(a) === 1 ? meal(a) - meal(b) : 0) ||
        String(b.timestamp).localeCompare(String(a.timestamp)),
    )
    .slice(0, HOME_RECENT);
}

function openRecipesPanel(shelf = "") {
  shelfFilter = shelf;
  historyFilter = "all";
  document.getElementById("historySearch").value = "";
  setHistoryOpen(true);
}

function renderHome() {
  const box = document.getElementById("homeRecipes");
  if (!box) return;
  const recipes = RecipeManager.getRecipes();
  const show = RecipeManager.signedIn() && recipes.length > 0;
  box.hidden = !show;
  document.getElementById("exampleCard").hidden = show;
  if (!show) {
    box.replaceChildren();
    return;
  }

  const head = document.createElement("div");
  head.className = "home-head";
  const title = document.createElement("h2");
  title.id = "homeRecipesTitle";
  title.textContent = "Your recipes";
  head.append(title);
  const recent = homeRecipes(recipes);
  if (recipes.length > recent.length) {
    const all = document.createElement("button");
    all.type = "button";
    all.className = "link-btn home-all";
    all.textContent = `All ${recipes.length}`;
    all.addEventListener("click", () => openRecipesPanel());
    head.append(all);
  }

  const shelves = allShelves()
    .map((name) => ({
      name,
      count: recipes.filter((r) => cleanShelf(r.shelf) === name).length,
    }))
    .filter((shelf) => shelf.count);
  const parts = [head];
  if (shelves.length) {
    const row = document.createElement("div");
    row.className = "home-shelves";
    row.setAttribute("aria-label", "Shelves");
    for (const shelf of shelves) {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "home-shelf";
      const count = document.createElement("span");
      count.className = "home-shelf-count";
      count.textContent = shelf.count;
      chip.append(shelf.name, " ", count);
      chip.setAttribute(
        "aria-label",
        `${shelf.name}, ${shelf.count} recipe${shelf.count > 1 ? "s" : ""}`,
      );
      chip.addEventListener("click", () => openRecipesPanel(shelf.name));
      row.append(chip);
    }
    parts.push(row);
  }

  const list = document.createElement("ul");
  list.className = "home-list";
  for (const r of recent) {
    const item = document.createElement("li");
    const open = document.createElement("button");
    open.type = "button";
    open.className = "home-recipe";
    const name = document.createElement("span");
    name.className = "home-recipe-name";
    name.textContent = cleanRecipeName(r.recipeName);
    const meta = document.createElement("span");
    meta.className = "home-recipe-meta";
    const status = planStatus(r);
    // A cook under way or a meal ahead is the news; otherwise, where the recipe is kept.
    meta.textContent =
      status.kind === "cooking" || status.label.startsWith("Planned for")
        ? status.label
        : recipeWhere(r);
    meta.classList.toggle("is-news", meta.textContent === status.label);
    open.append(name, meta);
    open.addEventListener("click", () => loadRecipe(r.id));
    item.append(open);
    list.append(item);
  }
  parts.push(list);
  box.replaceChildren(...parts);
}

function recipeOrigin(book) {
  let site = "";
  try {
    site = book.url ? new URL(book.url).hostname.replace(/^www\./, "") : "";
  } catch {
    site = "";
  }
  const from = site
    ? `From ${site}`
    : book.kind === "photo"
      ? "From a photo"
      : book.kind === "example"
        ? "The example"
        : "Pasted in";
  return book.sharedAt ? `Shared with you. ${from}` : from;
}

// A saved plan as plain text: the ingredients, the days before, and the cooking day.
function planAsText(chart) {
  const lines = [];
  if (chart.summary) lines.push(chart.summary);
  const buy = chart.products || [];
  if (buy.length) {
    lines.push("", "Ingredients:");
    buy.forEach((item) =>
      lines.push(`- ${item.name}${item.amount ? ` (${item.amount})` : ""}`),
    );
  }
  const prep = chart.prep || [];
  if (prep.length) {
    lines.push("", "Before the day:");
    prep.forEach((item) => {
      const day =
        item.daysBefore === 0
          ? "Meal day"
          : item.daysBefore === 1
            ? "Day before"
            : `${item.daysBefore} days before`;
      lines.push(`- ${day}${item.time ? ` ${item.time}` : ""}: ${item.name}`);
    });
  }
  lines.push("", "Cooking day:");
  [...(chart.steps || [])]
    .sort((a, b) => a.startMinute - b.startMinute)
    .forEach((step) => {
      const at = step.startMinute
        ? `+${ChompPlan.formatDuration(step.startMinute)}`
        : "Start";
      const length = ChompPlan.formatDuration(step.durationMinutes);
      const dish = (chart.dishes || []).find((d) => d.id === step.dish);
      lines.push(
        `- ${at}: ${dish ? `${dish.name}: ` : ""}${step.name} (${length}). Done when ${step.doneTest}.`,
      );
      if (step.adds && step.adds.length) {
        lines.push(`    Add: ${step.adds.join(", ")}`);
      }
    });
  return lines.join("\n");
}

// Where a saved plan stands: planned (with the meal day if it has one), cooking, or cooked.
function planStatus(record) {
  const chart = record.chart;
  if (!chart || !Array.isArray(chart.steps))
    return { kind: "recipe", label: "Recipe" };
  const marks = record.marks || {};
  if (record.guideStage === "cook" && record.startedAt) {
    const span = chart.steps.reduce(
      (max, step) =>
        Math.max(max, (step.startMinute || 0) + (step.durationMinutes || 0)),
      0,
    );
    const allDone =
      chart.steps.length &&
      chart.steps.every((step) => marks[step.id] === "done");
    const longOver = Date.now() - record.startedAt > (span + 180) * 60000;
    if (allDone || longOver) return { kind: "cooked", label: "Cooked" };
    if (record.leftAt) return { kind: "cooking", label: "Left mid-cook" };
    return { kind: "cooking", label: "Cooking now" };
  }
  const meal = ChompPlan.mealDate(chart);
  if (meal && meal > new Date()) {
    return { kind: "planned", label: `Planned for ${dayTimeLabel(meal)}` };
  }
  return { kind: "planned", label: "Planned" };
}

function deleteHistoryRecipe(id, card) {
  const recipes = RecipeManager.getRecipes();
  const recipe = recipes.find((r) => r.id === id);
  const name = recipe ? cleanRecipeName(recipe.recipeName) : "this recipe";
  const open = RecipeManager.currentRecipeId === id;
  const saved = Boolean(recipe && recipe.ownerUid);
  askInPage(
    card,
    saved
      ? `Delete ${name}? It goes to Recently deleted, where you can bring it back for 30 days.${open ? " It's open on screen, so it closes." : ""}`
      : `Close ${name}? It wasn't saved, so it's gone for good.${open ? " It's open on screen, so it closes too." : ""}`,
    saved ? "Delete" : "Close it",
    "Keep it",
    () => removeHistoryRecipe(id),
  );
}

// Recently deleted: what the account keeps in its trash, each one a tap from coming back.
function renderTrash(list) {
  document.getElementById("historySearch").hidden = true;
  document.querySelector(".history-buttons").hidden = true;
  document.getElementById("clearAllBtn").hidden = true;
  document.getElementById("backupBtn").hidden = true;
  document.getElementById("backupNote").textContent = "";
  const trashBtn = document.getElementById("trashBtn");
  trashBtn.hidden = false;
  trashBtn.setAttribute("aria-pressed", "true");
  const head = document.createElement("p");
  head.className = "empty-hint trash-head";
  head.textContent = RecipeManager.trash.length
    ? "Deleted recipes stay here for 30 days, notes and all. Bring one back before then, or it's gone for good."
    : "Nothing deleted.";
  const back = document.createElement("button");
  back.type = "button";
  back.className = "link-btn";
  back.textContent = "Back to your recipes";
  back.addEventListener("click", toggleTrash);
  head.append(" ", back);
  list.replaceChildren(
    head,
    ...RecipeManager.trash.map((r) => {
      const item = document.createElement("div");
      item.className = "recipe-item recipe-item-trashed";
      const header = document.createElement("div");
      header.className = "recipe-item-header";
      const name = document.createElement("span");
      name.className = "recipe-name";
      name.textContent = cleanRecipeName(r.recipeName);
      const restore = document.createElement("button");
      restore.type = "button";
      restore.className = "link-btn";
      restore.textContent = "Bring back";
      restore.addEventListener("click", () => {
        RecipeManager.restoreRecipe(r.id);
        showToast(`${cleanRecipeName(r.recipeName)} is back in Your recipes.`);
        if (!RecipeManager.trash.length) historyFilter = "all";
        renderHistory();
      });
      header.append(name, restore);
      item.append(header);
      return item;
    }),
  );
}

function toggleTrash() {
  historyFilter = historyFilter === "trash" ? "all" : "trash";
  document.getElementById("historySearch").value = "";
  updateHistoryFilterButtons();
  renderHistory();
}

// Deleting the plan on screen closes it. Left open, its next save looked up an id that was
// gone and did nothing, so the cook carried on without being saved anywhere.
function removeHistoryRecipe(id) {
  const saved = RecipeManager.getRecipes().some(
    (r) => r.id === id && r.ownerUid,
  );
  RecipeManager.deleteRecipe(id);
  // A recipe in the trash keeps its photos, for when it comes back.
  if (!saved) PhotoStore.remove(id);
  if (RecipeManager.currentRecipeId === id) resetToStart();
  renderHistory(document.getElementById("historySearch").value);
}

function updateHistoryFilterButtons() {
  const favorites = document.getElementById("favoritesFilterBtn");
  const all = document.getElementById("allFilterBtn");
  if (!favorites || !all) return;
  const showingFavorites = historyFilter === "favorites";
  favorites.setAttribute("aria-pressed", showingFavorites ? "true" : "false");
  all.setAttribute("aria-pressed", showingFavorites ? "false" : "true");
  favorites.classList.toggle("is-active", showingFavorites);
  all.classList.toggle("is-active", !showingFavorites);
}

function filterHistory() {
  const searchQuery = document.getElementById("historySearch").value;
  renderHistory(searchQuery);
}

function showFavorites() {
  historyFilter = "favorites";
  document.getElementById("historySearch").value = "";
  updateHistoryFilterButtons();
  renderHistory();
}

function showAllHistory() {
  historyFilter = "all";
  document.getElementById("historySearch").value = "";
  updateHistoryFilterButtons();
  renderHistory();
}

function loadRecipe(id) {
  const recipes = RecipeManager.getRecipes();
  const recipe = recipes.find((r) => r.id === id);
  if (recipe && typeof showStoredChart === "function") {
    RecipeManager.currentRecipeId = id;
    showStoredChart(recipe);
    updateFavoriteButton();
    if (document.getElementById("historyPanel").classList.contains("open")) {
      toggleHistory();
    }
    return;
  }
  if (recipe) {
    RecipeManager.currentRecipeId = id;
    document.getElementById("ingredients").value = recipe.ingredients;

    // Parse and display recipe
    const parsed = parseRecipe(recipe.recipe);
    currentRecipeData = {
      recipe: recipe.recipe,
      parsed: parsed,
    };

    // Reset scaling
    currentServingMultiplier = 1;

    displayRecipe(recipe.recipe, parsed);
    updateFavoriteButton();
    updateRecipeUI();
    toggleHistory();

    // Scroll to recipe
    document
      .getElementById("recipeOutput")
      .scrollIntoView({ behavior: "smooth" });
  }
}

function toggleRecipeFavorite(id) {
  const isFavorite = RecipeManager.toggleFavorite(id);
  renderHistory(document.getElementById("historySearch").value);
  if (id === RecipeManager.currentRecipeId) {
    updateFavoriteButton();
  }
}

function toggleFavorite() {
  if (RecipeManager.currentRecipeId) {
    const isFavorite = RecipeManager.toggleFavorite(
      RecipeManager.currentRecipeId,
    );
    updateFavoriteButton();
  }
}

function updateFavoriteButton() {
  const btn = document.getElementById("favoriteBtn");
  if (!btn) return;
  if (!RecipeManager.currentRecipeId) {
    btn.classList.remove("favorited");
    btn.innerHTML = "☆ Favorite";
    return;
  }

  const recipes = RecipeManager.getRecipes();
  const recipe = recipes.find((r) => r.id === RecipeManager.currentRecipeId);
  if (recipe?.favorite) {
    btn.classList.add("favorited");
    btn.innerHTML = "⭐ Favorited";
  } else {
    btn.classList.remove("favorited");
    btn.innerHTML = "☆ Favorite";
  }
}

function clearHistory(button) {
  RecipeManager.clearAll(button);
}

// Rate limiting: prevent requests more than once per 2 seconds
let lastRequestTime = 0;
const MIN_REQUEST_INTERVAL = 2000; // 2 seconds

async function generateRecipe() {
  const ingredients = document.getElementById("ingredients").value.trim();
  const loadingIndicator = document.getElementById("loadingIndicator");
  const recipeOutput = document.getElementById("recipeOutput");
  const errorMessage = document.getElementById("errorMessage");
  const generateBtn = document.getElementById("generateBtn");

  errorMessage.classList.add("hidden");

  if (!ingredients) {
    showError("Please enter some ingredients!");
    document.getElementById("ingredients").focus();
    return;
  }

  // Get dietary preferences
  const dietaryPreferences = {
    vegan: document.getElementById("diet-vegan").checked,
    vegetarian: document.getElementById("diet-vegetarian").checked,
    glutenFree: document.getElementById("diet-glutenFree").checked,
    dairyFree: document.getElementById("diet-dairyFree").checked,
    nutFree: document.getElementById("diet-nutFree").checked,
    shellfishFree: document.getElementById("diet-shellfishFree").checked,
    eggFree: document.getElementById("diet-eggFree").checked,
    soyFree: document.getElementById("diet-soyFree").checked,
  };

  // Client-side rate limiting
  const now = Date.now();
  const timeSinceLastRequest = now - lastRequestTime;
  if (timeSinceLastRequest < MIN_REQUEST_INTERVAL) {
    const waitTime = Math.ceil(
      (MIN_REQUEST_INTERVAL - timeSinceLastRequest) / 1000,
    );
    showError(
      `Please wait ${waitTime} second${waitTime > 1 ? "s" : ""} before making another request.`,
    );
    return;
  }
  lastRequestTime = now;

  recipeOutput.classList.add("hidden");
  document.body.classList.remove("has-recipe");
  loadingIndicator.classList.remove("hidden");
  generateBtn.disabled = true;

  try {
    const response = await fetch("/api/generate-recipe", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        ingredients: ingredients,
        dietaryPreferences: dietaryPreferences,
      }),
    });

    const data = await response.json();

    if (data.success) {
      // Parse recipe
      const parsed = parseRecipe(data.recipe);

      // Save to history
      RecipeManager.saveRecipe(ingredients, data.recipe, dietaryPreferences);

      // Store current recipe data
      currentRecipeData = {
        recipe: data.recipe,
        parsed: parsed,
      };

      // Reset scaling
      currentServingMultiplier = 1;

      // Display recipe
      displayRecipe(data.recipe, parsed);
      updateFavoriteButton();
      updateRecipeUI();
    } else {
      // Handle quota errors with retry countdown
      if (data.quotaExceeded && data.retryAfter) {
        showQuotaError(data.error, data.retryAfter);
        // Update last request time to prevent immediate retry
        lastRequestTime = Date.now() + data.retryAfter * 1000;
      } else {
        showError(data.error || "Failed to generate recipe");
      }
    }
  } catch (error) {
    showError(
      navigator.onLine
        ? "Network error: " + error.message
        : "You're offline. Saved recipes in History still open; a new recipe needs a connection.",
    );
  } finally {
    loadingIndicator.classList.add("hidden");
    generateBtn.disabled = false;
  }
}

function formatRawRecipe(recipe) {
  const escaped = escapeHtml(recipe);
  return (
    "<p>" +
    escaped
      .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
      .replace(/\n\n/g, "</p><p>")
      .replace(/\n/g, "<br>") +
    "</p>"
  );
}

function displayRecipe(
  recipe,
  parsed = null,
  scaledIngredients = null,
  options = {},
) {
  const animate = options.animate !== false;
  const recipeContent = document.getElementById("recipeContent");
  const recipeOutput = document.getElementById("recipeOutput");
  const title = document.getElementById("recipeTitle");

  document.body.classList.add("has-recipe");
  if (title) {
    title.textContent = parsed && parsed.name ? parsed.name : "Your Recipe";
  }

  const ingredients = scaledIngredients || (parsed ? parsed.ingredients : []);
  const hasStructure =
    parsed &&
    (ingredients.length > 0 ||
      parsed.instructions.length > 0 ||
      parsed.tips.length > 0);

  if (hasStructure) {
    let html = "";

    if (
      parsed.servingSize ||
      parsed.prepTime ||
      parsed.cookTime ||
      parsed.totalTime
    ) {
      html += '<div class="recipe-meta">';
      if (parsed.servingSize) {
        const servings = scaledServingCount(parsed);
        html += `<div class="recipe-meta-item"><span class="recipe-meta-label">Servings</span><span class="recipe-meta-value">${servings}</span></div>`;
      }
      if (parsed.prepTime) {
        html += `<div class="recipe-meta-item"><span class="recipe-meta-label">Prep</span><span class="recipe-meta-value">${escapeHtml(parsed.prepTime)} min</span></div>`;
      }
      if (parsed.cookTime) {
        html += `<div class="recipe-meta-item"><span class="recipe-meta-label">Cook</span><span class="recipe-meta-value">${escapeHtml(parsed.cookTime)} min</span></div>`;
      }
      if (parsed.totalTime) {
        html += `<div class="recipe-meta-item"><span class="recipe-meta-label">Total</span><span class="recipe-meta-value">${escapeHtml(parsed.totalTime)} min</span></div>`;
      }
      html += "</div>";
    }

    if (ingredients.length > 0) {
      html += '<div class="recipe-section"><h3>Ingredients</h3><ul>';
      ingredients.forEach((ing) => {
        html += `<li>${escapeHtml(stripMarkdown(ing))}</li>`;
      });
      html += "</ul></div>";
    }

    if (parsed.instructions.length > 0) {
      html += '<div class="recipe-section"><h3>Instructions</h3><ol>';
      parsed.instructions.forEach((step) => {
        html += `<li>${escapeHtml(stripMarkdown(step))}</li>`;
      });
      html += "</ol></div>";
    }

    if (parsed.tips.length > 0) {
      html += '<div class="recipe-section"><h3>Tips</h3><ul>';
      parsed.tips.forEach((tip) => {
        html += `<li>${escapeHtml(tip)}</li>`;
      });
      html += "</ul></div>";
    }

    recipeContent.innerHTML = html;
  } else {
    recipeContent.innerHTML = formatRawRecipe(recipe);
  }

  updateServingControls();

  const reveal = () => {
    recipeOutput.classList.remove("hidden");
    if (animate) {
      const children = recipeContent.children;
      for (let i = 0; i < children.length; i++) {
        children[i].style.animationDelay = `${i * 0.1}s`;
        children[i].classList.add("slide-up-item");
      }
      recipeOutput.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  if (animate) {
    recipeOutput.classList.add("hidden");
    setTimeout(reveal, 10);
  } else {
    reveal();
  }
}

function updateRecipeUI() {
  if (!RecipeManager.currentRecipeId) return;

  const recipe = RecipeManager.getRecipes().find(
    (r) => r.id === RecipeManager.currentRecipeId,
  );
  if (!recipe) return;

  // Update rating
  if (recipe.rating) {
    paintStars(recipe.rating);
  } else {
    paintStars(0);
  }
}

function showError(message) {
  const errorMessage = document.getElementById("errorMessage");
  errorMessage.textContent = message;
  errorMessage.classList.remove("hidden");
  errorMessage.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function showQuotaError(message, retryAfter) {
  const errorMessage = document.getElementById("errorMessage");
  let secondsLeft = retryAfter;

  const updateMessage = () => {
    if (secondsLeft > 0) {
      errorMessage.textContent = `${message} You can try again in ${secondsLeft} second${secondsLeft !== 1 ? "s" : ""}.`;
      errorMessage.classList.remove("hidden");
      secondsLeft--;
      setTimeout(updateMessage, 1000);
    } else {
      errorMessage.textContent = "You can try again now!";
      errorMessage.classList.remove("hidden");
    }
  };

  updateMessage();
}

function clearRecipe() {
  if (
    !confirm(
      "Start over? This clears the recipe on screen. It stays in history.",
    )
  ) {
    return;
  }

  document.getElementById("recipeOutput").classList.add("hidden");
  document.body.classList.remove("has-recipe");
  document.getElementById("ingredients").value = "";
  document.getElementById("ingredients").focus();
  RecipeManager.currentRecipeId = null;
  currentRecipeData = null;
  currentServingMultiplier = 1;
  const title = document.getElementById("recipeTitle");
  if (title) title.textContent = "Your Recipe";
  updateServingControls();
  paintStars(0);

  document
    .querySelectorAll(".dietary-checkboxes input[type='checkbox']")
    .forEach((cb) => {
      cb.checked = false;
      cb.disabled = false;
    });
  updateDietaryCount();
  updateDietConflict();

  const options = document.getElementById("dietaryOptions");
  const toggle = document.querySelector(".dietary-toggle");
  if (!options.classList.contains("hidden")) {
    options.classList.add("hidden");
    toggle.classList.remove("open");
    toggle.setAttribute("aria-expanded", "false");
  }

  updateFavoriteButton();
}

// Load recipe from URL on page load
window.addEventListener("DOMContentLoaded", () => {
  loadRecipeFromURL();
  startAccount();
});

// ---------- The account ----------

function renderAccount() {
  const user = window.Cloud && Cloud.user;
  document.getElementById("signedOutBox").hidden = Boolean(user);
  document.getElementById("signedInBox").hidden = !user;
  document.getElementById("accountFoot").hidden = !user;
  if (user) {
    document.getElementById("accountName").textContent =
      user.email || user.displayName || "you";
  }
}

// Signed out with recipes on screen, the recipes come first and the sign-in after them;
// with nothing yet, or signed in, the account line is on top.
function placeAccountBox(count) {
  const box = document.getElementById("accountBox");
  const signedOut = !(window.Cloud && Cloud.user);
  const below = signedOut && count > 0;
  const anchor = below
    ? document.querySelector(".history-footer")
    : document.querySelector(".history-controls");
  if (box.nextElementSibling !== anchor) anchor.before(box);
  box.classList.toggle("is-below", below);
}

function accountMessage(text, isError = false) {
  const message = document.getElementById("accountMessage");
  message.hidden = !text;
  message.textContent = text || "";
  message.classList.toggle("is-error", isError);
}

function signInError(error) {
  const code = (error && error.code) || "";
  if (
    code === "auth/popup-closed-by-user" ||
    code === "auth/cancelled-popup-request"
  )
    return "";
  if (code === "auth/popup-blocked")
    return "The browser blocked the sign-in window. Allow pop-ups for chomptron.com, or use the email link.";
  if (code === "auth/network-request-failed")
    return "No connection. Sign in once you have a signal.";
  if (code === "auth/invalid-email")
    return "That email address doesn't look right.";
  if (
    code === "auth/invalid-action-code" ||
    code === "auth/expired-action-code"
  )
    return "That sign-in link has expired or was already used. Ask for a new one.";
  return "Sign-in didn't work. Try again in a moment.";
}

async function signInWithGoogle() {
  accountMessage("");
  try {
    await Cloud.signInWithGoogle();
  } catch (error) {
    const text = signInError(error);
    if (text) accountMessage(text, true);
  }
}

async function sendSignInLink(event) {
  event.preventDefault();
  const input = document.getElementById("signInEmail");
  const email = input.value.trim();
  if (!email) return;
  // A link opened on another device asks for the address it was sent to.
  if (Cloud.linkWaiting) {
    accountMessage("Signing in…");
    const ok = await Cloud.finishEmailLink(email);
    if (!ok)
      accountMessage(
        "That address doesn't match the link. Check it and try again.",
        true,
      );
    return;
  }
  const button = event.submitter || event.target.querySelector("button");
  button.disabled = true;
  try {
    await Cloud.sendEmailLink(email);
    accountMessage(`Sent. Open the link in the email to ${email} to sign in.`);
    input.value = "";
  } catch (error) {
    accountMessage(signInError(error), true);
  } finally {
    button.disabled = false;
  }
}

function signOutOfChomptron() {
  Cloud.signOut().then(() => showToast("Signed out."));
}

// Everything the account holds goes, at once: it can't be brought back, so the question says
// so and offers the backup first.
function deleteAccount(button) {
  const count = RecipeManager.getRecipes().length + RecipeManager.trash.length;
  askInPage(
    button,
    `Delete your account and ${count === 1 ? "its recipe" : `all ${count} recipes`}, with every note, photo and cook log? This can't be undone.${count ? " Back up all first if you want a copy." : ""}`,
    "Delete everything",
    "Keep my account",
    async () => {
      try {
        const token = await Cloud.idToken();
        const response = await fetch("/api/account/delete", {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok)
          throw new Error(body.error || "Deleting didn't finish.");
        await Cloud.signOut();
        showToast("Your account and everything in it are deleted.");
      } catch (error) {
        showToast(
          navigator.onLine === false
            ? "No connection. Delete your account once you have a signal."
            : error.message,
        );
      }
    },
  );
}

// The owner's own browsers: /?own=1 marks this one so its use isn't counted as anyone else's,
// /?own=0 undoes it. server.js reads the cookie.
function markOwn() {
  const own = new URLSearchParams(location.search).get("own");
  if (own !== "1" && own !== "0") return;
  document.cookie = `chomptron_own=${own}; path=/; max-age=${own === "1" ? 34560000 : 0}; SameSite=Lax`;
  history.replaceState(null, "", location.pathname + location.hash);
  showToast(
    own === "1"
      ? "This browser's use isn't counted now."
      : "This browser's use is counted again.",
  );
}
window.addEventListener("DOMContentLoaded", markOwn);

function openSignIn() {
  if (!document.getElementById("historyPanel").classList.contains("open")) {
    toggleHistory();
  }
  setTimeout(() => document.getElementById("googleSignInBtn").focus(), 50);
}

// Signed out, what the page makes isn't kept: a line under the header says so while there's
// something to lose, and leaving the page asks first.
function renderKeepNote() {
  const note = document.getElementById("keepNote");
  if (!note) return;
  const count = RecipeManager.unsaved().length;
  const show = Boolean(window.Cloud && Cloud.known && !Cloud.user && count);
  note.hidden = !show;
  if (show) {
    document.getElementById("keepNoteText").textContent =
      count === 1
        ? "Not kept: this recipe lasts until you close the tab."
        : `Not kept: these ${count} recipes last until you close the tab.`;
    document.getElementById("keepNoteBtn").textContent =
      count === 1 ? "Sign in to keep it" : "Sign in to keep them";
  }
}

window.addEventListener("beforeunload", (event) => {
  if (
    window.Cloud &&
    Cloud.known &&
    !Cloud.user &&
    RecipeManager.unsaved().length
  ) {
    event.preventDefault();
  }
});

function startAccount() {
  if (!window.Cloud || !Cloud.start()) {
    renderAccount();
    return;
  }
  let firstLoad = true;
  Cloud.watch((event) => {
    if (event.type === "user") {
      if (!event.user && event.before) {
        // Signed out: the account's recipes leave the screen.
        RecipeManager.forget();
        historyFilter = "all";
        if (RecipeManager.currentRecipeId) resetToStart();
        RecipeManager.currentRecipeId = null;
        firstLoad = true;
      }
      if (event.user) {
        accountMessage("");
        if (
          document.getElementById("historyPanel").classList.contains("open") &&
          !event.before
        ) {
          showToast("Signed in. Your recipes are kept in your account.");
        }
      }
      renderHistory(document.getElementById("historySearch").value);
      renderKeepNote();
    } else if (event.type === "recipes") {
      const replaced = RecipeManager.receive(
        event.records,
        event.trash,
        event.changed,
      );
      renderHistory(document.getElementById("historySearch").value);
      renderKeepNote();
      if (typeof refreshOpenRecord === "function") {
        const open = replaced.find(
          (r) => r.id === RecipeManager.currentRecipeId,
        );
        if (open) refreshOpenRecord(open);
      }
      if (firstLoad) {
        firstLoad = false;
        Cloud.uploadWaitingPhotos();
        if (
          typeof resumeLiveCook === "function" &&
          !RecipeManager.currentRecipeId
        ) {
          resumeLiveCook();
        }
      }
    } else if (event.type === "box") {
      if (typeof receiveSettings === "function") receiveSettings(event.box);
    } else if (event.type === "needs-email") {
      openSignIn();
      accountMessage("Enter the email address the sign-in link was sent to.");
      document.getElementById("signInEmail").focus();
    } else if (event.type === "link-failed") {
      openSignIn();
      accountMessage(signInError(event.error), true);
    } else if (event.type === "write-failed") {
      console.warn(
        "Save failed:",
        event.error && (event.error.code || event.error),
      );
      showToast(
        "That change couldn't be saved to your account. Reload and try again.",
      );
    } else if (event.type === "error") {
      console.warn(
        "Account:",
        event.error && (event.error.code || event.error),
      );
    }
  });
  renderAccount();
}

function copyRecipe(event) {
  const recipeContent = document.getElementById("recipeContent");
  const textContent = recipeContent.innerText;
  const btn = event.target;
  const originalText = btn.textContent;

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard
      .writeText(textContent)
      .then(() => {
        btn.textContent = "Copied! ✓";
        showToast("Recipe copied to clipboard!");
        setTimeout(() => {
          btn.textContent = originalText;
        }, 2000);
      })
      .catch((err) => {
        console.error("Clipboard error:", err);
        fallbackCopy(textContent, btn, originalText);
      });
  } else {
    fallbackCopy(textContent, btn, originalText);
  }
}

function fallbackCopy(text, btn, originalText) {
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.style.position = "fixed";
  textarea.style.top = "0";
  textarea.style.left = "0";
  textarea.style.opacity = "0";
  textarea.setAttribute("readonly", "");
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();

  let success = false;
  try {
    success = document.execCommand("copy");
  } catch (error) {
    console.error("Fallback copy error:", error);
  }

  document.body.removeChild(textarea);

  if (success) {
    btn.textContent = "Copied! ✓";
    showToast("Recipe copied to clipboard!");
    setTimeout(() => {
      btn.textContent = originalText;
    }, 2000);
  } else {
    showError("Failed to copy recipe to clipboard");
  }
}

const sourceField = document.getElementById("ingredients");
if (sourceField) {
  sourceField.addEventListener("keydown", function (e) {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      if (typeof submitGuide === "function") submitGuide();
      else generateRecipe();
    }
  });
  sourceField.addEventListener("input", () => {
    if (document.getElementById("dietConflict")) updateDietConflict();
  });
}

document.addEventListener("keydown", function (e) {
  const panel = document.getElementById("historyPanel");
  if (e.key === "Escape" && panel && panel.classList.contains("open")) {
    setHistoryOpen(false);
    document.querySelector(".history-toggle").focus();
  }
});

// Advanced Scaling Helpers
function scaleIngredientText(text, multiplier) {
  if (multiplier === 1) return text;

  // Match numbers, decimals, and fractions
  // Handles: 1, 1.5, 1/2, 1 1/2, .5
  const regex = /(\d+\s+\d+\/\d+|\d+\/\d+|\d*\.\d+|\d+)/g;

  return text.replace(regex, (match) => {
    try {
      const value = parseAmount(match);
      const scaled = value * multiplier;
      return formatAmount(scaled);
    } catch (e) {
      return match;
    }
  });
}

function parseAmount(amountStr) {
  amountStr = amountStr.trim();

  // Mixed number: "1 1/2"
  if (amountStr.includes(" ")) {
    const parts = amountStr.split(/\s+/);
    return parseFloat(parts[0]) + parseFraction(parts[1]);
  }

  // Fraction: "1/2"
  if (amountStr.includes("/")) {
    return parseFraction(amountStr);
  }

  // Decimal or Integer
  return parseFloat(amountStr);
}

function parseFraction(fracStr) {
  const parts = fracStr.split("/");
  return parseFloat(parts[0]) / parseFloat(parts[1]);
}

function formatAmount(value) {
  if (value === 0) return "0";

  // If it's effectively an integer (within small epsilon)
  if (Math.abs(value - Math.round(value)) < 0.01) {
    return Math.round(value).toString();
  }

  // Try common cooking fractions
  const commonFractions = [
    { v: 0.25, f: "1/4" },
    { v: 0.333, f: "1/3" },
    { v: 0.5, f: "1/2" },
    { v: 0.666, f: "2/3" },
    { v: 0.75, f: "3/4" },
  ];

  const whole = Math.floor(value);
  const remainder = value - whole;

  if (remainder < 0.01) return whole.toString();

  for (const frac of commonFractions) {
    if (Math.abs(remainder - frac.v) < 0.05) {
      return (whole > 0 ? whole + " " : "") + frac.f;
    }
  }

  // Fallback to decimal
  return (Math.round(value * 100) / 100).toString();
}

// Toast Notification System
function showToast(message, duration = 3000) {
  // Remove existing toast if any
  const existingToast = document.querySelector(".toast");
  if (existingToast) {
    existingToast.remove();
  }

  const toast = document.createElement("div");
  toast.className = "toast";
  toast.setAttribute("role", "status");
  toast.setAttribute("aria-live", "polite");
  toast.textContent = message;
  document.body.appendChild(toast);

  // Trigger animation
  setTimeout(() => toast.classList.add("show"), 10);

  // Remove after duration
  setTimeout(() => {
    toast.classList.remove("show");
    setTimeout(() => toast.remove(), 300);
  }, duration);
}

// Installable app: the service worker caches the page so it opens with no signal (saved recipes
// and a cook in progress keep working), and the footer offers a one-tap install where the
// browser allows it (Chrome, Edge, Android). iOS installs from Safari's Share menu.
// Nothing a reload would lose: no recipe open, nothing typed, nothing signed out and unkept.
function pageIdle() {
  return (
    !document.body.classList.contains("has-recipe") &&
    !document.getElementById("ingredients").value.trim() &&
    !RecipeManager.unsaved().length
  );
}

// A line under the header while a new version is on its way, and a Reload button once it's
// ready on a page that has something to lose.
function showUpdateNote(text, reload) {
  let note = document.getElementById("updateNote");
  if (!note) {
    note = document.createElement("p");
    note.id = "updateNote";
    note.className = "keep-note update-note";
    note.setAttribute("role", "status");
    const header = document.querySelector(".site-header");
    header.after(note);
  }
  note.textContent = text;
  if (reload) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "link-btn";
    button.textContent = "Reload";
    button.onclick = () => window.location.reload();
    note.append(" ", button);
  }
}

// The build this page's worker runs, or null from a worker too old to say.
function workerVersion() {
  const worker = navigator.serviceWorker.controller;
  if (!worker) return Promise.resolve(null);
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => resolve(null), 2000);
    channel.port1.onmessage = (event) => {
      clearTimeout(timer);
      resolve(event.data);
    };
    worker.postMessage("version", [channel.port2]);
  });
}

// A page opened from the cache can be a build behind: the worker only notices a deploy on
// its own schedule, then downloads the whole shell before anything changes. The page asks
// which build is live; behind, it says so, has the browser update now, and reloads when the
// new one is ready. An update that never arrives (a worker stuck installing) is started over
// from a clean cache, once per live build, on a page with nothing to lose.
async function checkForUpdate(registration) {
  try {
    const [running, live] = await Promise.all([
      workerVersion(),
      fetch("/api/version", { cache: "no-store" })
        .then((response) => (response.ok ? response.json() : null))
        .then((data) => data && data.version),
    ]);
    if (!running || !live || running === live) return;
    showUpdateNote("Updating chomptron…", false);
    registration.update().catch(() => {});
    setTimeout(async () => {
      if (!document.getElementById("updateNote")) return;
      if (sessionStorage.getItem("chomptron_update_reset") === live) return;
      if (!pageIdle()) {
        showUpdateNote("A new version of chomptron is out.", true);
        return;
      }
      sessionStorage.setItem("chomptron_update_reset", live);
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith("chomptron-shell-"))
          .map((key) => caches.delete(key)),
      );
      await registration.unregister();
      window.location.reload();
    }, 20000);
  } catch {
    // Offline or no answer: the cached build is the one to use.
  }
}

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    // Only an update replaces an existing controller; the first install doesn't need a note
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hadController) return;
      if (pageIdle()) window.location.reload();
      else showUpdateNote("A new version of chomptron is ready.", true);
    });
    navigator.serviceWorker
      .register("/sw.js")
      .then((registration) => checkForUpdate(registration))
      .catch(() => {});
  });
}

let installPrompt = null;
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPrompt = event;
  document.getElementById("installBtn").hidden = false;
});
window.addEventListener("appinstalled", () => {
  installPrompt = null;
  document.getElementById("installBtn").hidden = true;
});
document.getElementById("installBtn").addEventListener("click", async () => {
  if (!installPrompt) return;
  await installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
  document.getElementById("installBtn").hidden = true;
});
