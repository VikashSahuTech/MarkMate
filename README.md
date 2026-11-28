# MarkMate

**Grade handwritten answer sheets against your own rubric, with the teacher always in control.**

Built with **Gemini API (Google AI Studio)**, **Cloud Run**, **Firestore**, **Google Sheets API**, **Google Classroom API**, and an optional **Chrome Side Panel** extension.

## Features
- **Multimodal Handwriting Reading:** Reads English, Hindi, Kannada, and code-mixed answer sheets.
- **Evidence-Quoted Scoring:** Every mark is justified with exact quoted lines from the student's sheet.
- **Teacher-in-Control Review:** Edit any score, adjust feedback, and explicitly approve before anything is exported.
- **Google Workspace Integration:** Export approved grades to **Google Sheets** and push `draftGrade` to **Google Classroom**, or configure your AI Studio key & Workspace OAuth token directly in the **API & Workspace Keys** modal.
- **Chrome Side Panel Extension (`chrome-extension/`):** Sit MarkMate beside `classroom.google.com` so teachers can review and push grades without switching tabs.

## Quick Start (Local)

```bash
npm install
cp .env.example .env
# Add your GEMINI_API_KEY from Google AI Studio in .env (or via the UI "API & Workspace Keys" button)
npm start
```

Open `http://localhost:8080`.

## Load the Chrome Side Panel (Stretch)

1. Open `chrome://extensions` in Chrome.
2. Enable **Developer mode** (top right).
3. Click **Load unpacked** and select `chrome-extension/`.
4. Open Google Classroom (`https://classroom.google.com`) and click the **MarkMate Side Panel** toolbar icon.

## Run Tests

```bash
npm test
```

## Deploy to Google Cloud Run

```bash
gcloud run deploy markmate \
  --source . \
  --region asia-south1 \
  --allow-unauthenticated \
  --set-env-vars GEMINI_API_KEY=your_key,GEMINI_MODEL=gemini-4-hydrogen,FIRESTORE_PROJECT_ID=your_project_id,GOOGLE_SHEETS_SPREADSHEET_ID=your_sheet_id
```
