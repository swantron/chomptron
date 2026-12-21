// Security rules against the emulators: `npm run test:rules` (needs Java and firebase-tools).
// One test per promise the rules keep.
const { test, before, after, beforeEach } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
} = require("@firebase/rules-unit-testing");

let env;
const root = path.join(__dirname, "..");

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-chomptron",
    firestore: {
      rules: fs.readFileSync(path.join(root, "firestore.rules"), "utf8"),
      host: "127.0.0.1",
      port: 8085,
    },
    storage: {
      rules: fs.readFileSync(path.join(root, "storage.rules"), "utf8"),
      host: "127.0.0.1",
      port: 9199,
    },
  });
});
after(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await env.clearStorage();
});

const as = (uid) => env.authenticatedContext(uid).firestore();
const anon = () => env.unauthenticatedContext().firestore();

function recipe(uid, overrides = {}) {
  return {
    schema: 1,
    name: "Biscuits",
    original: {
      kind: "paste",
      text: "2 cups flour",
      photos: [],
      cite: null,
      capturedAt: 1,
      capturedBy: uid,
    },
    deleted: null,
    marks: {},
    cooks: {},
    steps: [],
    createdAt: 1,
    localId: "r1",
    ...overrides,
  };
}

async function seedBox(uid, extra = {}) {
  await env.withSecurityRulesDisabled(async (context) => {
    await context
      .firestore()
      .doc(`boxes/${uid}`)
      .set({ memberIds: [uid], roles: { [uid]: "owner" }, ...extra });
  });
}

async function seedRecipe(boxId, id, data) {
  await env.withSecurityRulesDisabled(async (context) => {
    await context.firestore().doc(`boxes/${boxId}/recipes/${id}`).set(data);
  });
}

test("you can make your own box, as its only owner", async () => {
  await assertSucceeds(
    as("ann")
      .doc("boxes/ann")
      .set({
        memberIds: ["ann"],
        roles: { ann: "owner" },
        name: "Ann's recipes",
      }),
  );
});

test("no one can make a box in someone else's name, or with extra members", async () => {
  await assertFails(
    as("ann")
      .doc("boxes/bob")
      .set({ memberIds: ["ann"], roles: { ann: "owner" } }),
  );
  await assertFails(
    as("ann")
      .doc("boxes/ann")
      .set({
        memberIds: ["ann", "bob"],
        roles: { ann: "owner", bob: "editor" },
      }),
  );
});

test("members and roles never change from the browser", async () => {
  await seedBox("ann");
  await assertFails(
    as("ann")
      .doc("boxes/ann")
      .update({ memberIds: ["ann", "bob"] }),
  );
  await assertFails(
    as("ann")
      .doc("boxes/ann")
      .update({ roles: { ann: "owner", bob: "owner" } }),
  );
  await assertSucceeds(
    as("ann")
      .doc("boxes/ann")
      .update({ kitchen: { burners: 4 } }),
  );
});

test("someone else's box and its recipes can't be read or written", async () => {
  await seedBox("ann");
  await seedRecipe("ann", "r1", recipe("ann"));
  await assertFails(as("bob").doc("boxes/ann").get());
  await assertFails(as("bob").doc("boxes/ann/recipes/r1").get());
  await assertFails(as("bob").collection("boxes/ann/recipes").get());
  await assertFails(as("bob").doc("boxes/ann/recipes/r2").set(recipe("bob")));
  await assertFails(anon().doc("boxes/ann/recipes/r1").get());
});

test("a household member can read the box; a viewer can't write it", async () => {
  await seedBox("ann", {
    memberIds: ["ann", "bob", "cy"],
    roles: { ann: "owner", bob: "editor", cy: "viewer" },
  });
  await seedRecipe("ann", "r1", recipe("ann"));
  await assertSucceeds(as("bob").doc("boxes/ann/recipes/r1").get());
  await assertSucceeds(as("cy").collection("boxes/ann/recipes").get());
  await assertSucceeds(
    as("bob").doc("boxes/ann/recipes/r1").update({ name: "Grandma's" }),
  );
  await assertFails(
    as("cy").doc("boxes/ann/recipes/r1").update({ name: "Mine" }),
  );
});

test("you can save and read recipes in your own box", async () => {
  await assertSucceeds(
    as("ann").doc("boxes/ann/recipes/r1").set(recipe("ann")),
  );
  await assertSucceeds(as("ann").doc("boxes/ann/recipes/r1").get());
  await assertSucceeds(as("ann").collection("boxes/ann/recipes").get());
});

