// Recipe History & Favorites Manager
const RecipeManager = {
    storageKey: "chomptron_recipes",
    currentRecipeId: null,

    getRecipes() {
        const stored = localStorage.getItem(this.storageKey);
        return stored ? JSON.parse(stored) : [];
    },

    saveRecipe(ingredients, recipe, dietaryPreferences = {}) {
        const recipes = this.getRecipes();
        const id = Date.now().toString();
        const recipeName = this.extractRecipeName(recipe);
        const parsedRecipe = parseRecipe(recipe);

        const newRecipe = {
            id,
            ingredients,
            recipe,
            recipeName,
            timestamp: new Date().toISOString(),
            favorite: false,
            rating: 0,
            servingSize: parsedRecipe.servingSize || null,
            dietaryPreferences: dietaryPreferences,
        };

        recipes.unshift(newRecipe);

        // Keep only last 100 recipes
        if (recipes.length > 100) {
            recipes.pop();
            showToast("Oldest recipe removed. This browser keeps 100.");
        }

        localStorage.setItem(this.storageKey, JSON.stringify(recipes));
        this.currentRecipeId = id;
        return id;
    },

    updateRecipe(id, updates) {
        const recipes = this.getRecipes();
        const recipe = recipes.find((r) => r.id === id);
        if (recipe) {
            Object.assign(recipe, updates);
            localStorage.setItem(this.storageKey, JSON.stringify(recipes));
        }
    },

    extractRecipeName(recipe) {
        return cleanRecipeName(parseRecipe(recipe).name);
    },

    toggleFavorite(id) {
        const recipes = this.getRecipes();
        const recipe = recipes.find((r) => r.id === id);
        if (recipe) {
            recipe.favorite = !recipe.favorite;
            localStorage.setItem(this.storageKey, JSON.stringify(recipes));
        }
        return recipe?.favorite;
    },

    deleteRecipe(id) {
        let recipes = this.getRecipes();
        recipes = recipes.filter((r) => r.id !== id);
        localStorage.setItem(this.storageKey, JSON.stringify(recipes));
    },

    clearAll() {
        if (
            confirm(
                "Delete every saved plan from this browser? This cannot be undone.",
            )
        ) {
            localStorage.removeItem(this.storageKey);
            this.currentRecipeId = null;
            renderHistory();
        }
    },

    exportToJSON() {
        const recipes = this.getRecipes();
        const dataStr = JSON.stringify(recipes, null, 2);
        const dataBlob = new Blob([dataStr], { type: "application/json" });
        const url = URL.createObjectURL(dataBlob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `chomptron-recipes-${Date.now()}.json`;
        link.click();
        URL.revokeObjectURL(url);
    },

    exportToText() {
        const recipes = this.getRecipes();
        let text = "CHOMPTRON PLANS\n";
        text += "=".repeat(50) + "\n\n";

        recipes.forEach((r, index) => {
            text += `Recipe #${index + 1}: ${r.recipeName}\n`;
            text += `Date: ${new Date(r.timestamp).toLocaleString()}\n`;
            text += `Ingredients: ${r.ingredients}\n`;
            text += `Favorite: ${r.favorite ? "⭐ Yes" : "No"}\n`;
            text += "-".repeat(50) + "\n";
            text += (r.chart ? planAsText(r.chart) : r.recipe) + "\n";
            text += "=".repeat(50) + "\n\n";
        });

        const dataBlob = new Blob([text], { type: "text/plain" });
        const url = URL.createObjectURL(dataBlob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `chomptron-recipes-${Date.now()}.txt`;
        link.click();
        URL.revokeObjectURL(url);
    },
};

let historyFilter = "all"; // 'all' or 'favorites'
let currentServingMultiplier = 1;
let currentRecipeData = null;

// Theme Management
function applyTheme(theme) {
    const isDark = theme === "dark";
    document.body.classList.toggle("dark-mode", isDark);
    const btn = document.querySelector(".theme-toggle");
    btn.textContent = isDark ? "☀️" : "🌙";
    btn.setAttribute(
        "aria-label",
        isDark ? "Switch to light mode" : "Switch to dark mode",
    );
}

function initTheme() {
    const savedTheme = localStorage.getItem("chomptron_theme");
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    applyTheme(savedTheme || (prefersDark ? "dark" : "light"));

    if (!savedTheme) {
        window
            .matchMedia("(prefers-color-scheme: dark)")
            .addEventListener("change", (event) => {
                if (!localStorage.getItem("chomptron_theme")) {
                    applyTheme(event.matches ? "dark" : "light");
                }
            });
    }
}

function toggleTheme() {
    const next = document.body.classList.contains("dark-mode") ? "light" : "dark";
    localStorage.setItem("chomptron_theme", next);
    applyTheme(next);
}

// Initialize theme on load
initTheme();

function stripMarkdown(line) {
    return String(line || "")
        .replace(/\*\*/g, "")
        .replace(/^#+\s*/, "")
        .trim();
}

function cleanRecipeName(name) {
    const cleaned = stripMarkdown(name).replace(/^recipe name\s*:\s*/i, "").trim();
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
            const item = plain.replace(/^[-*•]\s*/, "").replace(/^\d+\.\s*/, "").trim();
            if (item) parsed.ingredients.push(item);
        } else if (currentSection === "instructions") {
            const step = plain.replace(/^\d+\.\s*/, "").replace(/^[-*•]\s*/, "").trim();
            if (step) parsed.instructions.push(step);
        } else if (currentSection === "tips") {
            const tip = plain.replace(/^[-*•]\s*/, "").trim();
            if (tip) parsed.tips.push(tip);
        } else if (!parsed.name && plain.length > 3 && plain.length < 100 && !plain.includes(":")) {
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
    vegan: ["chicken", "beef", "pork", "bacon", "ham", "turkey", "lamb", "steak", "sausage", "fish", "salmon", "tuna", "shrimp", "prawn", "anchovy", "egg", "eggs", "milk", "cheese", "butter", "yogurt", "cream", "honey"],
    vegetarian: ["chicken", "beef", "pork", "bacon", "ham", "turkey", "lamb", "steak", "sausage", "fish", "salmon", "tuna", "shrimp", "prawn", "anchovy"],
    glutenFree: ["pasta", "bread", "flour", "wheat", "noodle", "noodles", "barley", "couscous", "tortilla"],
    dairyFree: ["milk", "cheese", "butter", "cream", "yogurt"],
    nutFree: ["peanut", "peanuts", "almond", "almonds", "cashew", "cashews", "walnut", "walnuts", "pecan", "pecans", "pistachio", "pistachios", "hazelnut", "hazelnuts"],
    shellfishFree: ["shrimp", "prawn", "crab", "lobster", "clam", "clams", "mussel", "mussels", "oyster", "oysters", "scallop", "scallops"],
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
    const checkboxes = document.querySelectorAll(".dietary-checkboxes input[type='checkbox']");
    const checked = Array.from(checkboxes).filter((cb) => cb.checked);
    const countEl = document.getElementById("dietaryCount");
    if (checked.length === 0) {
        countEl.textContent = "Optional";
        return;
    }
    const names = checked.map((cb) => DIET_LABELS[cb.value] || cb.value);
    countEl.textContent =
        names.length <= 2 ? names.join(", ") : `${names.slice(0, 2).join(", ")} +${names.length - 2}`;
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

// Share Recipe
function shareRecipe() {
    if (!currentRecipeData) return;

    const recipe = RecipeManager.getRecipes().find((r) => r.id === RecipeManager.currentRecipeId);
    const ingredients = recipe
        ? recipe.ingredients
        : document.getElementById("ingredients").value.trim();
    const recipeText = currentRecipeData.recipe;
    if (!recipeText) return;

    const shareData = {
        name: cleanRecipeName((recipe && recipe.recipeName) || currentRecipeData.parsed.name),
        ingredients: ingredients,
        recipe: recipeText,
    };

    let shareUrl;
    try {
        const encoded = encodeSharePayload(shareData);
        shareUrl = `${window.location.origin}${window.location.pathname}?recipe=${encodeURIComponent(encoded)}`;
    } catch (e) {
        showToast("Couldn't create a share link.");
        return;
    }

    const title = shareData.name;
    if (navigator.share) {
        navigator
            .share({
                title: title,
                text: title,
                url: shareUrl,
            })
            .then(() => {
                showToast("Recipe shared!");
            })
            .catch((err) => {
                if (err.name !== "AbortError") {
                    copyToClipboard(shareUrl);
                    showToast("Recipe link copied to clipboard!");
                }
            });
    } else {
        copyToClipboard(shareUrl);
        showToast("Recipe link copied to clipboard!");
    }
}

function copyToClipboard(text) {
    navigator.clipboard.writeText(text).catch(() => {
        const textarea = document.createElement("textarea");
        textarea.value = text;
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand("copy");
        document.body.removeChild(textarea);
    });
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
// add anything to Your plans.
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
        document.getElementById("historySearch").focus();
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

    let filtered = recipes;

    // Apply favorites filter
    if (historyFilter === "favorites") {
        filtered = recipes.filter((r) => r.favorite);
    }

    // Apply search filter
    if (searchQuery) {
        const query = searchQuery.toLowerCase();
        filtered = filtered.filter(
            (r) =>
                r.recipeName.toLowerCase().includes(query) ||
                r.ingredients.toLowerCase().includes(query) ||
                r.recipe.toLowerCase().includes(query),
        );
    }

    historyList.replaceChildren();
    const search = document.getElementById("historySearch");
    search.hidden = recipes.length < 6 && !searchQuery;
    document.querySelector(".history-footer").hidden = recipes.length === 0;
    // The All / Favorites switch only matters once something is starred.
    document.querySelector(".history-buttons").hidden =
        historyFilter !== "favorites" && !recipes.some((r) => r.favorite);

    if (filtered.length === 0) {
        const empty = document.createElement("div");
        empty.className = "empty-history";
        const title = document.createElement("p");
        title.textContent =
            historyFilter === "favorites"
                ? "No favorite plans yet"
                : searchQuery
                  ? "No plans found"
                  : "No plans yet";
        const hint = document.createElement("p");
        hint.style.fontSize = "0.9em";
        hint.textContent = "Plans you keep show up here.";
        empty.append(title, hint);
        historyList.append(empty);
        return;
    }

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
            deleteHistoryRecipe(r.id);
        });

        actions.append(favorite, remove);
        header.append(name, actions);

        const time = document.createElement("div");
        time.className = "recipe-timestamp";
        const status = planStatus(r);
        const badge = document.createElement("span");
        badge.className = `plan-status is-${status.kind}`;
        badge.textContent = status.label;
        const saved = new Date(r.timestamp).toLocaleDateString([], {
            month: "short",
            day: "numeric",
        });
        time.append(badge, ` Saved ${saved}`);

        const preview = document.createElement("div");
        preview.className = "recipe-ingredients-preview";
        const source = r.ingredients || "";
        preview.textContent = source.length > 60 ? source.substring(0, 60) + "..." : source;

        item.append(header, time, preview);
        historyList.append(item);
    });
}

