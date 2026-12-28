#!/bin/bash
# How chomptron gets used, from the event lines the server writes to Cloud Logging.
# Usage: scripts/usage.sh [days]   (default 7; Cloud Logging keeps 30)
# Leaves out browsers marked as the owner's: open https://chomptron.com/?own=1 once in each.
# Needs gcloud logged in with read access to the chomptron project.
set -euo pipefail

DAYS="${1:-7}"
FILTER='resource.type="cloud_run_revision" AND resource.labels.service_name="chomptron" AND jsonPayload.event:* AND NOT jsonPayload.own=true'

rows=$(gcloud logging read "$FILTER" \
  --project chomptron \
  --freshness "${DAYS}d" \
  --limit 100000 \
  --format 'value(jsonPayload.event,jsonPayload.input,jsonPayload.tweaks,jsonPayload.replan,jsonPayload.schedule,jsonPayload.via,jsonPayload.reason,jsonPayload.progress,jsonPayload.times)')

count() { printf '%s\n' "$rows" | awk -F'\t' "$1" | wc -l | tr -d ' '; }

echo "chomptron, last ${DAYS} days"
echo
echo "Plans made:        $(count '$1=="plan_made" && $4!="True"')"
echo "  from a link:     $(count '$1=="plan_made" && $4!="True" && $2=="link"')"
echo "  pasted recipe:   $(count '$1=="plan_made" && $4!="True" && $2=="paste"')"
echo "  named a meal:    $(count '$1=="plan_made" && $4!="True" && $2=="describe"')"
echo "  a menu:          $(count '$1=="plan_made" && $4!="True" && $2=="menu"')"
echo "  with tweaks:     $(count '$1=="plan_made" && $4!="True" && $3=="True"')"
echo "  by an assistant: $(count '$1=="plan_made" && $6=="mcp"')"
echo "Re-plans:          $(count '$1=="plan_made" && $4=="True"')"
echo "Failed plans:      $(count '$1=="plan_failed"')"
# Why, by way in (website or assistant). Lines from before reasons were logged show as "unknown".
printf '%s\n' "$rows" | awk -F'\t' '$1=="plan_failed" { r = ($7 == "" ? "unknown" : $7); print "  " ($6 == "" ? "web" : $6) " " r }' | sort | uniq -c | sort -rn
echo
echo "Schedule check:    clean $(count '$1=="plan_made" && $5=="clean"'), fixed $(count '$1=="plan_made" && $5=="fixed"'), improved $(count '$1=="plan_made" && $5=="improved"'), unfixed $(count '$1=="plan_made" && ($5=="unfixed" || $5=="repair_error")')"
echo
echo "Examples opened:   $(count '$1=="example_opened"')"
echo "Plans shared:      $(count '$1=="plan_shared"')"
echo "Recipes cooked, by hand or by the clock:"
echo "  first time:      $(count '$1=="recipe_cooked" && $9=="1"')"
echo "  second time:     $(count '$1=="recipe_cooked" && $9=="2"')"
echo "  third or later:  $(count '$1=="recipe_cooked" && $9=="3+"')"
echo "Cooks started:     $(count '$1=="cook_started"')"
echo "Cooks finished:    $(count '$1=="cook_finished"')"
echo "Cooks left, by how far they got:"
for p in 0-25 25-50 50-75 75-99; do
  echo "  ${p}%:$(printf '%*s' $((8 - ${#p})) '')$(count "\$1==\"cook_left\" && \$8==\"$p\"")"
done
