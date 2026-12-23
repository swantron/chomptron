// Back up and restore: every recipe in one zip, so the collection outlasts this browser and
// chomptron itself. The zip holds recipes.json (the records as the app keeps them, with a
// schema number), the photos each recipe was read from under photos/, and a plain .txt for
// each recipe under recipes/: the citation, the recipe as written with the cook's marks
// beside the printed values, their own steps and the cook log, readable with no software.
//
// Restore reads the same zip (or the JSON an older export wrote) and adds what isn't here
// already. It never replaces a recipe that's here: the one here may be newer.
//
// The zip is written by hand, stored (photos are already JPEGs, text is small), so there's no
// library to load. Reading also takes deflated entries, for a zip someone opened and re-saved.

const SCHEMA = 1;
const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

// ---------- Zip ----------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosStamp(when) {
  const year = Math.max(1980, when.getFullYear());
  return {
    time:
      (when.getHours() << 11) |
      (when.getMinutes() << 5) |
      Math.floor(when.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate(),
  };
}

// files: [{ name, bytes: Uint8Array }]. Names are UTF-8 (flag bit 11).
function zipFiles(files, when = new Date()) {
  const encoder = new TextEncoder();
  const stamp = dosStamp(when);
  const locals = [];
  const centrals = [];
  let offset = 0;
  files.forEach((file) => {
    const name = encoder.encode(file.name);
    const data = file.bytes;
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true);
    local.setUint16(8, 0, true);
    local.setUint16(10, stamp.time, true);
    local.setUint16(12, stamp.date, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);
    locals.push(new Uint8Array(local.buffer), name, data);
    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    central.setUint16(6, 20, true);
    central.setUint16(8, 0x0800, true);
    central.setUint16(10, 0, true);
    central.setUint16(12, stamp.time, true);
    central.setUint16(14, stamp.date, true);
    central.setUint32(16, crc, true);
    central.setUint32(20, data.length, true);
    central.setUint32(24, data.length, true);
    central.setUint16(28, name.length, true);
    central.setUint32(42, offset, true);
    centrals.push(new Uint8Array(central.buffer), name);
    offset += 30 + name.length + data.length;
  });
  const centralSize = centrals.reduce((sum, part) => sum + part.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  const parts = [...locals, ...centrals, new Uint8Array(end.buffer)];
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  parts.forEach((part) => {
    out.set(part, at);
    at += part.length;
  });
  return out;
}

async function inflate(bytes) {
  const stream = new Blob([bytes])
    .stream()
    .pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// Reads the central directory, so sizes are right even when a writer used data descriptors.
async function unzipFiles(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error("Not a zip file.");
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const decoder = new TextDecoder();
  const files = [];
  for (let n = 0; n < count; n++) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error("Bad zip.");
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    at += 46 + nameLength + extraLength + commentLength;
    if (name.endsWith("/")) continue;
    const start =
      local +
      30 +
      view.getUint16(local + 26, true) +
      view.getUint16(local + 28, true);
    const raw = bytes.subarray(start, start + size);
    if (method === 0) files.push({ name, bytes: raw });
    else if (method === 8) files.push({ name, bytes: await inflate(raw) });
  }
  return files;
}

// ---------- Base64 (the photo store keeps pictures as base64) ----------

