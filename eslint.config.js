const globals = require("globals");

module.exports = [
  {
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "commonjs",
      globals: {
        ...globals.node,
        ...globals.commonjs,
      },
    },
    rules: {
      "no-unused-vars": "warn",
      "no-undef": "error",
      "no-console": "off",
    },
  },
  {
    files: ["app.js", "guide.js"],
    languageOptions: {
      sourceType: "script",
      globals: {
        ...globals.browser,
        ChompPlan: "readonly",
        ChompSolve: "readonly",
        ChompBook: "readonly",
        RecipeManager: "readonly",
        showError: "readonly",
        showToast: "readonly",
        updateFavoriteButton: "readonly",
        encodeSharePayload: "readonly",
        decodeSharePayload: "readonly",
        submitGuide: "readonly",
        showStoredChart: "readonly",
        dayTimeLabel: "readonly",
        cleanRecipeName: "readonly",
        stripMarkdown: "readonly",
        renderTools: "readonly",
        speakAlerts: "readonly",
        readLessons: "readonly",
        askInPage: "readonly",
        planStatus: "readonly",
        resetToStart: "readonly",
        PhotoStore: "readonly",
        renderBackupNote: "readonly",
        loadRecipe: "readonly",
        toggleRecipeFavorite: "readonly",
        Cloud: "readonly",
        renderKeepNote: "readonly",
        refreshOpenRecord: "readonly",
        resumeLiveCook: "readonly",
        receiveSettings: "readonly",
        cleanShelf: "readonly",
        savingShelf: "readonly",
        setSavingShelf: "readonly",
        allShelves: "readonly",
        shelfPicker: "readonly",
      },
    },
    rules: {
      "no-unused-vars": "off", // Functions called from HTML are detected as unused
    },
  },
  {
    // tools.js runs after guide.js and uses its session and helpers.
    files: ["tools.js"],
    languageOptions: {
      sourceType: "script",
      globals: {
        ...globals.browser,
        ChompPlan: "readonly",
        ChompBook: "readonly",
        session: "readonly",
        $: "readonly",
        showToast: "readonly",
        openWhenPanel: "readonly",
        openPlan: "readonly",
        rememberChart: "readonly",
        stopClock: "readonly",
        finished: "readonly",
        statusOf: "readonly",
        markDone: "readonly",
        markRunning: "readonly",
        atMinute: "readonly",
        clockLabel: "readonly",
        dayTimeLabel: "readonly",
        lowerFirst: "readonly",
        localDay: "readonly",
        logCook: "readonly",
        renderVerdict: "readonly",
        render: "readonly",
        Cloud: "readonly",
      },
    },
    rules: {
      "no-unused-vars": "off",
    },
  },
  {
    // cloud.js runs before app.js (and its model under node for the tests).
    files: ["cloud.js"],
    languageOptions: {
      sourceType: "script",
      globals: {
        ...globals.browser,
        ...globals.node,
        RecipeManager: "readonly",
        PhotoStore: "readonly",
      },
    },
  },
  {
    files: ["plan.js", "book.js"],
    languageOptions: {
      sourceType: "script",
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
  },
  {
    // backup.js runs last in the page (and under node for the tests).
    files: ["backup.js"],
    languageOptions: {
      sourceType: "script",
      globals: {
        ...globals.browser,
        ...globals.node,
        RecipeManager: "readonly",
        PhotoStore: "readonly",
        showToast: "readonly",
        renderHistory: "readonly",
      },
    },
    rules: {
      "no-unused-vars": "off", // backUpRecipes and restoreRecipes are called from HTML
    },
  },
  {
    // Scripts run by hand: node scripts/traffic.mjs, scripts/make-example.mjs
    files: ["scripts/**/*.mjs"],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: "module",
      globals: {
        ...globals.node,
      },
    },
  },
  {
    files: ["sw.js"],
    languageOptions: {
      sourceType: "script",
      globals: {
        ...globals.serviceworker,
      },
    },
  },
  {
    ignores: ["node_modules/**", "vendor/**", "yarn.lock", "package-lock.json"],
  },
];
