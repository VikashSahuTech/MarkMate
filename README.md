<div align="center" markdown="1">

![MarkMate — Evidence-Quoted Handwritten Exam Grading with Gemini 4](docs/assets/markmate-hero.png)

# MarkMate

### **Grade handwritten answer sheets against your own rubric — with verbatim quoted evidence and the teacher always in control.**

[![Launch Live App (Render)](https://img.shields.io/badge/%F0%9F%9A%80_Launch_Live_App-Render_(Active)-137a4b?style=for-the-badge)](https://markmate-hlhw.onrender.com)
[![Cloud Run (Inactive)](https://img.shields.io/badge/%E2%98%81%EF%B8%8F_Cloud_Run-Inactive_Till_Further_Notice-567066?style=for-the-badge)](https://markmate-4948181971.asia-south1.run.app)
[![Health Status](https://img.shields.io/badge/%F0%9F%A9%BA_API_Health-Online_(Gemini_4)-0f3627?style=for-the-badge)](https://markmate-hlhw.onrender.com/api/health)
[![Open in Cloud Shell](https://img.shields.io/badge/%E2%98%81%EF%B8%8F_Run_Your_Own-Google_Cloud_Shell-1a73e8?style=for-the-badge)](https://ssh.cloud.google.com/cloudshell/editor?cloudshell_git_repo=https://github.com/VikashSahuTech/MarkMate)

</div>

---

## ⚡ Test It Live Right Now (Zero Setup, 4 Clicks!)

MarkMate has **two deployments** from `main` — active on **Render** (`https://markmate-hlhw.onrender.com`) and deployed earlier on **Google Cloud Run (`asia-south1`)** (`https://markmate-4948181971.asia-south1.run.app`, *inactive till further notice*) — backed by **Gemini 4 (`gemini-4-hydrogen`)**. You can test the entire workflow in under 30 seconds directly in your browser or phone:

| Resource | Live URL | Purpose |
| :--- | :--- | :--- |
| **🌐 Primary Live App (Cloud Run)** | **https://markmate-4948181971.asia-south1.run.app** *(inactive till further notice)* &nbsp;\|&nbsp; **https://markmate-hlhw.onrender.com** *(Active — Render)* | Deployed in both places; use the active Render link to test live |
| **🌐 Mirror Cloud Run Endpoint** | **https://markmate-f3qeue2mcq-el.a.run.app** *(inactive till further notice)* | Alternate regional Cloud Run route |
| **📊 Your Own Google Sheet** | Sign in with Google, then export | A formatted gradebook is auto-created in the teacher's own Drive |
| **🩺 Production Health Probe** | **https://markmate-4948181971.asia-south1.run.app/api/health** *(inactive)* &nbsp;\|&nbsp; **https://markmate-hlhw.onrender.com/api/health** *(Active)* | Verifies live `gemini-4-hydrogen` + storage state |
| **📦 GitHub Repository** | **https://github.com/VikashSahuTech/MarkMate** | Full source, tests, Dockerfile & Chrome Side Panel |

### Judge / Teacher 30-Second Walkthrough
1. **Open [markmate-hlhw.onrender.com](https://markmate-hlhw.onrender.com)** *(or [markmate-4948181971.asia-south1.run.app](https://markmate-4948181971.asia-south1.run.app) — inactive till further notice)* on desktop or mobile.
2. **Grade in 1 Click:** Click **`📄 Hindi + English`** *(or **`📄 English Sheet`**, **`📄 Kannada + English`**, or snap/upload your own handwritten sheet)*. Watch **Gemini 4** transcribe code-mixed handwriting, quote verbatim lines as evidence, and tag weak topics in **~12 seconds**.
3. **Teacher-in-Control Review:** Zoom the answer sheet image beside the quotes, adjust any mark or feedback inline, and click **`1. Approve Marks`** *(our backend enforces a hard `HTTP 400` lock against exporting unapproved grades)*.
4. **1-Click Export to Google Workspace:**
   - **Teacher Sheet:** Sign in with Google, then click **`2. Export to Google Sheets`** — a formatted gradebook is auto-created in your own Google Drive.
   - **Teacher Mode (Your Own Google Drive & Classroom):** Click **`Sign in with Google (Teacher)`** *(tick **Select all** on the consent screen)* — MarkMate **auto-creates a formatted Gradebook Sheet in your own Google Drive** and **auto-creates + posts grades directly into your Google Classroom**!

---

## 🎯 Why MarkMate? (The India-First Classroom Gap)

In Indian schools, formative and summative exams are overwhelmingly **handwritten on ruled paper** — frequently combining English scientific terms with Hindi (Devanagari) or Kannada in the same answer.

* **Digital Classroom Tools Stop at the Paper's Edge:** Google Classroom streamlines typed submissions, leaving pen-and-paper assessments out of digital gradebooks.
* **Teacher Burnout vs. Bare Scores:** Grading 40–60 multi-page answer sheets every weekend leaves teachers exhausted and students with a raw number instead of actionable concept-level feedback.
* **Why OCR + Chat Wrappers Fail:** Traditional OCR breaks on code-mixed scripts, chemical equations, and crossed-out student writing — while "autonomous auto-graders" fail school trust requirements because teachers cannot verify *why* a score was given.

**MarkMate solves all three:** single-pass **Gemini 4 multimodal vision**, **verbatim evidence quotes** per question, and a **mandatory human approval gate** before anything reaches Google Sheets or Google Classroom.

---

## 🏗️ System Architecture

### 1. End-to-End Cloud Architecture

```mermaid
flowchart LR
    subgraph Clients["Teacher & Judge Clients"]
        WebUI["📱 Mobile / Web App<br/>(Camera + Split Review UI)"]
        SidePanel["🧩 Chrome Side Panel (MV3)<br/>(Beside classroom.google.com)"]
        GIS["🔐 Google Identity Services<br/>(1-Click Teacher OAuth2 Popup)"]
    end

    subgraph GCP["Google Cloud (asia-south1)"]
        CloudRun["🚀 Cloud Run Service<br/>(Node.js 22 / Express API)"]
        Firestore[("🔥 Cloud Firestore<br/>rubrics & submissions<br/>(ai_draft vs teacher_final)")]
        ADC["🔑 Cloud Run Service Account<br/>(Zero-Login Sheet Export)"]
    end

    subgraph AI["Google AI Studio"]
        Gemini4["✨ Gemini 4 API<br/>(gemini-4-hydrogen)<br/>Multimodal Vision + JSON Schema"]
    end

    subgraph Workspace["Google Workspace APIs"]
        Sheets["📊 Google Sheets API v4<br/>(Auto-Creates Teacher Sheet<br/>& Appends Approved Rows)"]
        Classroom["🎓 Google Classroom API v1<br/>(Auto-Creates CourseWork,<br/>Patches draftGrade & Stream)"]
    end

    WebUI -->|"Multipart Image + Rubric"| CloudRun
    SidePanel -->|"REST + Bearer Token"| CloudRun
    GIS -.->|"OAuth2 Access Token"| WebUI
    CloudRun -->|"Single-Pass Vision + Schema"| Gemini4
    CloudRun <-->|"Audit Trail & Edit Count"| Firestore
    CloudRun -->|"Teacher OAuth or ADC"| Sheets
    ADC -.-> Sheets
    CloudRun -->|"Teacher OAuth2"| Classroom
```

### 2. Human-in-the-Loop Safety & Export Sequence

```mermaid
sequenceDiagram
    actor Teacher
    participant UI as MarkMate Web / Side Panel
    participant API as Cloud Run Express API
    participant G4 as Gemini 4 (gemini-4-hydrogen)
    participant DB as Cloud Firestore
    participant WS as Google Sheets & Classroom APIs

    Teacher->>UI: Snap photo or click 1-Click Sample Sheet
    UI->>API: POST /api/grade (image + rubric_id)
    API->>G4: generateContent(inlineData + rubric + GRADING_RESPONSE_SCHEMA)
    G4-->>API: Deterministic JSON (quotes, scores, confidence, weak_topics)
    API->>DB: Save submission (status = "draft", ai_draft, teacher_final)
    API-->>UI: Render Split Review Screen + Needs Review flags

    Note over UI,API: Hard Guardrail: POST /export while status=="draft" returns HTTP 400!

    Teacher->>UI: Edit scores/feedback & click "1. Approve Marks"
    UI->>API: PATCH /api/submissions/:id (approve = true)
    API->>DB: Save teacher_final, teacher_edits_count, status = "approved"
    API-->>UI: Unlock Workspace Export Buttons

    Teacher->>UI: Click "2. Export to Google Sheets" / "Push to Classroom"
    UI->>API: POST /export or /push-classroom (Bearer OAuth or Cloud Run ADC)
    API->>WS: Auto-create Sheet/CourseWork & append approved grade
    WS-->>UI: Direct "Open Google Sheet ↗" / "Open in Classroom ↗" link
```

---

## 📸 Built-In Multilingual Sample Sheets & Live Proof

All three handwritten-style test sheets below are bundled right inside the live app (`public/samples/`) for instant 1-click testing against the **Class 10 Science — Life Processes** rubric:

| **Sample 1: Clean English** | **Sample 2: Hindi + English (Code-Mixed)** | **Sample 3: Kannada + English (Partial)** |
| :---: | :---: | :---: |
| ![English Sheet](public/samples/sheet1-english.png) | ![Hindi-English Sheet](public/samples/sheet2-hindi-english.png) | ![Kannada-English Sheet](public/samples/sheet3-kannada-english.png) |
| *Rohan Verma — Full balanced equation & 3 comparison points* | *Priya Nair — Devanagari + English biological terms (~12.1s live)* | *Karthik Gowda — Kannada + English partial answer for override demo* |

### Verified Live End-to-End Google Workspace Proof

Every stage below was captured live from the production deployment (`markmate-hlhw.onrender.com` / earlier Cloud Run `markmate-4948181971.asia-south1.run.app`, inactive till further notice):

| **1. Evidence-Quoted Review & 1-Click Sheets Export** | **2. Auto-Created Gradebook in Teacher's Google Drive** |
| :---: | :---: |
| ![Evidence Review & Sheets Export](docs/assets/proof-01-sheets-export-ui.png) | ![Auto-Created Google Sheet](docs/assets/proof-02-auto-created-sheet.png) |
| *Verbatim quoted lines, weak-topic chips, editable marks & direct `Open Google Sheet ↗` link* | *`MarkMate — Approved Student Grades` auto-created with bold frozen headers & live rows* |

| **3. 1-Click Push to Teacher's Google Classroom** | **4. Live Approved Breakdown Inside Google Classroom** |
| :---: | :---: |
| ![Classroom Push UI](docs/assets/proof-03-classroom-post-ui.png) | ![Google Classroom Live Post](docs/assets/proof-04-classroom-live-result.jpg) |
| *Auto-creates the Classroom `CourseWork` assignment & posts approved score in one click* | *Structured question-by-question feedback & weak topics live inside Google Classroom* |

---

## 🧠 Gemini 4 Structured Output Contract

MarkMate eliminates brittle regex/markdown parsing by enforcing [`GRADING_RESPONSE_SCHEMA`](src/schemas.js) (`responseMimeType: "application/json"`, `temperature: 0.1`) on `gemini-4-hydrogen`, then clamping every awarded score strictly to `[0, rubric.max_score]`:

```json
{
  "student_identifier": "Priya Nair, Roll No: 07",
  "detected_languages": ["English", "Hindi"],
  "questions": [
    {
      "question_id": "Q2",
      "transcribed_answer": "पौधों की पत्तियों में chlorophyll sunlight absorb करता है और CO2 + water से glucose और oxygen बनाता है।",
      "quoted_evidence": [
        "chlorophyll sunlight absorb करता है और CO2 + water से glucose और oxygen बनाता है।"
      ],
      "score": 3.5,
      "max_score": 5,
      "confidence": "high",
      "feedback": "Clear explanation of chlorophyll, raw materials, and products! Include the balanced chemical equation for full 5/5 marks.",
      "weak_topics": ["Balanced chemical equation"]
    }
  ],
  "overall_weak_topics": ["Balanced chemical equation", "Respiration end products"],
  "overall_summary": "Strong conceptual grasp in mixed Hindi-English; focus on complete chemical equations."
}
```

---

## 🧩 Chrome Side Panel Extension (Beside Google Classroom)

MarkMate also includes a Manifest V3 **Chrome Side Panel** wrapper in [`chrome-extension/`](chrome-extension/manifest.json) so teachers can grade handwritten sheets right alongside `classroom.google.com` without switching tabs:

1. Open `chrome://extensions` in Chrome and enable **Developer mode**.
2. Click **Load unpacked** and select the `chrome-extension/` folder.
3. Open [Google Classroom](https://classroom.google.com) and click the **MarkMate Side Panel** toolbar icon.

---

## 💻 Run Locally in 60 Seconds

### Prerequisites
- **Node.js 20+**
- A **Google AI Studio API Key** ([aistudio.google.com/apikey](https://aistudio.google.com/apikey)) — required to grade live; paste it in the app's Setup (bring your own key). *Optional for Instant Preview mode.*

### Setup & Start
```bash
git clone https://github.com/VikashSahuTech/MarkMate.git
cd MarkMate
npm install

cp .env.example .env
# Add GEMINI_API_KEY=your_key in .env (gitignored — never committed)

npm start
```
Open **`http://localhost:8080`**. *(Locally, MarkMate automatically falls back to `./data/db.json` when `FIRESTORE_PROJECT_ID` is unset.)*

### Run Automated End-to-End Tests
```bash
npm test
```
Verifies `/api/health`, seeded rubrics, grading normalization, **`HTTP 400` rejection of unapproved Sheets & Classroom exports**, teacher score edit tracking (`teacher_edits_count`), and post-approval export payloads.

---

## ☁️ Deploy Your Own Instance to Google Cloud Run

Deploy from **Google Cloud Shell** in one command using [`deploy-cloud-run.sh`](deploy-cloud-run.sh) (full OAuth & Service Account guide in [`CLOUD_RUN_DEPLOY.md`](CLOUD_RUN_DEPLOY.md)):

```bash
export GEMINI_API_KEY="your_ai_studio_key"
export FIRESTORE_PROJECT_ID="$(gcloud config get-value project)"
bash deploy-cloud-run.sh
```

---

## 📡 REST API Reference

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Service health, active Gemini 4 model, storage mode (`firestore` / `local-json`) |
| `GET` | `/api/rubrics` | List seeded & custom teacher rubrics |
| `POST` | `/api/rubrics` | Create a new custom teacher rubric |
| `POST` | `/api/grade` | Multimodal Gemini 4 grading (`multipart/form-data`: `image`, `rubric_id`) |
| `GET` | `/api/submissions` | List recent submissions & class-wide weak-topic counts |
| `PATCH` | `/api/submissions/:id` | Save teacher score/feedback edits and set `status = "approved"` |
| `POST` | `/api/submissions/:id/export` | Append approved grade to Google Sheets (auto-creates Sheet for signed-in teacher) |
| `GET` | `/api/submissions/:id/csv` | Download RFC 4180 CSV summary for an approved submission |
| `GET` | `/api/classroom/courses` | List active Google Classroom courses for the signed-in teacher |
| `POST` | `/api/submissions/:id/push-classroom` | Auto-create Classroom `CourseWork` assignment, patch `draftGrade`, and post summary |

---

## 📂 Repository Structure

```text
MarkMate/
├── public/                     # Mobile-first split-screen Web UI & 1-Click Teacher OAuth
│   ├── samples/                # 3 built-in multilingual handwritten sample sheets (EN, HI, KN)
│   ├── index.html
│   ├── styles.css
│   └── app.js
├── src/
│   ├── config.js               # Env & runtime configuration
│   ├── schemas.js              # Gemini 4 Structured JSON Schema & default Indian school rubrics
│   ├── errors.js               # Typed AppError hierarchy for uniform HTTP error mapping
│   ├── app.js                  # Dependency-injected Express composition root & security middleware
│   ├── server.js               # Thin HTTP server entrypoint
│   ├── domain/
│   │   └── grading.js          # Pure grading rules: score clamping, edit diffing, approval gate, CSV formatting
│   ├── repositories/
│   │   ├── store.js            # Repository factory (Cloud Firestore vs LocalJsonStore)
│   │   ├── firestoreStore.js   # Cloud Firestore persistence repository
│   │   └── localJsonStore.js   # Write-queued atomic JSON persistence repository
│   ├── http/
│   │   └── utils.js            # Shared asyncHandler, bearer parsing, secret masking
│   ├── routes/
│   │   ├── settings.js         # /api/health & /api/settings routes
│   │   ├── rubrics.js          # /api/rubrics routes
│   │   ├── submissions.js      # /api/grade, /api/submissions/*, CSV & export routes
│   │   └── classroom.js        # /api/classroom/* routes
│   └── services/
│       ├── googleAuth.js       # Shared Google OAuth2 / ADC client builder
│       ├── geminiGrader.js     # Gemini 4 multimodal vision with automatic model fallback
│       ├── sheetsExporter.js   # Google Sheets API v4 & Apps Script export strategies
│       └── classroomExporter.js# Google Classroom API v1 (auto-create CourseWork + draftGrade)
├── chrome-extension/           # Manifest V3 Chrome Side Panel for Google Classroom
├── tests/
│   ├── api.test.js             # End-to-end HTTP API & approval-gate integration tests
│   └── architecture.test.js    # Unit tests for domain rules, write queue, model fallback & Sheets DI
├── docs/assets/                # Architecture & live export proof visuals
├── Dockerfile                  # Production Cloud Run / Render container image
├── deploy-cloud-run.sh         # One-command Cloud Run + API enablement script
└── CLOUD_RUN_DEPLOY.md         # Step-by-step Cloud Run & Google OAuth setup guide
```

---

## 👤 Author

**Vikash Sahu** — [@VikashSahuTech](https://github.com/VikashSahuTech)
*Backend Engineer (12+ years experience) — Built for Indian classrooms with Gemini 4 & Google Cloud.*