// A saved plan as plain text: the shopping list, the days before, and the cooking day.
function planAsText(chart) {
    const lines = [];
    if (chart.summary) lines.push(chart.summary);
    const buy = (chart.products || []).filter((item) => !item.have);
    if (buy.length) {
        lines.push("", "Shopping list:");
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
            lines.push(`- ${at}: ${step.name} (${length}). Done when ${step.doneTest}.`);
        });
    return lines.join("\n");
}

// Where a saved plan stands: planned (with the meal day if it has one), cooking, or cooked.
function planStatus(record) {
    const chart = record.chart;
    if (!chart || !Array.isArray(chart.steps)) return { kind: "recipe", label: "Recipe" };
    const marks = record.marks || {};
    if (record.guideStage === "cook" && record.startedAt) {
        const span = chart.steps.reduce(
            (max, step) => Math.max(max, (step.startMinute || 0) + (step.durationMinutes || 0)),
            0,
        );
        const allDone = chart.steps.length && chart.steps.every((step) => marks[step.id] === "done");
        const longOver = Date.now() - record.startedAt > (span + 180) * 60000;
        if (allDone || longOver) return { kind: "cooked", label: "Cooked" };
        return { kind: "cooking", label: "Cooking now" };
    }
    const meal = ChompPlan.mealDate(chart);
    if (meal && meal > new Date()) {
        return { kind: "planned", label: `Planned for ${dayTimeLabel(meal)}` };
    }
    return { kind: "planned", label: "Planned" };
}

