const state = {
  rubrics: [],
  submissions: [],
  activeSubmission: null,
  selectedFile: null,
  demoVariant: 0,
  googleOAuthClientId: '',
  teacherAccessToken: sessionStorage.getItem('markmate_teacher_token') || '',
  teacherSpreadsheetId: sessionStorage.getItem('markmate_teacher_sheet_id') || '',
};

const TEACHER_SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/classroom.courses.readonly',
  'https://www.googleapis.com/auth/classroom.coursework.students',
  'https://www.googleapis.com/auth/classroom.announcements',
].join(' ');

const el = (id) => document.getElementById(id);

function authHeaders(extra = {}) {
  const headers = { ...extra };
  if (state.teacherAccessToken) {
    headers.Authorization = `Bearer ${state.teacherAccessToken}`;
  }
  return headers;
}

function getUserGeminiKey() {
  try {
    return localStorage.getItem('markmate_gemini_key') || '';
  } catch {
    return '';
  }
}

async function api(url, options = {}) {
  const headers = authHeaders(options.headers || {});
  // Bring-your-own-key: sent only with grading requests, never stored on the server.
  if (url.startsWith('/api/grade') && getUserGeminiKey()) {
    headers['X-Gemini-Key'] = getUserGeminiKey();
  }
  const res = await fetch(url, { ...options, headers });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function setActiveStep(stepNum) {
  for (let i = 1; i <= 4; i++) {
    el(`step${i}Indicator`).classList.toggle('active', i <= stepNum);
  }
}

function showError(msg) {
  const banner = el('errorBanner');
  if (!msg) {
    banner.classList.add('hidden');
    banner.textContent = '';
    return;
  }
  banner.textContent = msg;
  banner.classList.remove('hidden');
}

function updateSignInButton() {
  const btn = el('btnGoogleSignIn');
  if (state.teacherAccessToken) {
    btn.textContent = '✓ Google Teacher Connected';
    btn.classList.remove('btn-accent');
    btn.classList.add('btn-primary');
  } else {
    btn.textContent = 'Sign in with Google (Teacher)';
    btn.classList.add('btn-accent');
    btn.classList.remove('btn-primary');
  }
}

/**
 * Opens standard 1-click Google OAuth popup (Google Identity Services) — zero token copy-pasting!
 */
function signInWithGooglePopup() {
  return new Promise((resolve, reject) => {
    if (!state.googleOAuthClientId) {
      el('settingsModal').showModal();
      reject(
        new Error(
          'To enable the 1-Click Google Sign-In popup, add your GOOGLE_OAUTH_CLIENT_ID once in Setup (or Cloud Run env vars).'
        )
      );
      return;
    }
    if (!window.google?.accounts?.oauth2) {
      reject(new Error('Google Sign-In library is still loading. Please try again in 2 seconds.'));
      return;
    }

    const tokenClient = window.google.accounts.oauth2.initTokenClient({
      client_id: state.googleOAuthClientId,
      scope: TEACHER_SCOPES,
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          reject(new Error(resp.error_description || resp.error || 'Google Sign-In cancelled.'));
          return;
        }
        state.teacherAccessToken = resp.access_token;
        sessionStorage.setItem('markmate_teacher_token', resp.access_token);
        updateSignInButton();
        resolve(resp.access_token);
      },
    });
    tokenClient.requestAccessToken({ prompt: 'select_account consent' });
  });
}

function updateGeminiPill() {
  const gem = el('pillGemini');
  const ready = Boolean(getUserGeminiKey()) || state.serverKey;
  gem.textContent = ready
    ? `Gemini 4 Ready (${state.geminiModel || 'gemini-4-hydrogen'})`
    : 'Add your Gemini key to grade (Setup)';
  gem.classList.toggle('ok', ready);
}

async function loadHealth() {
  try {
    const h = await api('/api/health');
    state.googleOAuthClientId = h.googleOAuthClientId || '';
    state.geminiModel = h.geminiModel;
    state.serverKey = h.geminiConfigured;
    updateGeminiPill();
    updateSignInButton();
  } catch {
    el('pillGemini').textContent = 'Server offline';
  }
}

function renderRubricPreview() {
  const rubric = state.rubrics.find((r) => r.id === el('rubricSelect').value);
  if (!rubric) return;
  el('rubricPreview').innerHTML = rubric.questions
    .map(
      (q) =>
        `<div><strong>${q.question_id} (${q.max_score}m):</strong> ${q.prompt}<br><span class="muted">${q.criteria}</span></div>`
    )
    .join('<hr style="border:none;border-top:1px solid #d8e5df;margin:6px 0;">');
}

