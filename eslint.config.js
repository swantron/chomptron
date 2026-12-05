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
      },
    },
    rules: {
      "no-unused-vars": "off", // Functions called from HTML are detected as unused
    },
  },
  {
    files: ["plan.js"],
    languageOptions: {
      sourceType: "script",
      globals: {
        ...globals.browser,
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
    ignores: ["node_modules/**", "yarn.lock", "package-lock.json"],
  },
];