test("a recipe needs a known kind, an author who is you, and starts out of the trash", async () => {
  const db = as("ann");
  await assertFails(
    db.doc("boxes/ann/recipes/r1").set(recipe("ann", { schema: 2 })),
  );
  await assertFails(
    db
      .doc("boxes/ann/recipes/r1")
      .set(
        recipe("ann", { original: { ...recipe("ann").original, kind: "fax" } }),
      ),
  );
  await assertFails(db.doc("boxes/ann/recipes/r1").set(recipe("bob")));
  await assertFails(
    db.doc("boxes/ann/recipes/r1").set(recipe("ann", { deleted: { at: 1 } })),
  );
});

test("the original is written once", async () => {
  await seedRecipe("ann", "r1", recipe("ann"));
  const db = as("ann");
  await assertFails(
    db.doc("boxes/ann/recipes/r1").update({ "original.text": "3 cups flour" }),
  );
  await assertFails(db.doc("boxes/ann/recipes/r1").update({ createdAt: 2 }));
  await assertFails(db.doc("boxes/ann/recipes/r1").update({ localId: "r9" }));
  await assertFails(
    db.doc("boxes/ann/recipes/r1").set(
      recipe("ann", {
        name: "x",
        original: { ...recipe("ann").original, text: "new" },
      }),
    ),
  );
});

test("notes, cooks and the name change freely", async () => {
  await seedRecipe("ann", "r1", recipe("ann"));
  const db = as("ann");
  await assertSucceeds(
    db.doc("boxes/ann/recipes/r1").update({
      name: "Grandma's",
      "marks.m1": { value: "3/4 cup", by: "ann" },
      "cooks.1700000000000": { day: "2026-12-20", by: "ann" },
      steps: [{ text: "Chill the dough", by: "ann" }],
    }),
  );
});

test("nothing is deleted at once: a recipe goes to the trash", async () => {
  await seedRecipe("ann", "r1", recipe("ann"));
  const db = as("ann");
  await assertFails(db.doc("boxes/ann/recipes/r1").delete());
  await assertSucceeds(
    db.doc("boxes/ann/recipes/r1").update({ deleted: { at: 2, by: "ann" } }),
  );
  await assertSucceeds(
    db.doc("boxes/ann/recipes/r1").update({ deleted: null }),
  );
});

test("plans are working copies: made, changed and deleted freely, by members only", async () => {
  const db = as("ann");
  await assertSucceeds(
    db.doc("boxes/ann/plans/r1").set({ chart: { steps: [] } }),
  );
  await assertSucceeds(db.doc("boxes/ann/plans/r1").update({ stage: "cook" }));
  await assertSucceeds(db.doc("boxes/ann/plans/r1").delete());
  await assertFails(as("bob").doc("boxes/ann/plans/r2").set({ chart: {} }));
});

test("your settings are yours alone", async () => {
  await assertSucceeds(as("ann").doc("users/ann").set({ displayName: "Ann" }));
  await assertFails(as("bob").doc("users/ann").get());
});

// ---------- Storage ----------

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
// Each test keeps its photos under its own recipe: the emulator's clearStorage can lag.
let recipeNumber = 0;
let photoRecipe = "r0";
beforeEach(() => {
  photoRecipe = `r${++recipeNumber}`;
});
const photo = (uid, file) =>
  env
    .authenticatedContext(uid)
    .storage()
    .ref(`boxes/ann/recipes/${photoRecipe}/original/${file}`);

test("you can keep and read the photos of your own recipe", async () => {
  await assertSucceeds(
    photo("ann", "0.jpg").put(JPEG, { contentType: "image/jpeg" }),
  );
  await assertSucceeds(photo("ann", "0.jpg").getDownloadURL());
});

test("someone else's photos can't be read or written", async () => {
  await assertSucceeds(
    photo("ann", "0.jpg").put(JPEG, { contentType: "image/jpeg" }),
  );
  await assertFails(photo("bob", "0.jpg").getDownloadURL());
  await assertFails(
    photo("bob", "1.jpg").put(JPEG, { contentType: "image/jpeg" }),
  );
});

test("a photo is written once, never replaced or deleted, and must be an image", async () => {
  await assertSucceeds(
    photo("ann", "0.jpg").put(JPEG, { contentType: "image/jpeg" }),
  );
  await assertFails(
    photo("ann", "0.jpg").put(JPEG, { contentType: "image/jpeg" }),
  );
  await assertFails(photo("ann", "0.jpg").delete());
  await assertFails(
    photo("ann", "1.txt").put(JPEG, { contentType: "text/plain" }),
  );
});
