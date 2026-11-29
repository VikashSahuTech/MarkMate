#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# MarkMate — One-Command Google Cloud Run Deployment Script
# Run inside Google Cloud Shell (https://shell.cloud.google.com)
# ==============================================================================

PROJECT_ID=$(gcloud config get-value project)
REGION="${REGION:-asia-south1}"
SERVICE_NAME="markmate"

# GEMINI_API_KEY is optional: users bring their own key in the app (Setup).
GEMINI_API_KEY="${GEMINI_API_KEY:-}"

echo "==> Enabling required Google Cloud & Workspace APIs on project: $PROJECT_ID"
gcloud services enable \
  run.googleapis.com \
  cloudbuild.googleapis.com \
  artifactregistry.googleapis.com \
  firestore.googleapis.com \
  sheets.googleapis.com \
  classroom.googleapis.com

# Each teacher gets their own Google Sheet, so no shared sheet is set by default.
# To use a shared sheet, run with: USE_SHARED_SHEET=<sheet id> bash deploy-cloud-run.sh
ENV_VARS="GEMINI_API_KEY=${GEMINI_API_KEY},GEMINI_MODEL=${GEMINI_MODEL:-gemini-4-hydrogen},GOOGLE_OAUTH_CLIENT_ID=${GOOGLE_OAUTH_CLIENT_ID:-},FIRESTORE_PROJECT_ID=${FIRESTORE_PROJECT_ID:-}"
if [[ -n "${USE_SHARED_SHEET:-}" ]]; then
  ENV_VARS="${ENV_VARS},GOOGLE_SHEETS_SPREADSHEET_ID=${USE_SHARED_SHEET}"
fi

echo "==> Deploying $SERVICE_NAME to Cloud Run ($REGION)..."
gcloud run deploy "$SERVICE_NAME" \
  --source . \
  --region "$REGION" \
  --allow-unauthenticated \
  --port 8080 \
  --memory 512Mi \
  --set-env-vars "${ENV_VARS}"

SERVICE_URL=$(gcloud run services describe "$SERVICE_NAME" --region "$REGION" --format="value(status.url)")
echo ""
echo "=============================================================================="
echo "MarkMate is LIVE at: $SERVICE_URL"
echo "=============================================================================="
echo "Next (for 1-Click Teacher Google Sign-In Popup):"
echo "1. Open GCP Console -> APIs & Services -> Credentials -> Create OAuth client ID (Web application)"
echo "2. Add Authorized JavaScript origin: $SERVICE_URL"
echo "3. Update Cloud Run with the Client ID:"
echo "   gcloud run services update $SERVICE_NAME --region $REGION --update-env-vars GOOGLE_OAUTH_CLIENT_ID=YOUR_CLIENT_ID"
