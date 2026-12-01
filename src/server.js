import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import multer from 'multer';
import { config, isGeminiConfigured, updateRuntimeSettings } from './config.js';
import {
  listClassroomCourseWork,
  listClassroomCourses,
  pushGradeToClassroom,
} from './services/classroomExporter.js';
import {
  GeminiKeyError,
  generateDemoGrade,
  gradeAnswerSheet,
  normalizeGradeResult,
} from './services/geminiGrader.js';
import { exportSubmissionToSheet } from './services/sheetsExporter.js';
import {
  createRubric,
  getRubric,
  getStorageMode,
  getSubmission,
  listRubrics,
  listSubmissions,
  saveSubmission,
} from './services/storage.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 12 * 1024 * 1024 },
});

function maskSecret(val) {
  if (!val || val.length < 6) return val ? '***' : '';
  return `...${val.slice(-4)}`;
}

function getBearerToken(req) {
  return req.headers.authorization?.replace(/^Bearer\s+/i, '').trim() || '';
}

export function createApp() {
  const app = express();
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-Gemini-Key');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });
  app.use(express.json({ limit: '15mb' }));
  app.use(express.static(PUBLIC_DIR, { extensions: ['html'] }));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'MarkMate',
      geminiConfigured: isGeminiConfigured(),
      geminiKeyMasked: isGeminiConfigured() ? maskSecret(config.geminiApiKey) : '',
      geminiModel: config.geminiModel,
      googleOAuthClientId: config.googleOAuthClientId,
      storageMode: getStorageMode(),
      sheetsConfigured: Boolean(config.sheetsSpreadsheetId),
      workspaceTokenConfigured: Boolean(config.workspaceAccessToken),
      classroomTokenConfigured: Boolean(config.classroomAccessToken),
    });
  });

  app.get('/api/settings', (_req, res) => {
    res.json({
      geminiConfigured: isGeminiConfigured(),
      geminiKeyMasked: isGeminiConfigured() ? maskSecret(config.geminiApiKey) : '',
      geminiModel: config.geminiModel,
      googleOAuthClientId: config.googleOAuthClientId,
      sheetsSpreadsheetId: config.sheetsSpreadsheetId,
      sheetsRange: config.sheetsRange,
      workspaceTokenConfigured: Boolean(config.workspaceAccessToken),
      classroomTokenConfigured: Boolean(config.classroomAccessToken),
    });
  });

  app.post('/api/settings', async (req, res, next) => {
    try {
      await updateRuntimeSettings(req.body || {});
      res.json({
        saved: true,
        geminiConfigured: isGeminiConfigured(),
        geminiKeyMasked: isGeminiConfigured() ? maskSecret(config.geminiApiKey) : '',
        geminiModel: config.geminiModel,
        googleOAuthClientId: config.googleOAuthClientId,
        sheetsSpreadsheetId: config.sheetsSpreadsheetId,
        workspaceTokenConfigured: Boolean(config.workspaceAccessToken),
        classroomTokenConfigured: Boolean(config.classroomAccessToken),
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/rubrics', async (_req, res, next) => {
    try {
      const rubrics = await listRubrics();
      res.json({ rubrics });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/rubrics', async (req, res, next) => {
    try {
      const { title, subject, language_hint, questions } = req.body || {};
      if (!title || !Array.isArray(questions) || questions.length === 0) {
        return res.status(400).json({ error: 'Title and at least one question are required.' });
      }
      const rubric = {
        id: `rubric-${crypto.randomUUID().slice(0, 8)}`,
        title: String(title).trim(),
        subject: String(subject || 'General').trim(),
        language_hint: String(language_hint || 'English / Hindi / Kannada').trim(),
        questions: questions.map((q, idx) => ({
          question_id: String(q.question_id || `Q${idx + 1}`).trim(),
          prompt: String(q.prompt || '').trim(),
          max_score: Math.max(1, Number(q.max_score) || 5),
          criteria: String(q.criteria || '').trim(),
        })),
      };
      await createRubric(rubric);
      res.status(201).json({ rubric });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/grade', upload.single('image'), async (req, res, next) => {
    try {
      const rubricId = req.body?.rubric_id;
      const teacherNotes = req.body?.teacher_notes || '';
      const useDemo = req.body?.demo === 'true';

      const rubric = await getRubric(rubricId);
      if (!rubric) {
        return res.status(404).json({ error: 'Selected rubric not found.' });
      }

      let aiDraft;
      let imageDataUrl = null;

      if (req.file) {
        imageDataUrl = `data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}`;
      }

      if (useDemo) {
        const variant = Number(req.body?.demo_variant || 0);
        aiDraft = generateDemoGrade(rubric, variant);
      } else {
        if (!req.file) {
          return res.status(400).json({ error: 'Please upload or capture an answer sheet image.' });
        }
        aiDraft = await gradeAnswerSheet({
          imageBuffer: req.file.buffer,
          mimeType: req.file.mimetype,
          rubric,
          teacherNotes,
          apiKey: String(req.headers['x-gemini-key'] || ''),
        });
      }

      const submission = {
        id: `sub-${crypto.randomUUID().slice(0, 8)}`,
        rubric_id: rubric.id,
        rubric_title: rubric.title,
        image_preview: imageDataUrl,
        ai_draft: aiDraft,
        teacher_final: structuredClone(aiDraft),
        status: 'draft',
        teacher_edits_count: 0,
        created_at: new Date().toISOString(),
        approved_at: null,
        exported_at: null,
      };

      await saveSubmission(submission);
      res.status(201).json({ submission });
    } catch (err) {
      if (err instanceof GeminiKeyError) {
        return res.status(400).json({ error: err.message, code: 'GEMINI_KEY_REQUIRED' });
      }
      next(err);
    }
  });

  app.get('/api/submissions', async (_req, res, next) => {
    try {
      const submissions = await listSubmissions();
      res.json({ submissions });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/submissions/:id', async (req, res, next) => {
    try {
      const submission = await getSubmission(req.params.id);
      if (!submission) {
        return res.status(404).json({ error: 'Submission not found.' });
      }
      res.json({ submission });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/submissions/:id', async (req, res, next) => {
    try {
      const submission = await getSubmission(req.params.id);
      if (!submission) {
        return res.status(404).json({ error: 'Submission not found.' });
      }
      const rubric = await getRubric(submission.rubric_id);
      if (!rubric) {
        return res.status(404).json({ error: 'Associated rubric not found.' });
      }

      const { teacher_final, approve } = req.body || {};
      if (!teacher_final) {
        return res.status(400).json({ error: 'teacher_final payload is required.' });
      }

      const normalizedFinal = normalizeGradeResult(teacher_final, rubric);

      let editsCount = 0;
      for (const qFinal of normalizedFinal.questions) {
        const qDraft = submission.ai_draft.questions.find(
          (q) => q.question_id === qFinal.question_id
        );
        if (qDraft && (qDraft.score !== qFinal.score || qDraft.feedback !== qFinal.feedback)) {
          editsCount += 1;
        }
      }

      submission.teacher_final = normalizedFinal;
      submission.teacher_edits_count = editsCount;
      if (approve) {
        submission.status = 'approved';
        submission.approved_at = new Date().toISOString();
      }

      await saveSubmission(submission);
      res.json({ submission });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/submissions/:id/export', async (req, res, next) => {
    try {
      const submission = await getSubmission(req.params.id);
      if (!submission) {
        return res.status(404).json({ error: 'Submission not found.' });
      }

      const bearer = getBearerToken(req);
      const exportResult = await exportSubmissionToSheet(submission, {
        workspaceToken: bearer || req.body?.workspaceToken || '',
        spreadsheetId: req.body?.spreadsheetId || '',
      });
      submission.status = 'exported';
      submission.exported_at = new Date().toISOString();
      await saveSubmission(submission);

      res.json({ submission, exportResult });
    } catch (err) {
      if (
        err.message?.includes('Teacher approval is required') ||
        err.message?.includes('Sign in with Google') ||
        err.message?.includes('Invalid Workspace credential') ||
        err.message?.includes('Select all') ||
        err.message?.includes('4948181971-compute')
      ) {
        return res.status(400).json({ error: err.message });
      }
      next(err);
    }
  });

  app.get('/api/classroom/courses', async (req, res, next) => {
    try {
      const token = getBearerToken(req);
      const result = await listClassroomCourses(token);
      res.json(result);
    } catch (err) {
      if (err.message?.includes('Classroom Teacher token not authorized yet')) {
        return res.status(400).json({ error: err.message });
      }
      next(err);
    }
  });

  app.get('/api/classroom/courses/:courseId/coursework', async (req, res, next) => {
    try {
      const token = getBearerToken(req);
      const result = await listClassroomCourseWork(req.params.courseId, token);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/submissions/:id/push-classroom', async (req, res, next) => {
    try {
      const submission = await getSubmission(req.params.id);
      if (!submission) {
        return res.status(404).json({ error: 'Submission not found.' });
      }
      const bearer = getBearerToken(req);
      const { courseId, courseWorkId, studentSubmissionId, workspaceToken } = req.body || {};
      const classroomResult = await pushGradeToClassroom({
        courseId: courseId || 'demo-course-10a',
        courseWorkId: courseWorkId || 'auto-create',
        studentSubmissionId,
        submission,
        overrideToken: bearer || workspaceToken || '',
      });
      res.json({ submission, classroomResult });
    } catch (err) {
      if (err.message?.includes('Teacher approval is required')) {
        return res.status(400).json({ error: err.message });
      }
      next(err);
    }
  });

  app.use((req, res) => {
    if (req.path.startsWith('/api/')) {
      return res.status(404).json({ error: 'Not found' });
    }
    res.status(404).sendFile(path.join(PUBLIC_DIR, '404.html'));
  });

  app.use((err, _req, res, _next) => {
    console.error('[MarkMate Error]', err);
    res.status(500).json({ error: err.message || 'Internal server error' });
  });

  return app;
}

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  const app = createApp();
  app.listen(config.port, () => {
    process.stdout.write(`MarkMate running at http://localhost:${config.port}\n`);
  });
}