async function loadRubrics() {
  const { rubrics } = await api('/api/rubrics');
  state.rubrics = rubrics;
  el('rubricSelect').innerHTML = rubrics
    .map((r) => `<option value="${r.id}">${r.title}</option>`)
    .join('');
  renderRubricPreview();
}

async function loadSubmissions() {
  const { submissions } = await api('/api/submissions');
  state.submissions = submissions;
  el('historyCount').textContent = `${submissions.length} submissions`;

  const topicCounts = new Map();
  for (const s of submissions) {
    const res = s.teacher_final || s.ai_draft;
    for (const t of res.overall_weak_topics || []) {
      topicCounts.set(t, (topicCounts.get(t) || 0) + 1);
    }
  }
  el('classInsights').innerHTML =
    topicCounts.size === 0
      ? '<span class="muted">Weak topic trends across the class will appear here.</span>'
      : [...topicCounts.entries()]
          .sort((a, b) => b[1] - a[1])
          .map(([t, c]) => `<span class="chip chip-warn">${t} (${c})</span>`)
          .join('');

  el('historyBody').innerHTML = submissions
    .map((s) => {
      const res = s.teacher_final || s.ai_draft;
      const topics = (res.overall_weak_topics || []).join(', ') || 'None';
      return `
        <tr>
          <td><strong>${res.student_identifier}</strong></td>
          <td>${s.rubric_title}</td>
          <td><strong>${res.total_score} / ${res.max_total_score}</strong></td>
          <td>${topics}</td>
          <td><span class="chip">${s.status.toUpperCase()}</span></td>
          <td><button class="btn btn-ghost btn-sm" onclick="openSubmission('${s.id}')">Review</button></td>
        </tr>
      `;
    })
    .join('');
}

window.openSubmission = (id) => {
  const sub = state.submissions.find((s) => s.id === id);
  if (sub) renderReview(sub);
};

function renderReview(submission) {
  state.activeSubmission = structuredClone(submission);
  const data = state.activeSubmission.teacher_final || state.activeSubmission.ai_draft;

  el('emptyReviewState').classList.add('hidden');
  el('reviewContent').classList.remove('hidden');
  el('totalScoreBadge').classList.remove('hidden');
  el('exportResultBox').classList.add('hidden');
  el('classroomBar').classList.add('hidden');

  const sheetWrap = el('reviewSheetPreviewWrap');
  const sheetImg = el('reviewSheetImg');
  if (submission.image_preview) {
    sheetImg.src = submission.image_preview;
    sheetImg.classList.remove('zoomed');
    sheetWrap.classList.remove('hidden');
  } else {
    sheetWrap.classList.add('hidden');
  }

  setActiveStep(submission.status === 'draft' ? 3 : 4);

  el('reviewMeta').textContent = `Status: ${submission.status.toUpperCase()} • ${submission.rubric_title}`;
  el('studentNameInput').value = data.student_identifier;
  el('totalScoreBadge').textContent = `${data.total_score} / ${data.max_total_score}`;
  el('languageChips').innerHTML = (data.detected_languages || [])
    .map((l) => `<span class="chip">${l}</span>`)
    .join('');

  el('questionsList').innerHTML = data.questions
    .map((q, idx) => {
      const lowConf = q.confidence === 'low';
      const evidenceHtml = (q.quoted_evidence || []).map((line) => `“${line}”`).join('<br>');
      const weakHtml = (q.weak_topics || [])
        .map((t) => `<span class="chip chip-warn">${t}</span>`)
        .join('');

      return `
        <div class="q-card ${lowConf ? 'low-confidence' : ''}">
          <div class="q-top">
            <span class="q-title">${q.question_id} ${
              lowConf ? '<span class="chip chip-warn">Needs Review</span>' : ''
            }</span>
            <div class="q-score-edit">
              <input
                type="number"
                step="0.5"
                min="0"
                max="${q.max_score}"
                value="${q.score}"
                data-qidx="${idx}"
                class="q-score-input"
              />
              <span>/ ${q.max_score}</span>
            </div>
          </div>
          <div class="transcription"><strong>Transcribed:</strong> ${q.transcribed_answer}</div>
          <div class="evidence-box"><strong>Quoted Evidence:</strong><br>${evidenceHtml || 'No direct quote'}</div>
          <div class="chips-row">${weakHtml}</div>
          <label class="field-label">Teacher-Editable Feedback</label>
          <textarea class="input textarea q-feedback-input" data-qidx="${idx}" rows="2">${q.feedback}</textarea>
        </div>
      `;
    })
    .join('');

  document.querySelectorAll('.q-score-input').forEach((inp) => {
    inp.addEventListener('input', () => {
      const idx = Number(inp.dataset.qidx);
      const q = state.activeSubmission.teacher_final.questions[idx];
      q.score = Math.max(0, Math.min(q.max_score, Number(inp.value) || 0));
      const newTotal = state.activeSubmission.teacher_final.questions.reduce(
        (sum, item) => sum + item.score,
        0
      );
      state.activeSubmission.teacher_final.total_score = newTotal;
      el('totalScoreBadge').textContent = `${newTotal} / ${state.activeSubmission.teacher_final.max_total_score}`;
    });
  });

  document.querySelectorAll('.q-feedback-input').forEach((ta) => {
    ta.addEventListener('input', () => {
      const idx = Number(ta.dataset.qidx);
      state.activeSubmission.teacher_final.questions[idx].feedback = ta.value;
    });
  });

  el('weakTopicsChips').innerHTML =
    (data.overall_weak_topics || []).length === 0
      ? '<span class="chip">No weak topics flagged</span>'
      : data.overall_weak_topics.map((t) => `<span class="chip chip-warn">${t}</span>`).join('');

  el('overallSummaryInput').value = data.overall_summary || '';
  const notApproved = submission.status === 'draft';
  el('btnExportSheets').disabled = notApproved;
  el('btnPushClassroom').disabled = notApproved;
  el('btnDownloadCsv').disabled = notApproved;
}