function bytesOf(base64) {
  const binary = atob(String(base64 || ""));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function base64OfBytes(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

// ---------- The text copy ----------

function dayText(day) {
  const match = String(day || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return "";
  return `${MONTHS[Number(match[2]) - 1]} ${Number(match[3])}, ${match[1]}`;
}

function fileSlug(name) {
  return (
    String(name || "recipe")
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 50) || "recipe"
  );
}

function plainName(record) {
  return (
    String((record && record.recipeName) || "")
      .replace(/\*\*/g, "")
      .replace(/^recipe name\s*:\s*/i, "")
      .trim() || "Recipe"
  );
}

function siteName(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function citation(book, photoCount) {
  const saved = dayText(book.savedAt);
  const on = saved ? ` on ${saved}` : "";
  const lines = [];
  if (book.sharedAt)
    lines.push(`Shared with you on ${dayText(book.sharedAt)}.`);
  const url = webLink(book.url);
  if (url) {
    lines.push(`From ${siteName(url) || "the web"}${on}: ${url}`);
  } else if (book.kind === "photo") {
    lines.push(
      photoCount
        ? `Read from a photo${on}. The photo is in the photos folder.`
        : `Read from a photo${on}.`,
    );
  } else if (book.kind === "example") {
    lines.push("Chomptron's example recipe.");
  } else {
    lines.push(`Pasted${on}.`);
  }
  return lines;
}

// One line as written, each marked value beside the printed one, then the line's notes.
function markedLine(lines, marks, index, Book) {
  const text = Book.segmentsOf(lines, marks, index)
    .map((part) => {
      const mark = part.mark;
      if (!mark || mark.value === part.text) return part.text;
      // A reading mark fixes a word the photo was read wrong: it is what the card says.
      if (mark.kind === "reading") return mark.value;
      return `${part.text} [${mark.ink === "pen" ? "we use" : "trying"}: ${mark.value}]`;
    })
    .join("");
  const notes = marks
    .filter((mark) => mark.line === index && mark.note)
    .map((mark) => `    Note: ${mark.note}`);
  return [text, ...notes];
}

function cookText(cook) {
  const parts = [dayText(cook.day) || "A cook"];
  if (cook.people) parts.push(`for ${cook.people}`);
  parts.push(cook.timed ? "timed with chomptron" : "made by heart");
  let line = parts.join(", ");
  if (typeof cook.late === "number" && cook.timed) {
    line +=
      cook.late > 2
        ? `, dinner ${cook.late} min late`
        : cook.late < -2
          ? `, dinner ${-cook.late} min early`
          : ", dinner on time";
  }
  const verdict = { keeper: " A keeper.", fine: " Fine.", miss: " A miss." }[
    cook.verdict
  ];
  const next = cook.next
    ? ` Next time: ${String(cook.next).replace(/[.\s]+$/, "")}.`
    : "";
  return `- ${line}.${verdict || ""}${next}`;
}

// The recipe as a person reads it, with nothing but a text editor.
// A plan with no recipe behind it reads as the app's plan text (planAsText, in the page).
function recipeText(
  record,
  photoCount = 0,
  Book = globalThis.ChompBook,
  planText = globalThis.planAsText,
) {
  const out = [plainName(record)];
  const book = record.book;
  if (book && typeof book.text === "string") {
    out.push(...citation(book, photoCount), "");
    const lines = Book.parseBook(book.text);
    const marks = Book.normalizeMarks(record.bookMarks, lines);
    lines.forEach((line, index) => {
      if (index === 0 && line.kind === "title") return;
      if (line.kind === "heading" && out[out.length - 1] !== "") out.push("");
      out.push(...markedLine(lines, marks, index, Book));
    });
    if (marks.some((mark) => mark.value && mark.kind !== "reading")) {
      out.push(
        "",
        "[we use: …] is how this kitchen cooks it; [trying: …] is being tried.",
      );
    }
  } else {
    const plan = record.chart && Array.isArray(record.chart.steps);
    if (plan && typeof planText === "function") {
      out.push("", planText(record.chart));
    } else if (plan && record.chart.summary) out.push("", record.chart.summary);
    if (plan && typeof planText !== "function" && record.chart.steps.length) {
      out.push("", "Steps:");
      [...record.chart.steps]
        .sort((a, b) => (a.startMinute || 0) - (b.startMinute || 0))
        .forEach((step) =>
          out.push(
            `- ${step.name}${step.durationMinutes ? ` (${step.durationMinutes} min)` : ""}`,
          ),
        );
    } else if (typeof record.recipe === "string") {
      out.push("", record.recipe.replace(/\*\*/g, "").trim());
    }
  }
  const adds = Array.isArray(record.bookAdds) ? record.bookAdds : [];
  if (adds.length) {
    out.push("", "Our own steps (not in the recipe):");
    adds.forEach((step) => out.push(`- ${step}`));
  }
  const cooks = Array.isArray(record.cooks) ? record.cooks : [];
  if (cooks.length) {
    out.push(
      "",
      `Made ${cooks.length === 1 ? "once" : cooks.length === 2 ? "twice" : `${cooks.length} times`}:`,
    );
    cooks.forEach((cook) => out.push(cookText(cook)));
  }
  return `${out.join("\n").replace(/\n{3,}/g, "\n\n")}\n`;
}

// ---------- The backup ----------

function photoExtension(mimeType) {
  return { "image/png": "png", "image/webp": "webp" }[mimeType] || "jpg";
}

// records: as localStorage keeps them. photos: Map of record id → [{ mimeType, data }].
function backupFiles(records, photos = new Map(), when = new Date()) {
  const encoder = new TextEncoder();
  const used = new Set();
  const files = [];
  const kept = records.map((record) => {
    let slug = fileSlug(plainName(record));
    while (used.has(slug)) slug = `${slug}-${used.size}`;
    used.add(slug);
    const images = photos.get(String(record.id)) || [];
    const paths = images.map((image, n) => {
      const path = `photos/${slug}-${n + 1}.${photoExtension(image.mimeType)}`;
      files.push({ name: path, bytes: bytesOf(image.data) });
      return { path, mimeType: image.mimeType || "image/jpeg" };
    });
    files.push({
      name: `recipes/${slug}.txt`,
      bytes: encoder.encode(recipeText(record, images.length)),
    });
    return paths.length ? { ...record, photos: paths } : record;
  });
  const manifest = {
    app: "chomptron",
    schema: SCHEMA,
    exportedAt: when.toISOString(),
    recipes: kept,
  };
  files.unshift({
    name: "recipes.json",
    bytes: encoder.encode(JSON.stringify(manifest, null, 2)),
  });
  return files;
}

// ---------- Restore ----------

function text(value, max) {
  return typeof value === "string" ? value.slice(0, max) : "";
}

function day(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value)) ? value : null;
}

function webLink(raw) {
  try {
    const url = new URL(String(raw || ""));
    return /^https?:$/.test(url.protocol) ? url.toString() : null;
  } catch {
    return null;
  }
}

// A record from a file, cut down to the fields the app keeps, each of the right type. The
// app normalizes marks, cooks and the plan again when it opens a recipe.
function cleanRecord(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = String(raw.id || "")
    .replace(/[^0-9A-Za-z_-]/g, "")
    .slice(0, 40);
  if (!id) return null;
  const rawBook = raw.book && typeof raw.book === "object" ? raw.book : null;
  const book =
    rawBook && text(rawBook.text, 30000).trim()
      ? {
          kind: ["link", "photo", "paste", "example"].includes(rawBook.kind)
            ? rawBook.kind
            : "paste",
          text: text(rawBook.text, 30000),
          url: webLink(rawBook.url),
          savedAt: day(rawBook.savedAt),
          ...(day(rawBook.sharedAt) ? { sharedAt: rawBook.sharedAt } : {}),
        }
      : null;
  const chart =
    raw.chart && typeof raw.chart === "object" && Array.isArray(raw.chart.steps)
      ? raw.chart
      : null;
  const recipe = text(raw.recipe, 40000);
  if (!book && !chart && !recipe.trim()) return null;
  const stamp = new Date(raw.timestamp);
  const list = (value) => (Array.isArray(value) ? value : []);
  const object = (value) =>
    value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return {
    id,
    ingredients: text(raw.ingredients, 2000),
    recipe,
    recipeName: text(raw.recipeName, 200) || "Recipe",
    timestamp: Number.isNaN(stamp.getTime())
      ? new Date().toISOString()
      : stamp.toISOString(),
    favorite: raw.favorite === true,
    shelf: text(raw.shelf, 60),
    rating: Number(raw.rating) || 0,
    servingSize: Number(raw.servingSize) || null,
    dietaryPreferences: object(raw.dietaryPreferences),
    chart,
    // A backup restores a recipe, not a cook in progress.
    guideStage: chart ? "plan" : null,
    startedAt: null,
    leftAt: null,
    marks: {},
    log: {},
    book,
    bookMarks: list(raw.bookMarks).slice(0, 200),
    bookAdds: list(raw.bookAdds)
      .map((step) => text(step, 300))
      .filter(Boolean)
      .slice(0, 20),
    have: list(raw.have).filter(Number.isInteger),
    cooks: list(raw.cooks)
      .filter((cook) => cook && typeof cook === "object" && day(cook.day))
      .slice(0, 50),
    batch: Number(raw.batch) || 1,
    marksPlanned: text(raw.marksPlanned, 20000),
    request:
      raw.request && typeof raw.request === "object" ? raw.request : null,
  };
}

// The records a file holds, and the photos for each by record id. Takes this zip or the JSON
// list an older export wrote.
async function readBackup(bytes) {
  const decoder = new TextDecoder();
  let manifest;
  let files = [];
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    files = await unzipFiles(bytes);
    const entry = files.find((file) => file.name === "recipes.json");
    if (!entry) throw new Error("That zip isn't a chomptron backup.");
    manifest = JSON.parse(decoder.decode(entry.bytes));
  } else {
    manifest = JSON.parse(decoder.decode(bytes));
  }
  const rawRecords = Array.isArray(manifest)
    ? manifest
    : manifest && Array.isArray(manifest.recipes)
      ? manifest.recipes
      : null;
  if (!rawRecords) throw new Error("That file isn't a chomptron backup.");
  if (!Array.isArray(manifest) && Number(manifest.schema) > SCHEMA) {
    throw new Error("That backup is from a newer chomptron. Reload, then try.");
  }
  const byName = new Map(files.map((file) => [file.name, file.bytes]));
  const photos = new Map();
  const records = [];
  rawRecords.forEach((raw) => {
    const record = cleanRecord(raw);
    if (!record) return;
    records.push(record);
    const images = (Array.isArray(raw.photos) ? raw.photos : [])
      .filter((photo) => photo && byName.has(photo.path))
      .map((photo) => ({
        mimeType: /^image\/(jpeg|png|webp)$/.test(photo.mimeType)
          ? photo.mimeType
          : "image/jpeg",
        data: base64OfBytes(byName.get(photo.path)),
      }));
    if (images.length) photos.set(record.id, images);
  });
  return { records, photos };
}

