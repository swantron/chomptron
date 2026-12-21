#!/usr/bin/env bash
# Publishes the security rules: firestore.rules to the `recipes` database (firebase CLI) and
# storage.rules to the photo bucket (the Rules API: the CLI wants a default bucket this
# project doesn't use). Run `npm run test:rules` first. CI doesn't deploy rules.
set -euo pipefail
cd "$(dirname "$0")/.."
firebase deploy --only firestore:rules --project chomptron --non-interactive
token=$(gcloud auth print-access-token)
api=https://firebaserules.googleapis.com/v1/projects/chomptron
headers=(-H "Authorization: Bearer $token" -H "x-goog-user-project: chomptron" -H "Content-Type: application/json")
body=$(node -e 'console.log(JSON.stringify({source:{files:[{name:"storage.rules",content:require("fs").readFileSync("storage.rules","utf8")}]}}))')
ruleset=$(curl -sf -X POST "${headers[@]}" "$api/rulesets" -d "$body" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).name))')
curl -sf -X PATCH "${headers[@]}" "$api/releases/firebase.storage/chomptron-recipe-photos" \
  -d "{\"release\":{\"name\":\"projects/chomptron/releases/firebase.storage/chomptron-recipe-photos\",\"rulesetName\":\"$ruleset\"}}" >/dev/null
echo "storage.rules released as $ruleset"