async function handleGrade({ demo = false, fileOverride = null }) {
  showError('');
  const rubricId = el('rubricSelect').value;
  const targetFile = fileOverride || state.selectedFile;

  if (!demo && !targetFile) {
    showError('Upload a handwritten sheet photo or click one of the 1-Click Sample Sheets above.');
    return;
  }

  setActiveStep(2);
  const btn = demo ? el('btnDemoSample') : el('btnGrade');
  const origText = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Gemini 4 Reading & Scoring...';
  document.querySelectorAll('.btn-sample').forEach((b) => (b.disabled = true));

  try {
    const form = new FormData();
    form.append('rubric_id', rubricId);
    form.append('teacher_notes', el('teacherNotes').value);
    if (demo) {
      form.append('demo', 'true');
      form.append('demo_variant', String(state.demoVariant++));
    } else {
      form.append('image', targetFile);
    }

    const { submission } = await api('/api/grade', { method: 'POST', body: form });
    renderReview(submission);
    await loadSubmissions();
  } catch (err) {
    showError(err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = origText;
    document.querySelectorAll('.btn-sample').forEach((b) => (b.disabled = false));
  }
}

// 1-Click Sample Handwritten Sheet buttons (loads real PNG and grades live with Gemini 4)
document.querySelectorAll('.btn-sample').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const sampleUrl = btn.dataset.sample;
    showError('');
    try {
      const resp = await fetch(sampleUrl);
      const blob = await resp.blob();
      const fileName = sampleUrl.split('/').pop() || 'sample.png';
      const file = new File([blob], fileName, { type: blob.type || 'image/png' });
      state.selectedFile = file;
      el('uploadPreviewImg').src = sampleUrl;
      el('uploadPreviewImg').classList.remove('hidden');
      el('uploadPlaceholder').classList.add('hidden');
      await handleGrade({ demo: false, fileOverride: file });
    } catch (err) {
      showError(err.message);
    }
  });
});

el('uploadZone').addEventListener('click', () => el('sheetInput').click());

el('sheetInput').addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  state.selectedFile = file;
  const url = URL.createObjectURL(file);
  el('uploadPreviewImg').src = url;
  el('uploadPreviewImg').classList.remove('hidden');
  el('uploadPlaceholder').classList.add('hidden');
});

el('rubricSelect').addEventListener('change', renderRubricPreview);

el('gradeForm').addEventListener('submit', (e) => {
  e.preventDefault();
  handleGrade({ demo: false });
});

el('btnDemoSample').addEventListener('click', () => handleGrade({ demo: true }));

el('btnGoogleSignIn').addEventListener('click', async () => {
  showError('');
  try {
    await signInWithGooglePopup();
  } catch (err) {
    showError(err.message);
  }
});

