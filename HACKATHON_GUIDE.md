# MarkMate — Hackathon Reference Guide

Quick reference for running, demoing, and deploying **MarkMate** during the sprint.

> **Security:** Never commit `.env`, `service-account*.json`, or OAuth tokens to GitHub. All secret files are listed in `.gitignore` and kept local only.

---

## 1. Local Setup (Pre-Configured)

1. Local secrets live in `.env` (gitignored). Template is in `.env.example`.
2. Start the server:
   ```bash
   npm start
   ```
3. Open `http://localhost:8080`.
4. Check the top-right status pill:
   - **Green `Gemini: <model> (...-_Q)`** means live multimodal grading is active.
   - Click **API & Workspace Keys** anytime to switch models, add a Google Sheets ID, or paste a Google Workspace OAuth token.

---

## 2. Connecting Google Sheets & Google Classroom (Workspace APIs)

### Option A — Fast Sprint OAuth Token (No `gcloud` needed)
1. Open [Google OAuth 2.0 Playground](https://developers.google.com/oauthplayground/).
2. Select scopes:
   - `https://www.googleapis.com/auth/spreadsheets`
   - `https://www.googleapis.com/auth/classroom.courses.readonly`
   - `https://www.googleapis.com/auth/classroom.coursework.students`
3. Authorize with your teacher Google account and exchange for an Access Token.
4. Click **API & Workspace Keys** in MarkMate and paste:
   - **Google Sheets Spreadsheet ID** (from the Sheet URL `/d/<SPREADSHEET_ID>/edit`)
   - **Google Workspace OAuth Access Token**

### Option B — Service Account (Cloud Run / Production)
Set `GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account.json` (kept outside git) and share your Google Sheet with the service account email.

---

## 3. Chrome Side Panel (Stretch Demo Beside Google Classroom)

1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select `chrome-extension/`.
3. Open `https://classroom.google.com` in Chrome.
4. Click the **MarkMate Side Panel** toolbar icon to grade handwritten sheets and push `draftGrade` without switching tabs.

---

## 4. 90-Second Live Demo Script

1. **Sheet 1 (Clean English):** Upload photo -> show quoted evidence + weak topics appearing in seconds.
2. **Sheet 2 (Mixed English + Hindi/Kannada):** Show Gemini transcribing & quoting code-mixed handwriting.
3. **Sheet 3 (Teacher Control):** Edit one score manually, click **Approve Marks** (note export is blocked before approval), then click **Export to Google Sheets** / **Push to Classroom**.

---

## 5. GitHub Safety Checklist Before `git push`

Run `git status` and verify:
- `.env` does **not** appear in untracked or staged files.
- `data/` does **not** appear in untracked or staged files.
- No hardcoded `AIza...` or `AQ....` strings exist in `src/`, `public/`, `tests/`, or `chrome-extension/`.