function deleteHistoryRecipe(id) {
    const recipes = RecipeManager.getRecipes();
    const recipe = recipes.find((r) => r.id === id);
    const name = recipe ? cleanRecipeName(recipe.recipeName) : "this recipe";
    if (!confirm(`Delete ${name} from this browser?`)) return;

    RecipeManager.deleteRecipe(id);
    if (RecipeManager.currentRecipeId === id) {
        RecipeManager.currentRecipeId = null;
        currentRecipeData = null;
        document.body.classList.remove("has-recipe");
        const output = document.getElementById("recipeOutput");
        if (output) output.classList.add("hidden");
        updateFavoriteButton();
    }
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
            parsed: parsed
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
    const recipe = recipes.find(
        (r) => r.id === RecipeManager.currentRecipeId,
    );
    if (recipe?.favorite) {
        btn.classList.add("favorited");
        btn.innerHTML = "⭐ Favorited";
    } else {
        btn.classList.remove("favorited");
        btn.innerHTML = "☆ Favorite";
    }
}

function exportJSON() {
    if (RecipeManager.getRecipes().length === 0) {
        showToast("No recipes to export!");
        return;
    }
    RecipeManager.exportToJSON();
}

function exportText() {
    if (RecipeManager.getRecipes().length === 0) {
        showToast("No recipes to export!");
        return;
    }
    RecipeManager.exportToText();
}

