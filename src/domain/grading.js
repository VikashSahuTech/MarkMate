import crypto from 'node:crypto';
import { ApprovalRequiredError, ValidationError } from '../errors.js';

export const SHEET_HEADERS = [
  'Submission ID',
  'Student',
  'Rubric',
  'Total Score',
  'Max Score',
  'Percentage',
  'Weak Topics',
  'Question Breakdown',
  'Approved At',
];

const VALID_CONFIDENCE = new Set(['high', 'medium', 'low']);

/**
 * Validates and constructs a Rubric entity from user input.
 */
export function buildRubricEntity(input) {
  const { title, subject, language_hint, questions } = input || {};
  if (!title || !String(title).trim() || !Array.isArray(questions) || questions.length === 0) {
    throw new ValidationError('Title and at least one question are required.');
  }

  return {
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
}

/**
 * Clamps scores to rubric bounds [0, max_score] and guarantees uniform result shape.
 */
export function normalizeGradeResult(result, rubric) {
  const maxByQuestion = new Map(rubric.questions.map((q) => [q.question_id, q.max_score]));

  const questions = (result?.questions || []).map((q) => {
    const rubricMax = maxByQuestion.get(q.question_id) ?? q.max_score ?? 5;
    const boundedScore = Math.max(0, Math.min(rubricMax, Number(q.score) || 0));
    const confidence = VALID_CONFIDENCE.has(q.confidence) ? q.confidence : 'medium';

    return {
      question_id: q.question_id,
      transcribed_answer: q.transcribed_answer || '',
      quoted_evidence: Array.isArray(q.quoted_evidence) ? q.quoted_evidence : [],
      score: boundedScore,
      max_score: rubricMax,
      confidence,
      feedback: q.feedback || '',
      weak_topics: Array.isArray(q.weak_topics) ? q.weak_topics : [],
    };
  });

  const totalScore = questions.reduce((sum, q) => sum + q.score, 0);
  const maxTotalScore = questions.reduce((sum, q) => sum + q.max_score, 0);

  return {
    student_identifier: result?.student_identifier || 'Unknown Student',
    detected_languages: Array.isArray(result?.detected_languages)
      ? result.detected_languages
      : ['English'],
    questions,
    overall_weak_topics: Array.isArray(result?.overall_weak_topics)
      ? result.overall_weak_topics
      : [],
    overall_summary: result?.overall_summary || '',
    total_score: totalScore,
    max_total_score: maxTotalScore,
  };
}

/**
 * Counts how many questions were manually overridden by the teacher compared to AI draft.
 */
export function countTeacherEdits(aiDraft, teacherFinal) {
  let editsCount = 0;
  const draftById = new Map((aiDraft?.questions || []).map((q) => [q.question_id, q]));

  for (const qFinal of teacherFinal?.questions || []) {
    const qDraft = draftById.get(qFinal.question_id);
    if (qDraft && (qDraft.score !== qFinal.score || qDraft.feedback !== qFinal.feedback)) {
      editsCount += 1;
    }
  }
  return editsCount;
}

/**
 * Creates a new draft Submission entity from an AI grade result.
 */
export function createSubmissionEntity({ rubric, aiDraft, imageDataUrl = null }) {
  return {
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
}

/**
 * Applies teacher edits and optional approval to a Submission entity.
 */
export function applyTeacherReview(submission, rubric, { teacherFinal, approve = false }) {
  if (!teacherFinal) {
    throw new ValidationError('teacher_final payload is required.');
  }

  const normalizedFinal = normalizeGradeResult(teacherFinal, rubric);
  const editsCount = countTeacherEdits(submission.ai_draft, normalizedFinal);

  submission.teacher_final = normalizedFinal;
  submission.teacher_edits_count = editsCount;
  if (approve) {
    submission.status = 'approved';
    submission.approved_at = new Date().toISOString();
  }
  return submission;
}

/**
 * Enforces the teacher-in-control invariant before any external grade export.
 */
export function assertSubmissionApproved(submission, actionLabel) {
  if (submission.status !== 'approved' && submission.status !== 'exported') {
    throw new ApprovalRequiredError(actionLabel);
  }
}

/**
 * Neutralises spreadsheet formula injection: text starting with = + - @ (or tab/CR) is
 * prefixed with an apostrophe so Sheets/Excel treat it as plain text, not a live formula.
 */
export function sanitizeCell(value) {
  if (typeof value !== 'string') return value;
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

/**
 * Formats an approved submission into a flat row for Google Sheets / CSV export.
 */
export function formatSubmissionRow(submission) {
  const finalResult = submission.teacher_final || submission.ai_draft;
  const maxTotal = finalResult.max_total_score || 1;
  const pct = Math.round((finalResult.total_score / maxTotal) * 100);
  const questionSummary = finalResult.questions
    .map((q) => `${q.question_id}: ${q.score}/${q.max_score}`)
    .join(' | ');

  return [
    submission.id,
    sanitizeCell(finalResult.student_identifier),
    sanitizeCell(submission.rubric_title),
    finalResult.total_score,
    finalResult.max_total_score,
    `${pct}%`,
    sanitizeCell((finalResult.overall_weak_topics || []).join(', ') || 'None'),
    questionSummary,
    submission.approved_at || new Date().toISOString(),
  ];
}

export function formatSubmissionCsv(submission) {
  const row = formatSubmissionRow(submission);
  const csvHeader = SHEET_HEADERS.join(',');
  const csvRow = row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',');
  return { row, csvHeader, csvRow, fullCsv: `${csvHeader}\n${csvRow}\n` };
}
