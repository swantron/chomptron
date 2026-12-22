// Emptying Recently deleted, for the server: a recipe deleted more than TRASH_DAYS ago goes for
// good, with its photos and its plan. Photos go first and the recipe last, so a run that stops
// partway leaves the recipe in the trash for the next run to finish.
const TRASH_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

async function purgeTrash({ db, bucket, now = Date.now(), days = TRASH_DAYS }) {
  const cutoff = now - days * DAY_MS;
  let purged = 0;
  const boxes = await db.collection("boxes").select().get();
  for (const box of boxes.docs) {
    // A recipe that isn't deleted has deleted: null, which a range on a number never matches.
    const old = await box.ref
      .collection("recipes")
      .where("deleted.at", "<", cutoff)
      .select()
      .get();
    for (const recipe of old.docs) {
      await bucket.deleteFiles({
        prefix: `boxes/${box.id}/recipes/${recipe.id}/`,
      });
      await box.ref.collection("plans").doc(recipe.id).delete();
      await db.recursiveDelete(recipe.ref);
      purged++;
    }
  }
  return purged;
}

module.exports = { purgeTrash, TRASH_DAYS };
