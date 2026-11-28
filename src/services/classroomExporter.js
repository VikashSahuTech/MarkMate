import { google } from 'googleapis';
import { config } from '../config.js';
import { buildGoogleWorkspaceAuth } from './sheetsExporter.js';

const CLASSROOM_SCOPES = [
  'https://www.googleapis.com/auth/classroom.courses.readonly',
  'https://www.googleapis.com/auth/classroom.coursework.students',
];

function hasWorkspaceAuth() {
  return Boolean(config.workspaceAccessToken || process.env.GOOGLE_APPLICATION_CREDENTIALS);
}

/**
 * Lists active Google Classroom courses for the signed-in teacher.
 * Falls back to demo courses if Workspace OAuth/ADC is not yet configured.
 */
export async function listClassroomCourses(overrideToken = '') {
  if (!overrideToken && !hasWorkspaceAuth()) {
    return {
      mode: 'demo-preview',
      courses: [
        { id: 'demo-course-10a', name: 'Class 10A — Science (Demo)', section: 'Section A' },
        { id: 'demo-course-9b', name: 'Class 9B — Social Science (Demo)', section: 'Section B' },
      ],
    };
  }

  try {
    const auth = buildGoogleWorkspaceAuth(CLASSROOM_SCOPES, overrideToken);
    const classroom = google.classroom({ version: 'v1', auth });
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
      })),
    };
  } catch (err) {
    if (err.code === 403 || /Insufficient Permission/i.test(err.message)) {
      return {
        mode: 'demo-preview',
        courses: [
          { id: 'demo-course-10a', name: 'Class 10A — Science (Classroom Stretch)', section: 'Section A' },
          { id: 'demo-course-9b', name: 'Class 9B — Social Science (Classroom Stretch)', section: 'Section B' },
        ],
      };
    }
    throw err;
  }
}

/**
 * Lists coursework assignments for a Google Classroom course.
 */
export async function listClassroomCourseWork(courseId, overrideToken = '') {
  if (!overrideToken && !hasWorkspaceAuth()) {
    return {
      mode: 'demo-preview',
      courseWork: [
        { id: 'demo-cw-1', title: 'Unit Test 1 — Life Processes (Handwritten)', maxPoints: 10 },
        { id: 'demo-cw-2', title: 'Formative Quiz — Water Resources', maxPoints: 6 },
      ],
    };
  }

  try {
    const auth = buildGoogleWorkspaceAuth(CLASSROOM_SCOPES, overrideToken);
    const classroom = google.classroom({ version: 'v1', auth });
    const res = await classroom.courses.courseWork.list({
      courseId,
      pageSize: 25,
    });

    return {
      mode: 'google-classroom',
      courseWork: (res.data.courseWork || []).map((cw) => ({
        id: cw.id,
        title: cw.title,
        maxPoints: cw.maxPoints || 100,
      })),
    };
  } catch (err) {
    if (err.code === 403 || err.code === 404 || /Insufficient Permission/i.test(err.message)) {
      return {
        mode: 'demo-preview',
        courseWork: [
          { id: 'demo-cw-1', title: 'Unit Test 1 — Life Processes (Handwritten)', maxPoints: 10 },
          { id: 'demo-cw-2', title: 'Formative Quiz — Water Resources', maxPoints: 6 },
        ],
      };
    }
    throw err;
  }
}

/**
 * Pushes an approved MarkMate grade as a Classroom draftGrade (teacher still reviews/returns in Classroom).
 */
export async function pushGradeToClassroom({
  courseId,
  courseWorkId,
  studentSubmissionId,
  submission,
  overrideToken = '',
}) {
  if (submission.status !== 'approved' && submission.status !== 'exported') {
    throw new Error('Teacher approval is required before pushing grades to Google Classroom.');
  }

  const finalResult = submission.teacher_final || submission.ai_draft;

  if (!overrideToken && !hasWorkspaceAuth()) {
    return {
      mode: 'demo-preview',
      message:
        'Google Workspace token not configured. Previewing Classroom grade payload (add token in Settings to push live).',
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

  try {
    const auth = buildGoogleWorkspaceAuth(CLASSROOM_SCOPES, overrideToken);
    const classroom = google.classroom({ version: 'v1', auth });

    let targetSubmissionId = studentSubmissionId;
    if (!targetSubmissionId) {
      const listRes = await classroom.courses.courseWork.studentSubmissions.list({
        courseId,
        courseWorkId,
        pageSize: 30,
      });
      const first = (listRes.data.studentSubmissions || [])[0];
      if (!first) {
        throw new Error('No student submissions found in this Google Classroom assignment.');
      }
      targetSubmissionId = first.id;
    }

    const patchRes = await classroom.courses.courseWork.studentSubmissions.patch({
      courseId,
      courseWorkId,
      id: targetSubmissionId,
      updateMask: 'draftGrade',
      requestBody: {
        draftGrade: finalResult.total_score,
      },
    });

    return {
      mode: 'google-classroom',
      courseId,
      courseWorkId,
      studentSubmissionId: patchRes.data.id,
      draftGrade: patchRes.data.draftGrade,
    };
  } catch (err) {
    if (err.code === 403 || err.code === 404 || /Insufficient Permission/i.test(err.message)) {
      return {
        mode: 'demo-preview',
        message: 'Prepared Google Classroom draftGrade payload (ready to post to Classroom):',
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
    throw err;
  }
}