// What restoring adds: records Your recipes doesn't have, by id or by the same recipe text,
// newest first, up to a limit if one is given (an account has none).
function mergeRecords(existing, incoming, limit = Infinity) {
  const ids = new Set(existing.map((record) => String(record.id)));
  const texts = new Set(
    existing.filter((r) => r.book && r.book.text).map((r) => r.book.text),
  );
  const fresh = [];
  let same = 0;
  incoming.forEach((record) => {
    if (ids.has(record.id) || (record.book && texts.has(record.book.text))) {
      same += 1;
      return;
    }
    ids.add(record.id);
    if (record.book) texts.add(record.book.text);
    fresh.push(record);
  });
  const room = Math.max(0, limit - existing.length);
  const added = fresh
    .sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)))
    .slice(0, room);
  const list = [...existing, ...added].sort((a, b) =>
    String(b.timestamp).localeCompare(String(a.timestamp)),
  );
  return { list, added, same, over: fresh.length - added.length };
}

const ChompBackup = {
  SCHEMA,
  crc32,
  zipFiles,
  unzipFiles,
  recipeText,
  backupFiles,
  cleanRecord,
  readBackup,
  mergeRecords,
};

if (typeof module === "object" && module.exports) {
  module.exports = ChompBackup;
}
globalThis.ChompBackup = ChompBackup;

