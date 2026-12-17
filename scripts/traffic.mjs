/**
 * Where chomptron.com's page views come from, from Cloud Run's request logs in Cloud Logging
 * (kept 30 days). The privacy page says request logs are only counted, so this prints no
 * addresses or anything else about a person.
 *
 *   node scripts/traffic.mjs        # last 7 days
 *   node scripts/traffic.mjs 30     # last 30 days
 *
 * Counts the pages a person reads (the app, the example plans, privacy), grouped by referring
 * site, and names the crawlers. Uses your gcloud login, like scripts/usage.sh.
 */
import { execFileSync } from "node:child_process";

const PROJECT = "chomptron";
const days = Number(process.argv[2] ?? 7);
if (!Number.isFinite(days) || days <= 0 || days > 30) {
  console.error("Usage: node scripts/traffic.mjs [days, 1-30]");
  process.exit(1);
}

let token;
try {
  token = execFileSync("gcloud", ["auth", "print-access-token"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
} catch {
  console.error("gcloud isn't signed in. Run: gcloud auth login");
  process.exit(1);
}

// Our own monitoring is left out in the query itself: hometron's fleet check alone made about
// 18,000 requests for / in a month (December 2026), more than everything else together.
const OWN = ["hometron-fleet-check", "watchtron-prober"];
const since = new Date(Date.now() - days * 86400000).toISOString();
const filter = [
  `resource.type="cloud_run_revision"`,
  `resource.labels.service_name="chomptron"`,
  `timestamp>="${since}"`,
  `httpRequest.requestMethod="GET"`,
  ...OWN.map((ua) => `NOT httpRequest.userAgent:"${ua}"`),
].join(" AND ");

async function requests() {
  const out = [];
  let pageToken;
  do {
    const res = await fetch("https://logging.googleapis.com/v2/entries:list", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        resourceNames: [`projects/${PROJECT}`],
        filter,
        pageSize: 1000,
        pageToken,
      }),
    });
    const data = await res.json();
    if (data.error) throw new Error(data.error.message);
    for (const e of data.entries ?? [])
      if (e.httpRequest) out.push({ ...e.httpRequest, timestamp: e.timestamp });
    pageToken = data.nextPageToken;
  } while (pageToken);
  return out;
}

// The pages a person reads. Everything else is the app's files, the API, or a scanner.
const PAGE = /^\/(plans(\/[a-z0-9-]+)?|privacy)?$/;

const BOTS = [
  ["Googlebot", /Googlebot|Google-InspectionTool|GoogleOther/i],
  ["Bingbot", /bingbot|BingPreview/i],
  [
    "OpenAI (GPTBot, search, ChatGPT-User)",
    /GPTBot|OAI-SearchBot|ChatGPT-User/i,
  ],
  [
    "Anthropic (ClaudeBot, Claude-User)",
    /ClaudeBot|Claude-User|Claude-SearchBot|anthropic/i,
  ],
  ["Perplexity", /Perplexity/i],
  ["Apple", /Applebot/i],
  ["DuckDuckGo", /DuckDuckBot|DuckAssistBot/i],
  // Monitors, scanners and directory probes, plus browsers too old for a person to still run
  // (Chrome before 140, iOS 13.2.3): scrapers pose as old browsers.
  [
    "other bots",
    /bot|crawl|spider|slurp|fetch|curl|python|go-http|node|headless|monitor|scanner|probe|preview|Chrome\/([1-9]\d|1[0-3]\d)\.|iPhone OS 13_2_3 /i,
  ],
];

const SOURCES = [
  ["Google", /(^|\.)google\./],
  ["Bing", /(^|\.)bing\.com$/],
  ["ChatGPT", /(^|\.)(chatgpt\.com|openai\.com)$/],
  ["Claude", /(^|\.)claude\.ai$/],
  ["Perplexity", /(^|\.)perplexity\.ai$/],
  ["DuckDuckGo", /(^|\.)duckduckgo\.com$/],
];

function sourceOf(referer, url) {
  const utm = url.searchParams.get("utm_source");
  if (utm) for (const [name, re] of SOURCES) if (re.test(utm)) return name;
  if (!referer) return "direct / unknown";
  let host;
  try {
    host = new URL(referer).hostname;
  } catch {
    return "direct / unknown";
  }
  if (host === "chomptron.com" || host === "www.chomptron.com")
    return "within the site";
  for (const [name, re] of SOURCES) if (re.test(host)) return name;
  return `other: ${host}`;
}

const tally = (map, key) => map.set(key, (map.get(key) ?? 0) + 1);
const print = (title, map, limit = 15) => {
  console.log(`\n${title}`);
  const rows = [...map].sort((a, b) => b[1] - a[1]).slice(0, limit);
  if (rows.length === 0) console.log("  (none)");
  for (const [k, n] of rows) console.log(`  ${String(n).padStart(5)}  ${k}`);
};

const all = await requests();
const sources = new Map();
const bots = new Map();
const pages = new Map();
const perDay = new Map();
let views = 0;
let shell = 0;
let other = 0;

for (const r of all) {
  let url;
  try {
    url = new URL(r.requestUrl);
  } catch {
    continue;
  }
  const status = Number(r.status);
  if (!PAGE.test(url.pathname) || (status !== 200 && status !== 304)) {
    other++;
    continue;
  }
  // The service worker fetches the app shell when it installs or updates: not a person reading.
  if (/\/sw\.js$/.test(r.referer ?? "")) {
    shell++;
    continue;
  }
  const bot = BOTS.find(([, re]) => re.test(r.userAgent ?? ""));
  if (bot) {
    tally(bots, bot[0]);
    continue;
  }
  views++;
  tally(sources, sourceOf(r.referer, url));
  tally(pages, url.pathname);
  tally(perDay, r.timestamp.slice(0, 10));
}

console.log(
  `chomptron traffic, last ${days} day${days === 1 ? "" : "s"} (from ${since.slice(0, 16)} UTC)`,
);
console.log(
  `page views by people: ${views}   (log entries read: ${all.length}, own monitoring left out)`,
);
console.log(`service worker shell fetches: ${shell}`);
console.log(`other requests (app files, API, missing pages): ${other}`);
print("Where visits came from", sources);
print("Top pages", pages);
print("Page views per day (UTC)", new Map([...perDay].sort()), 31);
print("Crawler requests", bots);
console.log("\nPlans made and cooks: scripts/usage.sh");