el('btnApprove').addEventListener('click', async () => {
  if (!state.activeSubmission) return;
  showError('');
  state.activeSubmission.teacher_final.student_identifier = el('studentNameInput').value;
  state.activeSubmission.teacher_final.overall_summary = el('overallSummaryInput').value;

  try {
    const { submission } = await api(`/api/submissions/${state.activeSubmission.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        teacher_final: state.activeSubmission.teacher_final,
        approve: true,
      }),
    });
    renderReview(submission);
    await loadSubmissions();
  } catch (err) {
    showError(err.message);
  }
});

async function runSheetsExport() {
  const { submission, exportResult } = await api(
    `/api/submissions/${state.activeSubmission.id}/export`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ spreadsheetId: state.teacherSpreadsheetId }),
    }
  );
  if (exportResult.spreadsheetId && state.teacherAccessToken) {
    state.teacherSpreadsheetId = exportResult.spreadsheetId;
    sessionStorage.setItem('markmate_teacher_sheet_id', exportResult.spreadsheetId);
  }
  renderReview(submission);
  await loadSubmissions();
  const box = el('exportResultBox');
  box.classList.remove('hidden', 'export-error');
  if (exportResult.mode === 'google-sheets') {
    const openLink = exportResult.spreadsheetUrl
      ? ` — <a href="${exportResult.spreadsheetUrl}" target="_blank" rel="noopener" style="color:#0e613b;font-weight:800;text-decoration:underline;">Open Google Sheet ↗</a>`
      : '';
    box.innerHTML = `<strong>Exported to Google Sheets!</strong> (${exportResult.updatedRange})${openLink}`;
  } else {
    box.innerHTML = `<strong>Export Preview:</strong> ${exportResult.message}<br><code>${exportResult.csvRow}</code>`;
  }
}

el('btnExportSheets').addEventListener('click', async () => {
  if (!state.activeSubmission) return;
  showError('');
  const box = el('exportResultBox');
  try {
    if (!state.teacherAccessToken && state.googleOAuthClientId) {
      await signInWithGooglePopup();
    }
    await runSheetsExport();
  } catch (err) {
    box.classList.remove('hidden');
    box.classList.add('export-error');
    box.innerHTML = `<strong>Export Notice:</strong> ${err.message}`;
  }
});

async function loadCourseWorkForSelected() {
  const courseId = el('classroomCourseSelect').value;
  if (!courseId) return;
  const { courseWork } = await api(`/api/classroom/courses/${courseId}/coursework`);
  el('classroomWorkSelect').innerHTML = courseWork
    .map((cw) => `<option value="${cw.id}">${cw.title}</option>`)
    .join('');
}

el('btnPushClassroom').addEventListener('click', async () => {
  showError('');
  const box = el('exportResultBox');
  try {
    if (!state.teacherAccessToken && state.googleOAuthClientId) {
      await signInWithGooglePopup();
    }
    const { courses } = await api('/api/classroom/courses');
    if (!courses.length) {
      box.classList.remove('hidden');
      box.classList.add('export-error');
      box.innerHTML =
        '<strong>No active Teacher classes found on this Google account.</strong> Create a class at <a href="https://classroom.google.com" target="_blank" rel="noopener">classroom.google.com</a> first.';
      return;
    }
    el('classroomCourseSelect').innerHTML = courses
      .map((c) => `<option value="${c.id}">${c.name}</option>`)
      .join('');
    await loadCourseWorkForSelected();
    el('classroomBar').classList.remove('hidden');
  } catch (err) {
    box.classList.remove('hidden');
    box.classList.add('export-error');
    box.innerHTML = `<strong>Classroom Notice:</strong> ${err.message}`;
  }
});

el('classroomCourseSelect').addEventListener('change', loadCourseWorkForSelected);

el('btnConfirmPushClassroom').addEventListener('click', async () => {
  if (!state.activeSubmission) return;
  showError('');
  const box = el('exportResultBox');
  const btn = el('btnConfirmPushClassroom');
  btn.disabled = true;
  btn.textContent = 'Posting...';
  try {
    const { classroomResult } = await api(
      `/api/submissions/${state.activeSubmission.id}/push-classroom`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          courseId: el('classroomCourseSelect').value,
          courseWorkId: el('classroomWorkSelect').value,
        }),
      }
    );
    box.classList.remove('hidden', 'export-error');
    if (classroomResult.mode === 'google-classroom') {
      const linkHtml = classroomResult.classroomLink
        ? ` — <a href="${classroomResult.classroomLink}" target="_blank" rel="noopener" style="color:#0e613b;font-weight:800;text-decoration:underline;">Open in Google Classroom ↗</a>`
        : '';
      const extraNote = classroomResult.note
        ? `<br><span class="muted">${classroomResult.note}</span>`
        : '';
      box.innerHTML = `<strong>Posted Live to Google Classroom!</strong> Score: <code>${classroomResult.draftGrade} / ${classroomResult.maxPoints}</code>${linkHtml}${extraNote}`;
    } else {
      box.innerHTML = `<strong>Classroom Preview:</strong> ${classroomResult.message}<br><code>${JSON.stringify(classroomResult.payload)}</code>`;
    }
  } catch (err) {
    box.classList.remove('hidden');
    box.classList.add('export-error');
    box.innerHTML = `<strong>Classroom Push Failed:</strong> ${err.message}`;
  } finally {
    btn.disabled = false;
    btn.textContent = 'Post to Classroom';
  }
});

el('reviewSheetImg').addEventListener('click', () => {
  el('reviewSheetImg').classList.toggle('zoomed');
});

el('btnDownloadCsv').addEventListener('click', () => {
  if (!state.activeSubmission) return;
  const sub = state.activeSubmission;
  const f = sub.teacher_final || sub.ai_draft;
  const pct = Math.round((f.total_score / (f.max_total_score || 1)) * 100);
  const qBreakdown = f.questions.map((q) => `${q.question_id}: ${q.score}/${q.max_score}`).join(' | ');
  const header =
    'Submission ID,Student,Rubric,Total Score,Max Score,Percentage,Weak Topics,Question Breakdown,Approved At';
  const row = [
    sub.id,
    f.student_identifier,
    sub.rubric_title,
    f.total_score,
    f.max_total_score,
    `${pct}%`,
    (f.overall_weak_topics || []).join(', ') || 'None',
    qBreakdown,
    sub.approved_at || new Date().toISOString(),
  ]
    .map((v) => `"${String(v).replace(/"/g, '""')}"`)
    .join(',');
  const blob = new Blob([`${header}\n${row}\n`], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `markmate-${sub.id}.csv`;
  a.click();
});

el('btnCopyClassroom').addEventListener('click', async () => {
  if (!state.activeSubmission) return;
  const f = state.activeSubmission.teacher_final;
  const text = `${f.student_identifier} — Score: ${f.total_score}/${f.max_total_score}\nFeedback: ${f.overall_summary}\nFocus Areas: ${(f.overall_weak_topics || []).join(', ') || 'None'}`;
  await navigator.clipboard.writeText(text);
  el('btnCopyClassroom').textContent = 'Copied!';
  setTimeout(() => {
    el('btnCopyClassroom').textContent = 'Copy Summary';
  }, 1500);
});

el('btnNewRubric').addEventListener('click', () => el('rubricModal').showModal());
el('btnCloseModal').addEventListener('click', () => el('rubricModal').close());

el('newRubricForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const { rubric } = await api('/api/rubrics', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: el('newRubricTitle').value,
        subject: el('newRubricSubject').value,
        questions: [
          {
            question_id: 'Q1',
            prompt: el('newRubricPrompt').value,
            max_score: Number(el('newRubricMax').value),
            criteria: el('newRubricCriteria').value,
          },
        ],
      }),
    });
    el('rubricModal').close();
    await loadRubrics();
    el('rubricSelect').value = rubric.id;
    renderRubricPreview();
  } catch (err) {
    showError(err.message);
  }
});

