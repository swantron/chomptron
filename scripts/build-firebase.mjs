// Builds vendor/firebase.js from scripts/firebase-entry.mjs: `npm run vendor` after changing
// the firebase version or the entry's exports. The output is committed, so the server and
// its Docker image need no build step.
import { build } from "esbuild";
import { readFileSync } from "node:fs";

const { version } = JSON.parse(
  readFileSync(
    new URL("../node_modules/firebase/package.json", import.meta.url),
  ),
);

await build({
  entryPoints: [new URL("./firebase-entry.mjs", import.meta.url).pathname],
  outfile: new URL("../vendor/firebase.js", import.meta.url).pathname,
  bundle: true,
  format: "iife",
  globalName: "ChompFirebase",
  minify: true,
  target: "es2020",
  legalComments: "none",
  banner: {
    js: `/* Firebase JS SDK ${version}, Apache-2.0. Built by scripts/build-firebase.mjs. */`,
  },
});
console.log(`vendor/firebase.js built from firebase ${version}`);
