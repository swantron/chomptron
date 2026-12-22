// Emptying Recently deleted (trash.js) against the emulators, with the Admin SDK the server uses:
// `npm run test:rules` runs it after the rules tests.
process.env.FIRESTORE_EMULATOR_HOST ||= "127.0.0.1:8085";
process.env.FIREBASE_STORAGE_EMULATOR_HOST ||= "127.0.0.1:9199";

const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const { getStorage } = require("firebase-admin/storage");
const { purgeTrash } = require("../trash");

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2027, 0, 31);
const app = initializeApp({ projectId: "demo-chomptron" }, "purge-test");
const db = getFirestore(app, "recipes");
const bucket = getStorage(app).bucket("chomptron-recipe-photos");

async function recipe(uid, id, deleted) {
  await db.doc(`boxes/${uid}/recipes/${id}`).set({
    schema: 1,
    name: id,
    deleted,
  });
  await db.doc(`boxes/${uid}/plans/${id}`).set({ recipeIds: [id] });
  await bucket
    .file(`boxes/${uid}/recipes/${id}/original/0.jpg`)
    .save(Buffer.from("jpeg"), { contentType: "image/jpeg" });
}

const exists = async (path) => (await db.doc(path).get()).exists;
const photo = async (uid, id) =>
  (await bucket.file(`boxes/${uid}/recipes/${id}/original/0.jpg`).exists())[0];

before(async () => {
  await db.recursiveDelete(db.collection("boxes"));
  await bucket.deleteFiles({ prefix: "boxes/" });
  for (const uid of ["ana", "ben"]) {
    await db.doc(`boxes/${uid}`).set({ memberIds: [uid] });
  }
  await recipe("ana", "old", { at: NOW - 31 * DAY, by: "ana" });
  await recipe("ana", "recent", { at: NOW - 29 * DAY, by: "ana" });
  await recipe("ana", "kept", null);
  await recipe("ben", "old", { at: NOW - 90 * DAY, by: "ben" });
});

test("a recipe deleted over 30 days ago goes, with its photos and plan; nothing else does", async () => {
  assert.equal(await purgeTrash({ db, bucket, now: NOW }), 2);
  for (const uid of ["ana", "ben"]) {
    assert.equal(await exists(`boxes/${uid}/recipes/old`), false);
    assert.equal(await exists(`boxes/${uid}/plans/old`), false);
    assert.equal(await photo(uid, "old"), false);
    assert.equal(await exists(`boxes/${uid}`), true);
  }
  for (const id of ["recent", "kept"]) {
    assert.equal(await exists(`boxes/ana/recipes/${id}`), true);
    assert.equal(await exists(`boxes/ana/plans/${id}`), true);
    assert.equal(await photo("ana", id), true);
  }
  // Run again, nothing left to do.
  assert.equal(await purgeTrash({ db, bucket, now: NOW }), 0);
});
