import { google } from 'googleapis';
import { config } from '../config.js';
import { assertSubmissionApproved } from '../domain/grading.js';
import { WorkspaceAuthError } from '../errors.js';
import { buildGoogleWorkspaceAuth } from './googleAuth.js';

export const CLASSROOM_SCOPES = [
  'https://www.googleapis.com/auth/classroom.courses.readonly',
  'https://www.googleapis.com/auth/classroom.coursework.students',
  'https://www.googleapis.com/auth/classroom.announcements',
];

function getEffectiveClassroomToken(overrideToken = '') {
  return overrideToken || config.classroomAccessToken || config.workspaceAccessToken || '';
}

function hasClassroomAuth(overrideToken = '') {
  return Boolean(
    getEffectiveClassroomToken(overrideToken) || process.env.GOOGLE_APPLICATION_CREDENTIALS
  );
}

function createClassroomClient(overrideToken = '') {
  const token = getEffectiveClassroomToken(overrideToken);
  const auth = buildGoogleWorkspaceAuth(CLASSROOM_SCOPES, token);
  return google.classroom({ version: 'v1', auth });
}

async function createApiAssignment(classroom, courseId, submission, finalResult) {
  const rubricTitle = submission.rubric_title || 'MarkMate Handwritten Assessment';
  const cwRes = await classroom.courses.courseWork.create({
    courseId,
    requestBody: {
      title: `${rubricTitle} (MarkMate)`,
      description: `Graded with MarkMate (Teacher Approved).\nLatest Student: ${finalResult.student_identifier} — ${finalResult.total_score}/${finalResult.max_total_score}\nSummary: ${finalResult.overall_summary}`,
      workType: 'ASSIGNMENT',
      state: 'PUBLISHED',
      maxPoints: finalResult.max_total_score || 10,
    },
  });
  return {
    courseWorkId: cwRes.data.id,
    alternateLink: cwRes.data.alternateLink || '',
  };
}

async function findFirstStudentSubmissionId(classroom, courseId, courseWorkId) {
  const listRes = await classroom.courses.courseWork.studentSubmissions.list({
    courseId,
    courseWorkId,
    pageSize: 30,
  });
  return (listRes.data.studentSubmissions || [])[0]?.id || null;
}

async function patchDraftGrade(
  classroom,
  { courseId, courseWorkId, studentSubmissionId, finalResult, classroomLink }
) {
  const patchRes = await classroom.courses.courseWork.studentSubmissions.patch({
    courseId,
    courseWorkId,
    id: studentSubmissionId,
    updateMask: 'draftGrade',
    requestBody: { draftGrade: finalResult.total_score },
  });
  return {
    mode: 'google-classroom',
    action: 'draftGrade',
    courseId,
    courseWorkId,
    studentSubmissionId: patchRes.data.id,
    draftGrade: patchRes.data.draftGrade,
    maxPoints: finalResult.max_total_score,
    classroomLink: classroomLink || 'https://classroom.google.com',
  };
}

/**
 * Lists active Google Classroom courses for the signed-in teacher.
 */
export async function listClassroomCourses(overrideToken = '', classroomFactory) {
  if (!hasClassroomAuth(overrideToken)) {
    return {
      mode: 'demo-preview',
      courses: [
        { id: 'demo-course-10a', name: 'Class 10A — Science (Demo Preview)', section: 'Section A' },
      ],
    };
  }

  const classroom = classroomFactory ? classroomFactory() : createClassroomClient(overrideToken);
  try {
    const res = await classroom.courses.list({
      teacherId: 'me',
      courseStates: ['ACTIVE'],
      pageSize: 20,
    });
    return {
      mode: 'google-classroom',
      courses: (res.data.courses || []).map((c) => ({
        id: c.id,
        name: c.name,
        section: c.section || '',
        alternateLink: c.alternateLink || 'https://classroom.google.com',
      })),
    };
  } catch (err) {
    if (err.code === 403 || /Insufficient Permission/i.test(err.message)) {
      throw new WorkspaceAuthError(
        'Classroom permission was not granted during sign-in. Click "Sign in with Google (Teacher)" and tick Select all on Google\'s consent screen.'
      );
    }
    throw err;
  }
}

/**
 * Lists coursework assignments for a Google Classroom course, including an
 * auto-create option for API-owned assignments.
 */