// ---------- In the page (called from index.html and app.js) ----------

// Every recipe, its photos and a text copy, as one zip the person keeps.
async function backUpRecipes() {
  const records = RecipeManager.getRecipes();
  if (!records.length) {
    showToast("No recipes to back up yet.");
    return;
  }
  const photos = new Map();
  for (const record of records) {
    if (record.book && record.book.kind === "photo") {
      const images = await PhotoStore.get(record.id);
      if (images.length) photos.set(String(record.id), images);
    }
  }
  const now = new Date();
  const zip = zipFiles(backupFiles(records, photos, now), now);
  const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const name = `chomptron-recipes-${stamp}.zip`;
  const blob = new Blob([zip], { type: "application/zip" });
  // On a phone the share sheet sends it straight to Files, iCloud or Drive, off the phone. A
  // browser that won't share a zip (Chrome shares only some types) downloads it instead.
  const file = new File([blob], name, { type: "application/zip" });
  const phone = window.matchMedia && matchMedia("(pointer: coarse)").matches;
  let shared = false;
  if (phone && navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: "Chomptron recipes" });
      shared = true;
    } catch (error) {
      if (error && error.name === "AbortError") return;
    }
  }
  if (!shared) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }
  localStorage.setItem("chomptron_backed_up", now.toISOString());
  renderBackupNote();
  showToast(
    `${shared ? "Backed up" : `Saved ${name}`}: ${records.length} recipe${records.length === 1 ? "" : "s"}${photos.size ? " and their photos" : ""}.${shared ? "" : " Keep a copy off this device."}`,
  );
}

