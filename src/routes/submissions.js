import { Router } from 'express';
import multer from 'multer';
import {
  applyTeacherReview,
  assertSubmissionApproved,
  createSubmissionEntity,
  formatSubmissionCsv,
} from '../domain/grading.js';
import { assertFound, ValidationError } from '../errors.js';
import { asyncHandler, getBearerToken } from '../http/utils.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 12 * 1024 * 1024 },
});

export function createSubmissionsRouter({
  store,
  grader,
  sheetsExporter,
  classroomExporter,
}) {
  const router = Router();

  router.post(
    '/grade',
    upload.single('image'),
    asyncHandler(async (req, res) => {
      const rubricId = req.body?.rubric_id;
      const teacherNotes = req.body?.teacher_notes || '';
      const useDemo = req.body?.demo === 'true';

      const rubric = assertFound(await store.getRubric(rubricId), 'Selected rubric');
      const imageDataUrl = req.file
        ? `data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}`
        : null;

      let aiDraft;
      if (useDemo) {
        aiDraft = grader.generateDemoGrade(rubric, Number(req.body?.demo_variant || 0));
      } else {
        if (!req.file) {
          throw new ValidationError('Please upload or capture an answer sheet image.');
        }
        aiDraft = await grader.gradeAnswerSheet({
          imageBuffer: req.file.buffer,
          mimeType: req.file.mimetype,
          rubric,
          teacherNotes,
          apiKey: String(req.headers['x-gemini-key'] || ''),
        });
      }

      const submission = createSubmissionEntity({ rubric, aiDraft, imageDataUrl });
      await store.saveSubmission(submission);
      res.status(201).json({ submission });
    })
  );

  router.get(
    '/submissions',
    asyncHandler(async (_req, res) => {
      const submissions = await store.listSubmissions();
      res.json({ submissions });
    })
  );

  router.get(
    '/submissions/:id',
    asyncHandler(async (req, res) => {
      const submission = assertFound(await store.getSubmission(req.params.id), 'Submission');
      res.json({ submission });
    })
  );

  router.get(
    '/submissions/:id/csv',
    asyncHandler(async (req, res) => {
      const submission = assertFound(await store.getSubmission(req.params.id), 'Submission');
      assertSubmissionApproved(submission, 'downloading the CSV');
      const { fullCsv } = formatSubmissionCsv(submission);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="markmate-${submission.id}.csv"`);
      res.send(fullCsv);
    })
  );

  router.patch(
    '/submissions/:id',
    asyncHandler(async (req, res) => {
      const submission = assertFound(await store.getSubmission(req.params.id), 'Submission');
      const rubric = assertFound(
        await store.getRubric(submission.rubric_id),
        'Associated rubric'
      );

      applyTeacherReview(submission, rubric, {
        teacherFinal: req.body?.teacher_final,
        approve: Boolean(req.body?.approve),
      });

      await store.saveSubmission(submission);
      res.json({ submission });
    })
  );

  router.post(
    '/submissions/:id/export',
    asyncHandler(async (req, res) => {
      const submission = assertFound(await store.getSubmission(req.params.id), 'Submission');
      const bearer = getBearerToken(req);

      const exportResult = await sheetsExporter.exportSubmissionToSheet(submission, {
        workspaceToken: bearer || req.body?.workspaceToken || '',
        spreadsheetId: req.body?.spreadsheetId || '',
      });
      submission.status = 'exported';
      submission.exported_at = new Date().toISOString();
      await store.saveSubmission(submission);

      res.json({ submission, exportResult });
    })
  );

  router.post(
    '/submissions/:id/push-classroom',
    asyncHandler(async (req, res) => {
      const submission = assertFound(await store.getSubmission(req.params.id), 'Submission');
      const bearer = getBearerToken(req);
      const { courseId, courseWorkId, studentSubmissionId, workspaceToken } = req.body || {};

      const classroomResult = await classroomExporter.pushGradeToClassroom({
        courseId: courseId || 'demo-course-10a',
        courseWorkId: courseWorkId || 'auto-create',
        studentSubmissionId,
        submission,
        overrideToken: bearer || workspaceToken || '',
      });

      res.json({ submission, classroomResult });
    })
  );

  return router;
}