function clearHistory() {
    RecipeManager.clearAll();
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
        const waitTime = Math.ceil((MIN_REQUEST_INTERVAL - timeSinceLastRequest) / 1000);
        showError(`Please wait ${waitTime} second${waitTime > 1 ? 's' : ''} before making another request.`);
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
                dietaryPreferences: dietaryPreferences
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
                parsed: parsed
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
                lastRequestTime = Date.now() + (data.retryAfter * 1000);
            } else {
                showError(data.error || "Failed to generate recipe");
            }
        }
    } catch (error) {
        showError(
            navigator.onLine
                ? "Network error: " + error.message
                : "You're offline. Saved recipes in History still open; a new recipe needs a connection."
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

function displayRecipe(recipe, parsed = null, scaledIngredients = null, options = {}) {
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
        (ingredients.length > 0 || parsed.instructions.length > 0 || parsed.tips.length > 0);

    if (hasStructure) {
        let html = "";

        if (parsed.servingSize || parsed.prepTime || parsed.cookTime || parsed.totalTime) {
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

    const recipe = RecipeManager.getRecipes().find(r => r.id === RecipeManager.currentRecipeId);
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
            errorMessage.textContent = `${message} You can try again in ${secondsLeft} second${secondsLeft !== 1 ? 's' : ''}.`;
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

    document.querySelectorAll(".dietary-checkboxes input[type='checkbox']").forEach((cb) => {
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
});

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
    if (amountStr.includes(' ')) {
        const parts = amountStr.split(/\s+/);
        return parseFloat(parts[0]) + parseFraction(parts[1]);
    }

    // Fraction: "1/2"
    if (amountStr.includes('/')) {
        return parseFraction(amountStr);
    }

    // Decimal or Integer
    return parseFloat(amountStr);
}

function parseFraction(fracStr) {
    const parts = fracStr.split('/');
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
        { v: 0.75, f: "3/4" }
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
    const existingToast = document.querySelector('.toast');
    if (existingToast) {
        existingToast.remove();
    }

    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.setAttribute("role", "status");
    toast.setAttribute("aria-live", "polite");
    toast.textContent = message;
    document.body.appendChild(toast);

    // Trigger animation
    setTimeout(() => toast.classList.add('show'), 10);

    // Remove after duration
    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => toast.remove(), 300);
    }, duration);
}

// Installable app: the service worker caches the page so it opens with no signal (saved recipes
// and a cook in progress keep working), and the footer offers a one-tap install where the
// browser allows it (Chrome, Edge, Android). iOS installs from Safari's Share menu.
if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
        // Only an update replaces an existing controller; the first install doesn't need a note
        const hadController = !!navigator.serviceWorker.controller;
        navigator.serviceWorker.addEventListener("controllerchange", () => {
            if (!hadController) return;
            // Nothing typed and no plan open: just load the new version. Otherwise ask.
            const idle =
                !document.body.classList.contains("has-recipe") &&
                !document.getElementById("ingredients").value.trim();
            if (idle) window.location.reload();
            else showToast("Chomptron updated. Reload for the new version.", 6000);
        });
        navigator.serviceWorker.register("/sw.js").catch(() => {});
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
