# MarkMate — Handwritten Grading You Can Trust (Teacher Always in Control)

**Capture → Read → Score → Approve.** MarkMate brings handwritten exams into Google Workspace, with Gemini 4 doing the reading and the teacher making every final call.

## Try It in 30 Seconds (no install)

1. Open **https://markmate-4948181971.asia-south1.run.app** *(inactive till further notice)* or **https://markmate-hlhw.onrender.com** *(Active — Render)*
2. Click **Instant Preview** for an immediate demo (no key needed), or click **Hindi + English** / **Kannada + English** / **English Sheet** to grade a real handwritten sample live with Gemini 4. Live grading uses a Gemini key: paste your own free key once in **Setup** (aistudio.google.com/apikey). It stays in your browser only.
3. Review the quoted evidence, edit marks, click **Approve**.
4. Click **Sign in with Google (Teacher)** → **Export to Google Sheets**. MarkMate creates a formatted gradebook **in your own Drive** and appends the approved row. You can also post the grade to Google Classroom.

## Overview

In millions of classrooms across India, exams happen with pen and paper, often written in code-mixed English and regional scripts like Hindi or Kannada. Digital platforms like Google Classroom streamline typed work, but **handwritten assessment remains a manual bottleneck**: teachers spend hours marking papers, and students typically receive little more than a bare score.

MarkMate extends Google Workspace to handwritten exams, **with the teacher always in control**. A teacher photographs an answer sheet, selects their own rubric, and lets **Gemini 4 (`gemini-4-hydrogen`)** read the multilingual handwriting, score each answer against the rubric, **quote the exact handwritten lines that justify every mark**, and flag weak topics. All of this happens inside a review workspace where **nothing can be exported until the teacher explicitly approves it**.

## The Problem

1. **Pen-and-paper reality:** school exams in India are predominantly handwritten on ruled sheets, leaving them outside digital Classroom workflows.
2. **Grading fatigue vs. thin feedback:** marking dozens of multi-question sheets leaves teachers exhausted and students without guidance on *why* they lost marks or *what* to revise.
3. **Why OCR + LLM pipelines fail:** traditional OCR breaks on code-mixed scripts (English scientific terms mixed with Devanagari or Kannada), chemical equations, and messy layouts.
4. **Trust and safety:** schools rightly reject black-box auto-graders that publish unverified AI scores directly to students.

## Our Solution: Capture → Read → Score → Approve

1. **Capture and teacher rubric:** mobile camera or desktop upload, paired with the teacher's own question-by-question marking rubric.
2. **Single-pass multimodal reading (`gemini-4-hydrogen`):** reads handwritten English, Hindi, Kannada and code-mixed answers in one native multimodal pass via Google AI Studio.
3. **Evidence-quoted scoring and weak topics:** faithful transcription, verbatim `quoted_evidence` for every mark, a legibility confidence flag (*Needs Review* on smudged or ambiguous lines), concise per-question feedback, and student-level and class-wide `weak_topics`.
4. **Mandatory teacher approval and Google Workspace export:**
   - Zoomable sheet preview beside the quoted evidence, with editable marks and feedback.
   - **Hard backend lock:** the API rejects exporting unapproved sheets with `HTTP 400`, enforced server-side and covered by automated tests.
   - Once approved, results append to **the teacher's own Google Sheet** (auto-created on first export, no setup), push as `draftGrade` to **Google Classroom**, or run inside the **MarkMate Chrome Side Panel (Manifest V3)** beside `classroom.google.com`.

## What Makes It Different

- **Teacher-in-the-loop by design, not by promise.** The approval gate is enforced in the backend, not just hidden in the UI.
- **Evidence, not vibes.** Every mark is backed by a verbatim quote from the student's handwriting, so teachers can verify in seconds.
- **Built for real Indian classrooms.** Code-mixed English + Hindi / Kannada is the default case, not an edge case.
- **Zero-friction Workspace fit.** One-click Google sign-in, a gradebook created in the teacher's own Drive, and Classroom posting.
- **Privacy-minded key handling.** Users bring their own Gemini key. It is stored only in the browser and sent only with a grading request, never stored on the server.

## Architecture and Google Tech Stack

- **Gemini 4 API via Google AI Studio (`@google/genai`):** `gemini-4-hydrogen` (`temperature: 0.1`) with strict structured outputs (`responseMimeType: "application/json"` + `responseSchema`), so every score is bounded to `[0, max_score]` and backed by quoted evidence.
- **Backend and hosting (Cloud Run):** stateless Node.js / Express service with a production `Dockerfile`, deployed in `asia-south1`.
- **Persistence (Firestore):** stores rubrics, `ai_draft`, `teacher_final` and `teacher_edits_count`, to track where teachers adjust AI marks over time (local JSON fallback for local development).
- **Google Identity Services:** one-click teacher OAuth2 popup, with no token copy-pasting.
- **Google Sheets API v4 and Google Classroom API v1 (`googleapis`):** appends approved rows to a gradebook auto-created in the teacher's Drive, and patches `draftGrade` scores to Classroom.
- **Chrome Side Panel extension (Manifest V3):** grade handwritten sheets next to Google Classroom without switching tabs.

Architecture diagrams (rendered) are in the README: https://vikashsahutech.github.io/MarkMate/

## Live Sprint Verification

Built end-to-end during the sprint (backed by 12 years of backend engineering experience) and verified live against real multilingual answer sheets:

- **~12 s per sheet (< 1 min goal):** graded a 3-question code-mixed English + Hindi (Devanagari) Class 10 Science sheet in 12.1 seconds on `gemini-4-hydrogen`, extracting verbatim mixed-script quotes and tagging missed concepts (*Balanced chemical equation*).
- **Verified live Google Sheets export:** approved grades, percentages, question breakdowns and weak topics exported live to a Google Sheet created in the teacher's own Drive, backed by automated end-to-end API tests (`node:test`) verifying the `HTTP 400` unapproved-export lock.

## Links

- **Live app (Cloud Run):** https://markmate-4948181971.asia-south1.run.app *(inactive till further notice)* | **Active (Render):** https://markmate-hlhw.onrender.com
- **Health probe:** https://markmate-4948181971.asia-south1.run.app/api/health *(inactive till further notice)* | **Active (Render):** https://markmate-hlhw.onrender.com/api/health
- **GitHub repository:** https://github.com/VikashSahuTech/MarkMate
- **README + rendered architecture diagrams:** https://vikashsahutech.github.io/MarkMate/

*(Remove the old `docs.google.com/spreadsheets/d/1nejh…` link. It belongs to a deactivated account and returns an error for judges.)*
