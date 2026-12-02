import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  applyTeacherReview,
  assertSubmissionApproved,
  countTeacherEdits,
  createSubmissionEntity,
  formatSubmissionCsv,
  normalizeGradeResult,
  sanitizeCell,
} from '../src/domain/grading.js';
import { ApprovalRequiredError, GeminiKeyError } from '../src/errors.js';
import { createApp } from '../src/app.js';
import { LocalJsonStore } from '../src/repositories/localJsonStore.js';
import { DEFAULT_RUBRICS } from '../src/schemas.js';
import { gradeAnswerSheet } from '../src/services/geminiGrader.js';
import { exportSubmissionToSheet } from '../src/services/sheetsExporter.js';

// Test fixtures are assembled at runtime so no token-shaped literal ever sits in source control.
const fakeOAuthToken = (label) => ['ya', '29', `.test-${label}`].join('');

describe('Domain & SOLID architecture guarantees', () => {
  const tempDirs = [];

  afterEach(async () => {
    while (tempDirs.length > 0) {
      await fs.rm(tempDirs.pop(), { recursive: true, force: true });
    }
  });

  it('clamps scores strictly within rubric bounds and tracks teacher overrides', () => {
    const rubric = DEFAULT_RUBRICS[0];
    const normalized = normalizeGradeResult(
      {
        student_identifier: 'Test Student',
        questions: [
          { question_id: 'Q1', score: 99, max_score: 99, confidence: 'high' },
          { question_id: 'Q2', score: -4, max_score: 5, confidence: 'invalid-level' },
        ],
      },
      rubric
    );

    assert.equal(normalized.questions[0].score, 2); // Q1 max_score in rubric is 2
    assert.equal(normalized.questions[1].score, 0); // clamped >= 0
    assert.equal(normalized.questions[1].confidence, 'medium');
    assert.equal(normalized.total_score, 2);

    const edited = structuredClone(normalized);
    edited.questions[1].score = 3;
    assert.equal(countTeacherEdits(normalized, edited), 1);
  });

  it('enforces approval gate and escapes CSV fields safely', () => {
    const rubric = DEFAULT_RUBRICS[0];
    const draftGrade = normalizeGradeResult(
      {
        student_identifier: 'Student, "Quoted"',
        questions: [{ question_id: 'Q1', score: 2, max_score: 2, confidence: 'high' }],
      },
      rubric
    );
    const sub = createSubmissionEntity({ rubric, aiDraft: draftGrade });

    assert.throws(() => assertSubmissionApproved(sub, 'exporting'), ApprovalRequiredError);

    applyTeacherReview(sub, rubric, { teacherFinal: draftGrade, approve: true });
    assertSubmissionApproved(sub, 'exporting');

    const { csvRow } = formatSubmissionCsv(sub);
    assert.ok(csvRow.includes('"Student, ""Quoted"""'));
  });

  it('serializes concurrent writes safely in LocalJsonStore', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'markmate-store-'));
    tempDirs.push(dir);
    const store = new LocalJsonStore(dir);
    const rubric = DEFAULT_RUBRICS[0];

    await Promise.all(
      Array.from({ length: 12 }, (_, idx) =>
        store.saveSubmission({
          id: `sub-concurrent-${idx}`,
          rubric_id: rubric.id,
          rubric_title: rubric.title,
          status: 'draft',
        })
      )
    );

    const saved = await store.listSubmissions();
    assert.equal(saved.length, 12);
  });

  it('falls back across Gemini models on 503 high-demand errors and surfaces invalid key errors', async () => {
    const rubric = DEFAULT_RUBRICS[0];
    const attemptedModels = [];

    const grade = await gradeAnswerSheet({
      imageBuffer: Buffer.from('fake-img'),
      mimeType: 'image/png',
      rubric,
      apiKey: 'fake-key-for-unit-test',
      clientFactory: () => ({
        models: {
          async generateContent({ model }) {
            attemptedModels.push(model);
            if (model === 'gemini-4-hydrogen') {
              throw new Error('{"error":{"code":503,"status":"UNAVAILABLE"}}');
            }
            return {
              text: JSON.stringify({
                student_identifier: 'Fallback Student',
                detected_languages: ['English'],
                questions: [
                  {
                    question_id: 'Q1',
                    transcribed_answer: 'Plants make food.',
                    quoted_evidence: ['Plants make food.'],
                    score: 2,
                    max_score: 2,
                    confidence: 'high',
                    feedback: 'Good.',
                    weak_topics: [],
                  },
                ],
                overall_weak_topics: [],
                overall_summary: 'Solid.',
              }),
            };
          },
        },
      }),
    });

    assert.deepEqual(attemptedModels, ['gemini-4-hydrogen', 'gemini-3.8-flash']);
    assert.equal(grade.student_identifier, 'Fallback Student');

    await assert.rejects(
      () =>
        gradeAnswerSheet({
          imageBuffer: Buffer.from('fake-img'),
          mimeType: 'image/png',
          rubric,
          apiKey: 'bad-key',
          clientFactory: () => ({
            models: {
              async generateContent() {
                throw new Error('401 API_KEY_INVALID');
              },
            },
          }),
        }),
      GeminiKeyError
    );
  });

  it('auto-creates a Google Sheet for signed-in teachers via injected sheetsFactory', async () => {
    const rubric = DEFAULT_RUBRICS[0];
    const sub = createSubmissionEntity({
      rubric,
      aiDraft: normalizeGradeResult(
        {
          student_identifier: 'Sheet Student',
          questions: [{ question_id: 'Q1', score: 2, max_score: 2 }],
        },
        rubric
      ),
    });
    sub.status = 'approved';

    const calls = [];
    const result = await exportSubmissionToSheet(sub, {
      workspaceToken: fakeOAuthToken('teacher'),
      sheetsFactory: () => ({
        spreadsheets: {
          async create() {
            calls.push('create');
            return { data: { spreadsheetId: 'new-sheet-123' } };
          },
          values: {
            async append({ spreadsheetId }) {
              calls.push(`append:${spreadsheetId}`);
              return { data: { updates: { updatedRange: 'Sheet1!A2:I2' } } };
            },
          },
        },
      }),
    });

    assert.deepEqual(calls, ['create', 'append:new-sheet-123']);
    assert.equal(result.createdNewSheet, true);
    assert.equal(result.spreadsheetId, 'new-sheet-123');
    assert.equal(result.updatedRange, 'Sheet1!A2:I2');
  });

  it('never leaks secret keys from health/settings and blocks public POST /api/settings in hosted mode', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'markmate-sec-'));
    tempDirs.push(dir);
    const store = new LocalJsonStore(dir);
    const fakeSecretKey = 'SUPER_SECRET_GEMINI_KEY_VALUE_1234';
    const fakeWorkspaceTok = fakeOAuthToken('workspace-canary');

    const app = createApp({
      store,
      appConfig: {
        port: 0,
        geminiApiKey: fakeSecretKey,
        geminiModel: 'gemini-4-hydrogen',
        googleOAuthClientId: 'public-client-id',
        sheetsSpreadsheetId: '',
        sheetsRange: 'Sheet1!A:I',
        workspaceAccessToken: fakeWorkspaceTok,
        classroomAccessToken: fakeWorkspaceTok,
        adminSetupToken: 'admin-secret',
        isHostedEnv: true,
      },
      isGeminiConfigured: () => true,
      updateRuntimeSettings: async () => {
        throw new Error('Should not be reached without admin token');
      },
    });

    const srv = await new Promise((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    const url = `http://127.0.0.1:${srv.address().port}`;
    try {
      const healthRaw = await (await fetch(`${url}/api/health`)).text();
      const settingsRaw = await (await fetch(`${url}/api/settings`)).text();
      assert.equal(healthRaw.includes(fakeSecretKey), false);
      assert.equal(healthRaw.includes(fakeWorkspaceTok), false);
      assert.equal(settingsRaw.includes(fakeSecretKey), false);
      assert.equal(settingsRaw.includes(fakeWorkspaceTok), false);

      const mutRes = await fetch(`${url}/api/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ geminiModel: 'tampered-model' }),
      });
      assert.equal(mutRes.status, 403);
    } finally {
      await new Promise((resolve) => srv.close(resolve));
    }
  });

  it('neutralises spreadsheet formula injection in exported text cells', () => {
    assert.equal(sanitizeCell('=HYPERLINK("http://x")'), `'=HYPERLINK("http://x")`);
    assert.equal(sanitizeCell('@SUM(A1)'), "'@SUM(A1)");
    assert.equal(sanitizeCell('Aarav Sharma'), 'Aarav Sharma');
    assert.equal(sanitizeCell(12), 12);
  });

  it('refuses to overwrite a corrupted database file with seed data', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'markmate-corrupt-'));
    tempDirs.push(dir);
    await fs.writeFile(path.join(dir, 'db.json'), '{not valid json', 'utf8');
    const store = new LocalJsonStore(dir);
    await assert.rejects(() => store.listRubrics(), /unreadable or corrupted/);
    assert.equal(await fs.readFile(path.join(dir, 'db.json'), 'utf8'), '{not valid json');
  });
});