async function restoreRecipes(input) {
  const file = input.files && input.files[0];
  input.value = "";
  if (!file) return;
  try {
    const { records, photos } = await readBackup(
      new Uint8Array(await file.arrayBuffer()),
    );
    const existing = RecipeManager.getRecipes();
    const { list, added, same } = mergeRecords(existing, records);
    if (!added.length) {
      showToast("Every recipe in that backup is already here.");
      return;
    }
    RecipeManager.write(list);
    for (const record of added) {
      if (photos.has(record.id)) {
        await PhotoStore.put(record.id, photos.get(record.id));
      }
    }
    renderHistory();
    const parts = [
      `Restored ${added.length} recipe${added.length === 1 ? "" : "s"}.`,
    ];
    if (same)
      parts.push(`${same} ${same === 1 ? "was" : "were"} already here.`);
    if (!RecipeManager.signedIn()) parts.push("Sign in to keep them.");
    showToast(parts.join(" "));
  } catch (error) {
    showToast(
      error instanceof SyntaxError
        ? "That file couldn't be read as a backup."
        : error.message || "That file couldn't be read as a backup.",
    );
  }
}

// When the last backup was, under the buttons: a backup a person forgot is no backup.
function renderBackupNote(count = RecipeManager.getRecipes().length) {
  const note = document.getElementById("backupNote");
  if (!note) return;
  if (!count) {
    note.textContent = "Have a backup file? Restore it here.";
    return;
  }
  if (RecipeManager.signedIn()) {
    note.textContent =
      "Your account keeps every recipe. A backup is one file you keep yourself: every recipe, its photos and a copy you can read anywhere.";
    return;
  }
  const last = new Date(localStorage.getItem("chomptron_backed_up") || "");
  note.textContent = Number.isNaN(last.getTime())
    ? "No backup yet. One file holds every recipe, its photos, and a copy you can read anywhere."
    : `Last backed up ${MONTHS[last.getMonth()]} ${last.getDate()}, ${last.getFullYear()}.`;
}
