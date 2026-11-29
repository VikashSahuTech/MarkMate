# Publishing MarkMate on Google Cloud Run (Zero Token Copy-Pasting for Teachers)

When deployed to **Google Cloud Run**, teachers and judges get a true **one-click product experience**:
- **Bring your own Gemini key:** users paste their own free key in Setup (top-right); it stays in their browser. Optionally set `GEMINI_API_KEY` on Cloud Run as a shared fallback.
- **1-Click Sample Sheets:** Teachers/judges click **`📄 English Sheet`**, **`📄 Hindi + English`**, or **`📄 Kannada + English`** (or snap their own photo) to grade live in one click.
- **1-Click Teacher Sign-In Popup:** Teachers click **`Sign in with Google (Teacher)`** once — MarkMate **auto-creates a formatted Google Sheet** in their own Google Drive on first export AND **auto-creates the Assignment + posts grades** in their Google Classroom!
- **Zero-Login Judge Mode (Optional):** If you share a demo Google Sheet with your Cloud Run Service Account (`<PROJECT_NUMBER>-compute@developer.gserviceaccount.com` as Editor) and pass `GOOGLE_SHEETS_SPREADSHEET_ID`, judges don't even have to sign in to append live rows!

---

## Step 1 — Deploy to Cloud Run (2 Minutes via Google Cloud Shell)

You don't need to install `gcloud` on Windows — run this directly in your browser:

1. Open **[Google Cloud Shell](https://shell.cloud.google.com)** (select your hackathon project `geminisprints26blr-3876` / `493749126773`).
2. Clone your repo (or upload `markmate-source.zip` via Cloud Shell's three-dots menu -> **Upload**):
   ```bash
   git clone https://github.com/VikashSahuTech/MarkMate.git
   cd MarkMate
   ```
3. (Optional) export a shared AI Studio key (kept in Cloud Run env, never in git) and deploy:
   ```bash
   export GEMINI_API_KEY="YOUR_AI_STUDIO_KEY"
   export GOOGLE_SHEETS_SPREADSHEET_ID="1nejhGhOh4gwWPC8F8jzvkw7EhC-uHGn6wa35HQF7Al8"
   bash deploy-cloud-run.sh
   ```
4. Cloud Shell prints your live HTTPS URL:
   `https://markmate-493749126773.asia-south1.run.app`

---

## Step 2 — Enable 1-Click Teacher Google Sign-In Popup (2 Minutes)

So any teacher can click **`Sign in with Google (Teacher)`** and export to their own Google Sheets & Google Classroom with zero token copy-pasting:

1. Open **[GCP Console -> APIs & Services -> OAuth consent screen](https://console.cloud.google.com/apis/credentials/consent)**:
   - User Type: **External** -> App name: `MarkMate` -> Save. (If in Testing mode, add judge/teacher emails under *Test users*, or click *Publish App*).
2. Open **[GCP Console -> APIs & Services -> Credentials](https://console.cloud.google.com/apis/credentials)**:
   - Click **`+ Create Credentials` -> `OAuth client ID`**.
   - Application type: **`Web application`**.
   - Under **Authorized JavaScript origins**, add:
     - Your Cloud Run URL (e.g., `https://markmate-493749126773.asia-south1.run.app`)
     - `http://localhost:8080` *(for local testing)*
   - Click **Create** and copy the **Client ID** (`...apps.googleusercontent.com`).
3. Attach the Client ID to Cloud Run (in Cloud Shell):
   ```bash
   gcloud run services update markmate \
     --region asia-south1 \
     --update-env-vars GOOGLE_OAUTH_CLIENT_ID="YOUR_CLIENT_ID.apps.googleusercontent.com"
   ```

---

## Step 3 — Zero-Login Judge Export (Optional Bonus, 30 Seconds)

Want judges to click **`2. Export to Google Sheets`** and see rows land in your live Demo Sheet **without even signing in**?
1. Open your Google Sheet (`1nejhGhOh4gwWPC8F8jzvkw7EhC-uHGn6wa35HQF7Al8`).
2. Click **Share** and give **Editor** access to your Cloud Run default service account:
   `493749126773-compute@developer.gserviceaccount.com`

That's it — Cloud Run's built-in Application Default Credentials authenticate automatically and never expire!
