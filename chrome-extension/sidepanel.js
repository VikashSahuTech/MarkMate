const API_BASE = 'https://markmate-hlhw.onrender.com';
let activeSub = null;
let demoCounter = 0;

const el = (id) => document.getElementById(id);

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function api(path, opts = {}) {
  const res = await fetch(`${API_BASE}${path}`, opts);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

async function detectClassroomTab() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const onClassroom = tab?.url?.includes('classroom.google.com');
    el('tabBadge').textContent = onClassroom ? 'Google Classroom Active' : 'Standalone Tab';
  } catch {
    el('tabBadge').textContent = 'Side Panel Ready';
  }
}

async function init() {
  await detectClassroomTab();
  const [{ rubrics }, { courses }] = await Promise.all([
    api('/api/rubrics'),
    api('/api/classroom/courses'),
  ]);
  el('spRubric').innerHTML = rubrics
    .map((r) => `<option value="${escapeHtml(r.id)}">${escapeHtml(r.title)}</option>`)
    .join('');
  el('spCourse').innerHTML = courses
    .map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`)
    .join('');
  await loadWork();
}

async function loadWork() {
  const courseId = el('spCourse').value;
  if (!courseId) return;
  const { courseWork } = await api(`/api/classroom/courses/${courseId}/coursework`);
  el('spWork').innerHTML = courseWork
    .map((cw) => `<option value="${escapeHtml(cw.id)}">${escapeHtml(cw.title)}</option>`)
    .join('');
}

function showSubmission(sub) {
  activeSub = sub;
  const res = sub.teacher_final;
  el('spReviewCard').style.display = 'block';
  el('spStudent').textContent = res.student_identifier;
  el('spScore').textContent = `Suggested Score: ${res.total_score} / ${res.max_total_score}`;
  el('spEvidence').innerHTML = res.questions
    .map(
      (q) =>
        `<div class="quote"><strong>${escapeHtml(q.question_id)} (${escapeHtml(q.score)}/${escapeHtml(q.max_score)}):</strong> ${escapeHtml((q.quoted_evidence || [])[0] || q.transcribed_answer)}</div>`
    )
    .join('');
  el('spStatus').textContent = '';
}

async function grade(demo) {
  const form = new FormData();
  form.append('rubric_id', el('spRubric').value);
  if (demo) {
    form.append('demo', 'true');
    form.append('demo_variant', String(demoCounter++));
  } else {
    const file = el('spFile').files?.[0];
    if (!file) return alert('Select an answer sheet photo first.');
    form.append('image', file);
  }
  const { submission } = await api('/api/grade', { method: 'POST', body: form });
  showSubmission(submission);
}

el('spCourse').addEventListener('change', loadWork);
el('spGradeBtn').addEventListener('click', () => grade(false).catch((e) => alert(e.message)));
el('spDemoBtn').addEventListener('click', () => grade(true).catch((e) => alert(e.message)));

el('spApprovePush').addEventListener('click', async () => {
  if (!activeSub) return;
  try {
    await api(`/api/submissions/${activeSub.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ teacher_final: activeSub.teacher_final, approve: true }),
    });
    const { classroomResult } = await api(`/api/submissions/${activeSub.id}/push-classroom`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        courseId: el('spCourse').value,
        courseWorkId: el('spWork').value,
      }),
    });
    el('spStatus').textContent =
      classroomResult.mode === 'google-classroom'
        ? `Pushed draftGrade ${classroomResult.draftGrade} to Google Classroom!`
        : `Approved & previewed Classroom push (${classroomResult.payload.draftGrade}/${classroomResult.payload.maxPoints}).`;
  } catch (err) {
    el('spStatus').textContent = err.message;
  }
});

init().catch((err) => {
  el('tabBadge').textContent = 'Start server :8080';
  console.error(err);
});