el('btnSettings').addEventListener('click', async () => {
  const s = await api('/api/settings');
  el('cfgOAuthClientId').value = s.googleOAuthClientId || '';
  el('cfgGeminiModel').value = s.geminiModel || 'gemini-4-hydrogen';
  el('cfgSheetId').value = s.sheetsSpreadsheetId || '';
  el('cfgGeminiKey').value = getUserGeminiKey();
  el('settingsModal').showModal();
});

el('btnCloseSettings').addEventListener('click', () => el('settingsModal').close());

el('settingsForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  showError('');
  try {
    // Bring-your-own-key: keep the Gemini key in this browser only.
    try {
      const k = el('cfgGeminiKey').value.trim();
      if (k) localStorage.setItem('markmate_gemini_key', k);
      else localStorage.removeItem('markmate_gemini_key');
    } catch {
      /* storage unavailable */
    }
    await api('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        googleOAuthClientId: el('cfgOAuthClientId').value,
        geminiModel: el('cfgGeminiModel').value,
        sheetsSpreadsheetId: el('cfgSheetId').value,
        workspaceAccessToken: el('cfgWorkspaceToken').value,
        classroomAccessToken: el('cfgClassroomToken').value,
      }),
    });
    el('cfgWorkspaceToken').value = '';
    el('cfgClassroomToken').value = '';
    el('settingsModal').close();
    await loadHealth();
  } catch (err) {
    showError(err.message);
  }
});

(async function init() {
  await Promise.all([loadHealth(), loadRubrics(), loadSubmissions()]);
})();
