// Accounts and storage. Signed in, every recipe lives in the person's box in Firestore
// (boxes/{uid}/recipes/{id}), its photos in Cloud Storage, and its plan beside it
// (boxes/{uid}/plans/{id}); they open on any device the person signs in on. Signed out, the
// page still works, but what it makes lasts only until the tab closes: saving needs an account.
//
// The rest of the app keeps its one record shape (RecipeManager in app.js). This file splits a
// record into the stored model and puts it back together: the recipe (the original, written
// once; the name; the cook's marks, steps and log; the pantry check) and the plan, a working
// copy. Writes are fire-and-forget, as in drivetron: with the offline cache a write in a dead
// zone queues and lands later, and the listeners show it at once. Each save sends only the
// fields that changed, and each mark and cook is its own field, so two devices writing at once
// keep both.

const CloudModel = (() => {
  const KINDS = { link: "page", paste: "paste", photo: "photo" };

  function hostOf(url) {
    try {
      return new URL(url).hostname.replace(/^www\./, "");
    } catch {
      return null;
    }
  }

  // A short hash of the text marks were written against, so a mark can tell if it moved.
  function textHash(text) {
    let hash = 0x811c9dc5;
    const value = String(text || "");
    for (let i = 0; i < value.length; i++) {
      hash ^= value.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(16).padStart(8, "0");
  }

  function photoPath(uid, id, index) {
    return `boxes/${uid}/recipes/${id}/original/${index}.jpg`;
  }

  // Written once, when the recipe is first stored. A recipe with no book (a drafted meal, a
  // menu) is a draft: chomptron wrote it, so there's nothing to check it against.
  function originalOf(record, uid, photos = []) {
    const book =
      record.book && typeof record.book.text === "string" ? record.book : null;
    if (!book) {
      return {
        kind: "draft",
        text: "",
        photos: [],
        cite: null,
        capturedAt: String(record.timestamp || ""),
        capturedBy: uid,
        book: null,
      };
    }
    const kind = KINDS[book.kind] || "paste";
    const rest = { ...book };
    delete rest.text;
    return {
      kind,
      // A photo's original is the picture; what was read from it is the reading.
      text: kind === "photo" ? "" : book.text,
      photos: photos.map((image, index) => ({
        path: photoPath(uid, record.id, index),
        type: image.mimeType || "image/jpeg",
        bytes: Math.round((String(image.data || "").length * 3) / 4),
      })),
      cite: book.url ? { url: book.url, site: hostOf(book.url) } : null,
      capturedAt: book.savedAt || String(record.timestamp || ""),
      capturedBy: uid,
      book: rest,
    };
  }

  function byId(list, key, uid) {
    const map = {};
    for (const entry of Array.isArray(list) ? list : []) {
      if (!entry || entry[key] === undefined || entry[key] === null) continue;
      map[String(entry[key])] = { ...entry, by: entry.by || uid };
    }
    return map;
  }

  // The fields of a recipe that change after it's stored, each as it would be written.
  function liveFields(record, uid) {
    const book =
      record.book && typeof record.book.text === "string" ? record.book : null;
    const cooks = Array.isArray(record.cooks) ? record.cooks : [];
    return {
      name: String(record.recipeName || "Untitled Recipe"),
      reading:
        book && book.kind === "photo"
          ? { text: book.text, hash: textHash(book.text), rev: 1 }
          : null,
      marks: byId(
        (record.bookMarks || []).map((mark) => ({
          ...mark,
          readingHash: book ? textHash(book.text) : null,
        })),
        "id",
        uid,
      ),
      steps: (record.bookAdds || []).map((text) => ({
        text: String(text),
        by: uid,
      })),
      cooks: byId(cooks, "at", uid),
      have: Array.isArray(record.have) ? record.have : [],
      // A star is personal, even in a shared box.
      starredBy: record.favorite ? { [uid]: true } : {},
      // Where it's kept, like the cookbook it came from. Apart from the text, which stays
      // as printed.
      shelf: String(record.shelf || "").slice(0, 60),
      batch: record.batch || 1,
      stats: {
        cooks: cooks.length,
        lastCookedAt: cooks.length ? cooks[0].day || null : null,
        marks: (record.bookMarks || []).length,
      },
      // The parts of the record from before books, kept so it opens the same.
      extra: {
        ingredients: String(record.ingredients || ""),
        recipe: String(record.recipe || ""),
        rating: record.rating || 0,
        servingSize: record.servingSize || null,
        dietaryPreferences: record.dietaryPreferences || {},
      },
    };
  }

  function recipeDoc(record, uid, photos = []) {
    const created = Date.parse(record.timestamp);
    return {
      schema: 1,
      localId: String(record.id),
      original: originalOf(record, uid, photos),
      createdAt: Number.isFinite(created) ? created : Number(record.id) || 0,
      deleted: null,
      ...liveFields(record, uid),
    };
  }

  // The plan and the cook under way. Stored as one JSON string: a plan holds lists of lists,
  // which Firestore can't, and it's a working copy that's rewritten whole anyway.
  function planState(record) {
    if (!record.chart) return null;
    return JSON.stringify({
      chart: record.chart,
      guideStage: record.guideStage || null,
      startedAt: record.startedAt || null,
      marks: record.marks || {},
      log: record.log || {},
      marksPlanned: record.marksPlanned || "",
      request: record.request || null,
      leftAt: record.leftAt || null,
    });
  }

  const sortMarks = (a, b) => a.line - b.line || a.start - b.start;

  // A stored recipe (and its plan) as the record the app works with.
  function toRecord(id, doc, plan, uid) {
    const original = doc.original || {};
    const extra = doc.extra || {};
    let book = null;
    if (original.kind && original.kind !== "draft") {
      book = {
        ...(original.book || {}),
        text:
          original.kind === "photo"
            ? (doc.reading && doc.reading.text) || ""
            : original.text || "",
      };
    }
    const strip = (entry) => {
      const copy = { ...entry };
      delete copy.by;
      delete copy.readingHash;
      return copy;
    };
    let state = {};
    try {
      state = plan && plan.state ? JSON.parse(plan.state) : {};
    } catch {
      state = {};
    }
    return {
      id: String(doc.localId || id),
      ingredients: extra.ingredients || "",
      recipe: extra.recipe || "",
      recipeName: doc.name || "Untitled Recipe",
      timestamp: new Date(doc.createdAt || Number(id) || 0).toISOString(),
      favorite: Boolean(doc.starredBy && doc.starredBy[uid]),
      shelf: typeof doc.shelf === "string" ? doc.shelf : "",
      rating: extra.rating || 0,
      servingSize: extra.servingSize || null,
      dietaryPreferences: extra.dietaryPreferences || {},
      book,
      bookMarks: Object.values(doc.marks || {})
        .map(strip)
        .sort(sortMarks),
      bookAdds: (doc.steps || []).map((step) => step.text),
      cooks: Object.values(doc.cooks || {})
        .map(strip)
        .sort((a, b) => b.at - a.at),
      have: doc.have || [],
      batch: doc.batch || 1,
      chart: state.chart || null,
      guideStage: state.guideStage || null,
      startedAt: state.startedAt || null,
      marks: state.marks || {},
      log: state.log || {},
      marksPlanned: state.marksPlanned || "",
      request: state.request || null,
      leftAt: state.leftAt || null,
      photoPaths: (original.photos || []).map((photo) => photo.path),
      ownerUid: uid,
    };
  }

  // What to send to bring a stored recipe from `before` (its fields as last sent or read) to
  // `after`: [field path, value] pairs. A mark, cook or star is its own path, so a change to one
  // never rewrites another; a removed one is `undefined` (deleteField).
  function diff(before, after) {
    const changes = [];
    for (const [field, value] of Object.entries(after)) {
      if (field === "marks" || field === "cooks" || field === "starredBy") {
        const old = (before && before[field]) || {};
        for (const [key, entry] of Object.entries(value)) {
          if (JSON.stringify(old[key]) !== JSON.stringify(entry)) {
            changes.push([[field, key], entry]);
          }
        }
        for (const key of Object.keys(old)) {
          if (!(key in value)) changes.push([[field, key], undefined]);
        }
      } else if (
        !before ||
        JSON.stringify(before[field]) !== JSON.stringify(value)
      ) {
        changes.push([[field], value]);
      }
    }
    return changes;
  }

  return {
    originalOf,
    liveFields,
    recipeDoc,
    planState,
    toRecord,
    diff,
    textHash,
    photoPath,
  };
})();

if (typeof module === "object" && module.exports) {
  module.exports = CloudModel;
}
globalThis.CloudModel = CloudModel;

// ---------- In the page ----------

const Cloud = (() => {
  if (typeof window === "undefined") return null;

  const CONFIG = {
    apiKey: "AIzaSyBxXIVeAl5KK3jeslT7BJHOoPmCiR-8QQM",
    authDomain: "chomptron.firebaseapp.com",
    projectId: "chomptron",
    storageBucket: "chomptron-recipe-photos",
    messagingSenderId: "774854504205",
    appId: "1:774854504205:web:988a705bfd6ed6d94b8a44",
  };
  // reCAPTCHA Enterprise, for App Check: only chomptron.com may use the database.
  const APP_CHECK_KEY = "6LdD-UwuAAAAAMtPmZaE_34mc4_ck1N_c6KAysnj";
  const DATABASE = "recipes";
  const EMAIL_KEY = "chomptron_signin_email";
  // Local copies of the app talk to the emulators (npm run emulators), never the real data.
  const LOCAL = ["localhost", "127.0.0.1"].includes(location.hostname);

  let fb = null;
  let auth = null;
  let db = null;
  let storage = null;
  let user = null;
  let known = false;
  let stops = [];
  const watchers = new Set();
  // Per recipe, its fields as last sent or read, so a save sends only what changed.
  const sent = new Map();
  const sentPlans = new Map();
  const stored = new Set();
  const queued = new Set();
  const photosWaiting = new Map();
  let flushTimer = null;

  function notify(event) {
    for (const watcher of watchers) {
      try {
        watcher(event);
      } catch (error) {
        console.warn("Cloud watcher:", error);
      }
    }
  }

  // A save that failed is told to the server, which alerts on it: what was being saved and
  // Firebase's error code, nothing of the recipe. Once per kind of failure per page, so a
  // broken save doesn't send one for every change.
  const reported = new Set();
  function reportFailure(where, error) {
    const code = String((error && error.code) || "unknown").slice(0, 60);
    const key = `${where}:${code}`;
    if (reported.has(key)) return;
    reported.add(key);
    const body = JSON.stringify({ type: "save_failed", where, code });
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
      // Reporting is best effort; the person already sees the failure.
    }
  }

  function failed(where, error, id) {
    reportFailure(where, error);
    notify({ type: "write-failed", error, id });
  }

  function start() {
    if (fb || !window.ChompFirebase) return Boolean(fb);
    fb = window.ChompFirebase;
    const app = fb.initializeApp(
      LOCAL ? { ...CONFIG, projectId: "demo-chomptron" } : CONFIG,
    );
    if (!LOCAL) {
      try {
        fb.initializeAppCheck(app, {
          provider: new fb.ReCaptchaEnterpriseProvider(APP_CHECK_KEY),
          isTokenAutoRefreshEnabled: true,
        });
      } catch (error) {
        console.warn("App Check:", error && error.message);
      }
    }
    auth = fb.initializeAuth(app, {
      persistence: [fb.indexedDBLocalPersistence, fb.browserLocalPersistence],
      popupRedirectResolver: fb.browserPopupRedirectResolver,
    });
    let cache;
    try {
      cache = fb.persistentLocalCache({
        tabManager: fb.persistentMultipleTabManager(),
      });
    } catch {
      cache = undefined;
    }
    db = fb.initializeFirestore(
      app,
      { localCache: cache, ignoreUndefinedProperties: true },
      DATABASE,
    );
    storage = fb.getStorage(app, `gs://${CONFIG.storageBucket}`);
    if (LOCAL) {
      fb.connectAuthEmulator(auth, `http://${location.hostname}:9099`, {
        disableWarnings: true,
      });
      fb.connectFirestoreEmulator(db, location.hostname, 8085);
      fb.connectStorageEmulator(storage, location.hostname, 9199);
    }
    fb.onAuthStateChanged(auth, changeUser);
    finishEmailLink();
    window.addEventListener("online", uploadWaitingPhotos);
    return true;
  }

  // ---------- Signing in ----------

  function signInWithGoogle() {
    if (!start())
      return Promise.reject(new Error("Sign-in hasn't loaded yet."));
    return fb.signInWithPopup(auth, new fb.GoogleAuthProvider());
  }

  async function sendEmailLink(email) {
    if (!start()) throw new Error("Sign-in hasn't loaded yet.");
    await fb.sendSignInLinkToEmail(auth, email, {
      url: `${location.origin}/?signin=email`,
      handleCodeInApp: true,
    });
    localStorage.setItem(EMAIL_KEY, email);
  }

  // The link from the email. Opened on the device it was asked for, the address is remembered;
  // on another one, the page asks for it (needsEmail).
  let linkWaiting = false;
  function finishEmailLink(email) {
    if (!fb.isSignInWithEmailLink(auth, location.href))
      return Promise.resolve(false);
    const address = email || localStorage.getItem(EMAIL_KEY);
    if (!address) {
      linkWaiting = true;
      notify({ type: "needs-email" });
      return Promise.resolve(false);
    }
    return fb
      .signInWithEmailLink(auth, address, location.href)
      .then(() => {
        linkWaiting = false;
        localStorage.removeItem(EMAIL_KEY);
        history.replaceState(null, "", location.pathname);
        return true;
      })
      .catch((error) => {
        notify({ type: "link-failed", error });
        return false;
      });
  }

  function signOut() {
    return fb ? fb.signOut(auth) : Promise.resolve();
  }

  function changeUser(next) {
    const before = user ? user.uid : null;
    known = true;
    if (next && before === next.uid) return;
    stops.forEach((stop) => stop());
    stops = [];
    sent.clear();
    sentPlans.clear();
    stored.clear();
    user = next;
    notify({ type: "user", user: next, before });
    if (!next) return;
    makeBox(next);
    listen(next.uid);
  }

  // Everyone's own box, made at first sign-in; its id is their uid.
  function makeBox(next) {
    const uid = next.uid;
    fb.setDoc(
      fb.doc(db, "users", uid),
      {
        displayName: next.displayName || next.email || "",
        defaultBox: uid,
        updatedAt: fb.serverTimestamp(),
      },
      { merge: true },
    ).catch((error) => console.warn("Saving account:", error.code || error));
    const unsubscribe = fb.onSnapshot(
      fb.doc(db, "boxes", uid),
      (snap) => {
        if (snap.exists()) {
          notify({ type: "box", box: snap.data() });
          return;
        }
        if (snap.metadata.fromCache) return;
        fb.setDoc(fb.doc(db, "boxes", uid), {
          name: "My recipes",
          memberIds: [uid],
          roles: { [uid]: "owner" },
          createdBy: uid,
          createdAt: fb.serverTimestamp(),
        }).catch((error) =>
          console.warn("Making the box:", error.code || error),
        );
      },
      (error) => console.warn("Box:", error.code || error),
    );
    stops.push(unsubscribe);
  }

  // ---------- Reading ----------

  const recipeDocs = new Map();
  const planDocs = new Map();
  let firstRecipes = false;
  let firstPlans = false;

  function listen(uid) {
    recipeDocs.clear();
    planDocs.clear();
    firstRecipes = false;
    firstPlans = false;
    const changedIds = new Set();
    const publish = () => {
      if (!firstRecipes || !firstPlans) return;
      const records = [];
      const trash = [];
      for (const [id, doc] of recipeDocs) {
        const record = CloudModel.toRecord(id, doc, planDocs.get(id), uid);
        (doc.deleted ? trash : records).push(record);
      }
      const ids = [...changedIds];
      changedIds.clear();
      notify({ type: "recipes", records, trash, changed: ids });
    };
    stops.push(
      fb.onSnapshot(
        fb.collection(db, "boxes", uid, "recipes"),
        (snap) => {
          for (const change of snap.docChanges()) {
            const id = change.doc.id;
            if (change.type === "removed") {
              recipeDocs.delete(id);
              stored.delete(id);
            } else {
              const data = change.doc.data();
              recipeDocs.set(id, data);
              stored.add(id);
              // A write from this page is already on screen; one from elsewhere replaces what
              // was last sent, so the next save starts from it.
              if (!change.doc.metadata.hasPendingWrites && !queued.has(id)) {
                const fields = {};
                for (const key of Object.keys(CloudModel.liveFields({}, uid))) {
                  fields[key] = data[key];
                }
                sent.set(id, fields);
              }
            }
            if (!change.doc.metadata.hasPendingWrites) changedIds.add(id);
          }
          firstRecipes = true;
          publish();
        },
        (error) => notify({ type: "error", error }),
      ),
      fb.onSnapshot(
        fb.collection(db, "boxes", uid, "plans"),
        (snap) => {
          for (const change of snap.docChanges()) {
            const id = change.doc.id;
            if (change.type === "removed") planDocs.delete(id);
            else {
              planDocs.set(id, change.doc.data());
              if (!change.doc.metadata.hasPendingWrites && !queued.has(id)) {
                sentPlans.set(id, change.doc.data().state);
              }
            }
            if (!change.doc.metadata.hasPendingWrites) changedIds.add(id);
          }
          firstPlans = true;
          publish();
        },
        (error) => notify({ type: "error", error }),
      ),
    );
  }

  // ---------- Writing ----------

  // A record changed: send it on the next tick, so the several updates one save makes (the
  // book, then its photos) go as one write.
  function save(id) {
    if (!user) return;
    queued.add(String(id));
    if (!flushTimer) flushTimer = setTimeout(flush, 0);
  }

  async function flush() {
    flushTimer = null;
    const ids = [...queued];
    for (const id of ids) {
      queued.delete(id);
      const record = RecipeManager.getRecipes().find(
        (r) => String(r.id) === id,
      );
      if (record) await write(record);
    }
  }

  async function write(record) {
    if (!user) return;
    const uid = user.uid;
    const id = String(record.id);
    const ref = fb.doc(db, "boxes", uid, "recipes", id);
    const fields = CloudModel.liveFields(record, uid);
    if (!stored.has(id) && !sent.has(id)) {
      let photos = photosWaiting.get(id) || [];
      if (!photos.length && record.book && record.book.kind === "photo") {
        photos = await PhotoStore.get(id, { local: true });
      }
      photosWaiting.delete(id);
      const doc = CloudModel.recipeDoc(record, uid, photos);
      sent.set(id, fields);
      stored.add(id);
      fb.setDoc(ref, { ...doc, updatedAt: fb.serverTimestamp() }).catch(
        (error) => failed("recipe", error, id),
      );
      if (photos.length) uploadPhotos(id, photos);
    } else {
      const changes = CloudModel.diff(sent.get(id), fields);
      sent.set(id, fields);
      if (changes.length) {
        const args = [];
        for (const [path, value] of changes) {
          args.push(
            new fb.FieldPath(...path),
            value === undefined ? fb.deleteField() : value,
          );
        }
        args.push("updatedAt", fb.serverTimestamp());
        fb.updateDoc(ref, ...args).catch((error) =>
          failed("recipe", error, id),
        );
      }
    }
    const state = CloudModel.planState(record);
    if (state && sentPlans.get(id) !== state) {
      sentPlans.set(id, state);
      fb.setDoc(fb.doc(db, "boxes", uid, "plans", id), {
        recipeIds: [id],
        state,
        by: uid,
        updatedAt: fb.serverTimestamp(),
      }).catch((error) => failed("plan", error, id));
    }
  }

  // Deleting puts a recipe in the trash; it can be brought back from there.
  function trash(id, back = false) {
    if (!user) return;
    const ref = fb.doc(db, "boxes", user.uid, "recipes", String(id));
    fb.updateDoc(ref, {
      deleted: back ? null : { at: Date.now(), by: user.uid },
      updatedAt: fb.serverTimestamp(),
    }).catch((error) => failed("trash", error, id));
  }

  function saveSetting(name, value) {
    if (!user) return;
    fb.updateDoc(fb.doc(db, "boxes", user.uid), {
      [name]: JSON.stringify(value),
      updatedAt: fb.serverTimestamp(),
    }).catch((error) => {
      console.warn(`Saving ${name}:`, error.code || error);
      reportFailure("setting", error);
    });
  }

  // ---------- Photos ----------

  // The photos a new recipe was read from arrive a moment after the recipe: kept here so the
  // recipe is stored with their paths, as its original.
  function photosAdded(id, images) {
    if (!user || !images || !images.length) return;
    const key = String(id);
    if (stored.has(key) || sent.has(key)) uploadPhotos(key, images);
    else photosWaiting.set(key, images);
  }

  // Uploads don't queue offline the way Firestore writes do, so the photos stay in this
  // browser (PhotoStore) until each one lands, and are tried again when the signal is back.
  async function uploadPhotos(id, images) {
    if (!user) return;
    const uid = user.uid;
    let done = 0;
    for (let index = 0; index < images.length; index++) {
      const image = images[index];
      const photoRef = fb.ref(storage, CloudModel.photoPath(uid, id, index));
      try {
        await fb.uploadString(photoRef, image.data, "base64", {
          contentType: image.mimeType || "image/jpeg",
        });
        done++;
      } catch (error) {
        // A photo is written once, so a second upload is refused. But App Check, a photo over
        // the size limit and a lost sign-in are refused with the same code: it's only done if
        // the photo is there.
        if (await photoStored(photoRef)) {
          done++;
        } else {
          console.warn("Photo upload:", error.code || error);
          reportFailure("photo", error);
        }
      }
    }
    if (done === images.length) PhotoStore.markUploaded(id);
  }

  async function photoStored(photoRef) {
    try {
      await fb.getMetadata(photoRef);
      return true;
    } catch {
      return false;
    }
  }

  async function uploadWaitingPhotos() {
    if (!user) return;
    for (const record of RecipeManager.getRecipes()) {
      if (!record.photoPaths || !record.photoPaths.length) continue;
      const entry = await PhotoStore.entry(record.id);
      if (entry && !entry.uploaded && entry.images.length) {
        uploadPhotos(String(record.id), entry.images);
      }
    }
  }

  // On a device that hasn't seen them, a recipe's photos come down once and stay.
  async function downloadPhotos(record) {
    if (!user || !start() || !record || !record.photoPaths) return [];
    const images = [];
    for (const path of record.photoPaths) {
      try {
        const bytes = new Uint8Array(await fb.getBytes(fb.ref(storage, path)));
        let binary = "";
        for (let i = 0; i < bytes.length; i += 0x8000) {
          binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        }
        images.push({ mimeType: "image/jpeg", data: btoa(binary) });
      } catch (error) {
        console.warn("Photo download:", error.code || error);
        return images;
      }
    }
    return images;
  }

  return {
    start,
    signInWithGoogle,
    sendEmailLink,
    finishEmailLink,
    signOut,
    save,
    trash,
    saveSetting,
    photosAdded,
    downloadPhotos,
    uploadWaitingPhotos,
    watch: (watcher) => watchers.add(watcher),
    get user() {
      return user;
    },
    get known() {
      return known;
    },
    get linkWaiting() {
      return linkWaiting;
    },
    get local() {
      return LOCAL;
    },
    isQueued: (id) => queued.has(String(id)),
    idToken: () => (user ? user.getIdToken() : Promise.resolve(null)),
  };
})();

if (typeof window !== "undefined") window.Cloud = Cloud;