export async function listClassroomCourseWork(courseId, overrideToken = '', classroomFactory) {
  if (!hasClassroomAuth(overrideToken) || courseId.startsWith('demo-')) {
    return {
      mode: 'demo-preview',
      courseWork: [
        { id: 'demo-cw-1', title: 'Unit Test 1 — Life Processes (Handwritten)', maxPoints: 10 },
      ],
    };
  }

  const classroom = classroomFactory ? classroomFactory() : createClassroomClient(overrideToken);
  let items = [];
  try {
    const res = await classroom.courses.courseWork.list({ courseId, pageSize: 25 });
    items = (res.data.courseWork || []).map((cw) => ({
      id: cw.id,
      title: cw.title,
      maxPoints: cw.maxPoints || 10,
      associatedWithDeveloper: Boolean(cw.associatedWithDeveloper),
    }));
  } catch {
    items = [];
  }

  const autoCreateOption = {
    id: 'auto-create',
    title: '+ Auto-Create "MarkMate Handwritten Exam" in Classroom',
    maxPoints: 10,
  };
  const hasDevOwned = items.some((i) => i.associatedWithDeveloper);
  return {
    mode: 'google-classroom',
    courseWork: hasDevOwned ? [...items, autoCreateOption] : [autoCreateOption, ...items],
  };
}

/**
 * Pushes an approved MarkMate result into Google Classroom:
 * auto-creates an API-owned assignment if needed, patches draftGrade when students
 * are enrolled, or posts an approved breakdown to the Course Stream otherwise.
 */
export async function pushGradeToClassroom({
  courseId,
  courseWorkId,
  studentSubmissionId,
  submission,
  overrideToken = '',
  classroomFactory,
}) {
  assertSubmissionApproved(submission, 'pushing grades to Google Classroom');

  const finalResult = submission.teacher_final || submission.ai_draft;

  if (!hasClassroomAuth(overrideToken) || courseId.startsWith('demo-')) {
    return {
      mode: 'demo-preview',
      message:
        'Click "Sign in with Google (Teacher)" (top-right) to push live to your own Google Classroom.',
      payload: {
        courseId,
        courseWorkId,
        student: finalResult.student_identifier,
        draftGrade: finalResult.total_score,
        maxPoints: finalResult.max_total_score,
        feedback: finalResult.overall_summary,
      },
    };
  }

  const classroom = classroomFactory ? classroomFactory() : createClassroomClient(overrideToken);
  let activeCourseWorkId = courseWorkId;
  let classroomLink = '';

  if (!activeCourseWorkId || activeCourseWorkId === 'auto-create') {
    const created = await createApiAssignment(classroom, courseId, submission, finalResult);
    activeCourseWorkId = created.courseWorkId;
    classroomLink = created.alternateLink;
  }

  const targetSubmissionId =
    studentSubmissionId ||
    (await findFirstStudentSubmissionId(classroom, courseId, activeCourseWorkId));

  if (targetSubmissionId) {
    try {
      return await patchDraftGrade(classroom, {
        courseId,
        courseWorkId: activeCourseWorkId,
        studentSubmissionId: targetSubmissionId,
        finalResult,
        classroomLink,
      });
    } catch (err) {
      // UI-created assignments reject API grade edits (@ProjectPermissionDenied); auto-create an API-owned one instead
      if (err.code === 403 && /ProjectPermissionDenied/i.test(err.message)) {
        const created = await createApiAssignment(classroom, courseId, submission, finalResult);
        activeCourseWorkId = created.courseWorkId;
        classroomLink = created.alternateLink;
        const retrySubmissionId = await findFirstStudentSubmissionId(
          classroom,
          courseId,
          activeCourseWorkId
        );
        if (retrySubmissionId) {
          return patchDraftGrade(classroom, {
            courseId,
            courseWorkId: activeCourseWorkId,
            studentSubmissionId: retrySubmissionId,
            finalResult,
            classroomLink,
          });
        }
      } else {
        throw err;
      }
    }
  }

  let streamLink = classroomLink || 'https://classroom.google.com';
  try {
    const qLines = finalResult.questions
      .map((q) => `• ${q.question_id}: ${q.score}/${q.max_score} — ${q.feedback}`)
      .join('\n');
    const annRes = await classroom.courses.announcements.create({
      courseId,
      requestBody: {
        text: `MarkMate Approved Result — ${finalResult.student_identifier}\nScore: ${finalResult.total_score} / ${finalResult.max_total_score}\nWeak Topics: ${(finalResult.overall_weak_topics || []).join(', ') || 'None'}\n\n${qLines}\n\nSummary: ${finalResult.overall_summary}`,
        state: 'PUBLISHED',
      },
    });
    streamLink = annRes.data.alternateLink || streamLink;
  } catch {
    // CourseWork assignment is already published in Classwork even without announcements permission
  }

  return {
    mode: 'google-classroom',
    action: 'coursework-and-stream',
    courseId,
    courseWorkId: activeCourseWorkId,
    draftGrade: finalResult.total_score,
    maxPoints: finalResult.max_total_score,
    classroomLink: streamLink,
    note: 'Assignment published in Classwork (and summary posted to Stream — enroll a student to also populate the Grades grid).',
  };
}
