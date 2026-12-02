import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

let server;
let baseUrl;
let tempDataDir;

describe('MarkMate API end-to-end', () => {
  before(async () => {
    tempDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'markmate-test-'));
    process.env.DATA_DIR = tempDataDir;
    process.env.GOOGLE_SHEETS_SPREADSHEET_ID = '';
    process.env.GOOGLE_WORKSPACE_ACCESS_TOKEN = '';
    process.env.GOOGLE_CLASSROOM_ACCESS_TOKEN = '';
    const { createApp } = await import('../src/server.js');
    const app = createApp();
    await new Promise((resolve) => {
      server = app.listen(0, () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    if (tempDataDir) {
      await fs.rm(tempDataDir, { recursive: true, force: true });
    }
  });

  it('returns health status, settings, classroom courses, and seeded rubrics', async () => {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.status, 'ok');
    assert.equal(health.service, 'MarkMate');

    const rubricsRes = await fetch(`${baseUrl}/api/rubrics`);
    assert.equal(rubricsRes.status, 200);
    const { rubrics } = await rubricsRes.json();
    assert.ok(rubrics.length >= 2);

    const coursesRes = await fetch(`${baseUrl}/api/classroom/courses`);
    assert.equal(coursesRes.status, 200);
    const { courses } = await coursesRes.json();
    assert.ok(courses.length >= 1);
  });

  it('creates a custom rubric and rejects invalid rubric payloads cleanly', async () => {
    const badRes = await fetch(`${baseUrl}/api/rubrics`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: '', questions: [] }),
    });
    assert.equal(badRes.status, 400);

    const createRes = await fetch(`${baseUrl}/api/rubrics`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Unit Test Physics',
        subject: 'Physics',
        questions: [{ question_id: 'Q1', prompt: 'State Ohm law', max_score: 3, criteria: 'V=IR' }],
      }),
    });
    assert.equal(createRes.status, 201);
    const { rubric } = await createRes.json();
    assert.ok(rubric.id.startsWith('rubric-'));
  });

  it('grades demo sheet, blocks unapproved export/classroom push, allows teacher edit + approval, and exports CSV/Sheets/Classroom', async () => {
    const form = new FormData();
    form.append('rubric_id', 'rubric-science-bio-10');
    form.append('demo', 'true');
    form.append('demo_variant', '0');

    const gradeRes = await fetch(`${baseUrl}/api/grade`, {
      method: 'POST',
      body: form,
    });
    assert.equal(gradeRes.status, 201);
    const { submission } = await gradeRes.json();
    assert.equal(submission.status, 'draft');
    assert.ok(submission.ai_draft.questions.length > 0);

    // Must block export & classroom push before teacher approval
    const blockedExport = await fetch(`${baseUrl}/api/submissions/${submission.id}/export`, {
      method: 'POST',
    });
    assert.equal(blockedExport.status, 400);

    const blockedClassroom = await fetch(
      `${baseUrl}/api/submissions/${submission.id}/push-classroom`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }
    );
    assert.equal(blockedClassroom.status, 400);

    // Teacher edits Q2 score and approves
    const updatedFinal = structuredClone(submission.teacher_final);
    updatedFinal.questions[1].score = 5;

    const patchRes = await fetch(`${baseUrl}/api/submissions/${submission.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ teacher_final: updatedFinal, approve: true }),
    });
    assert.equal(patchRes.status, 200);
    const { submission: approved } = await patchRes.json();
    assert.equal(approved.status, 'approved');
    assert.equal(approved.teacher_edits_count, 1);
    assert.equal(approved.teacher_final.total_score, 10);

    // CSV download endpoint returns RFC4180 CSV content
    const csvRes = await fetch(`${baseUrl}/api/submissions/${submission.id}/csv`);
    assert.equal(csvRes.status, 200);
    const csvBody = await csvRes.text();
    assert.ok(csvBody.includes('Submission ID,Student,Rubric'));
    assert.ok(csvBody.includes(submission.id));

    // Export and Classroom push succeed after approval
    const exportRes = await fetch(`${baseUrl}/api/submissions/${submission.id}/export`, {
      method: 'POST',
    });
    assert.equal(exportRes.status, 200);
    const { submission: exported, exportResult } = await exportRes.json();
    assert.equal(exported.status, 'exported');
    assert.equal(exportResult.mode, 'local-preview');
    assert.ok(exportResult.csvRow.includes('10'));

    const pushRes = await fetch(`${baseUrl}/api/submissions/${submission.id}/push-classroom`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ courseId: 'demo-course-10a', courseWorkId: 'demo-cw-1' }),
    });
    assert.equal(pushRes.status, 200);
    const { classroomResult } = await pushRes.json();
    assert.equal(classroomResult.payload.draftGrade, 10);
  });

  it('returns 404 JSON for unknown API routes and missing submissions', async () => {
    const missingSub = await fetch(`${baseUrl}/api/submissions/sub-does-not-exist`);
    assert.equal(missingSub.status, 404);

    const unknownApi = await fetch(`${baseUrl}/api/unknown-endpoint`);
    assert.equal(unknownApi.status, 404);
    const body = await unknownApi.json();
    assert.equal(body.error, 'Not found');
  });
});
