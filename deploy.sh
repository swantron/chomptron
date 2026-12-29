#!/bin/bash
# Deploy script - CI runs this after it pushes the image.
#
# The app runs as chomptron-run. It can use the `recipes` database, the photo bucket, look up
# and delete a user (account deletion), and read the two secrets below. Anything new the server
# reaches for (a secret, a bucket, a database) needs its own grant first.
#
# The service is already public (allUsers has run.invoker), and that survives deploys. Setting
# it here would need a role that can change who has access.

set -e

echo "Deploying chomptron to Cloud Run..."

# To set the model (recommended: gemini-2.5-flash-lite for best free tier limits), add:
#   --set-env-vars GEMINI_MODEL=gemini-2.5-flash-lite
# Or update via Cloud Console: Cloud Run > chomptron > Edit & Deploy > Variables & Secrets

# watchtron white-box tracing: the bearer token lives in Secret Manager (like the
# Gemini key). Create it once before the first deploy with this wiring:
#   printf '%s' "<WATCHTRON_TOKEN>" | gcloud secrets create watchtron-token --data-file=-
# Rotate later with:
#   printf '%s' "<NEW_TOKEN>" | gcloud secrets versions add watchtron-token --data-file=-
# WATCHTRON_SERVICE_NAME must match the registry's expectedServiceName (chomptron-web).
# WATCHTRON_SERVICE_VERSION is the deployed git SHA, stamped as service.version so
# watchtron's verify can prove THIS build is actually serving (not a stale revision).
# Falls back to "dev" when run outside CI (GITHUB_SHA unset).
VERSION="${GITHUB_SHA:-dev}"
TAG="${1:-latest}"

gcloud run deploy chomptron \
  --image "us-central1-docker.pkg.dev/chomptron/chomptron-repo/chomptron:${TAG}" \
  --region us-central1 \
  --platform managed \
  --service-account chomptron-run@chomptron.iam.gserviceaccount.com \
  --max-instances 20 \
  --update-secrets GEMINI_API_KEY=gemini-api-key:latest,WATCHTRON_TOKEN=watchtron-token:latest \
  --update-env-vars WATCHTRON_OTLP_ENDPOINT=https://watch.swantron.com,WATCHTRON_SERVICE_NAME=chomptron-web,WATCHTRON_SERVICE_VERSION="${VERSION}" \
  --quiet

echo "✓ Deployment complete!"
gcloud run services describe chomptron --region us-central1 --format='value(status.url)'
