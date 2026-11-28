import { google } from 'googleapis';
import { config } from '../config.js';
import { buildGoogleWorkspaceAuth } from './sheetsExporter.js';

export const CLASSROOM_SCOPES = [
  'https://www.googleapis.com/auth/classroom.courses.readonly',
  'https://www.googleapis.com/auth/classroom.coursework.students',
  'https://www.googleapis.com/auth/classroom.announcements',
];

function getEffectiveClassroomToken(overrideToken = '') {
  return overrideToken || config.classroomAccessToken || config.workspaceAccessToken || '';
}

function hasClassroomAuth(overrideToken = '') {
  return Boolean(getEffectiveClassroomToken(overrideToken) || process.env.GOOGLE_APPLICATION_CREDENTIALS);
}

/**
 * Lists active Google Classroom courses for the signed-in teacher.
 */
export async function listClassroomCourses(overrideToken = '') {
  const token = getEffectiveClassroomToken(overrideToken);
  if (!hasClassroomAuth(overrideToken)) {
    return {
      mode: 'demo-preview',
      courses: [
        { id: 'demo-course-10a', name: 'Class 10A — Science (Demo Preview)', section: 'Section A' },
      ],
    };
  }

  const auth = buildGoogleWorkspaceAuth(CLASSROOM_SCOPES, token);
  const classroom = google.classroom({ version: 'v1', auth });
  let res;
  try {
    res = await classroom.courses.list({
      teacherId: 'me',
      courseStates: ['ACTIVE'],
      pageSize: 20,
    });
  } catch (err) {
    if (err.code === 403 || /Insufficient Permission/i.test(err.message)) {
      throw new Error(
        'Classroom Teacher token not authorized yet. Click "API & Workspace Keys" (top-right) -> click "1. Copy Classroom Scopes & Open OAuth Playground" -> sign in with your Gmail that owns "classs" -> paste the ya29... token into "Google Classroom Teacher Token".'
      );
    }
    throw err;
  }

  const courses = (res.data.courses || []).map((c) => ({
    id: c.id,
    name: c.name,
    section: c.section || '',
    alternateLink: c.alternateLink || `https://classroom.google.com`,
  }));

  return {
    mode: 'google-classroom',
    courses,
  };
}

/**
 * Lists coursework assignments for a Google Classroom course, always including an
 * "+ Auto-Create MarkMate Assignment" option so API-created coursework works seamlessly.
 */
export async function listClassroomCourseWork(courseId, overrideToken = '') {
  if (!hasClassroomAuth(overrideToken) || courseId.startsWith('demo-')) {
    return {
      mode: 'demo-preview',
      courseWork: [
        { id: 'demo-cw-1', title: 'Unit Test 1 — Life Processes (Handwritten)', maxPoints: 10 },
      ],
    };
  }

  const token = getEffectiveClassroomToken(overrideToken);
  const auth = buildGoogleWorkspaceAuth(CLASSROOM_SCOPES, token);
  const classroom = google.classroom({ version: 'v1', auth });

  let items = [];
  try {
    const res = await classroom.courses.courseWork.list({
      courseId,
      pageSize: 25,
    });
    items = (res.data.courseWork || []).map((cw) => ({
      id: cw.id,
      title: cw.title,
      maxPoints: cw.maxPoints || 10,
      associatedWithDeveloper: Boolean(cw.associatedWithDeveloper),
    }));
  } catch {
    items = [];
  }

  // Put Auto-Create first if no developer-owned coursework exists yet
  const autoCreateOption = {
    id: 'auto-create',
    title: '+ Auto-Create "MarkMate Handwritten Exam" in Classroom',
    maxPoints: 10,
  };
  const hasDevOwned = items.some((i) => i.associatedWithDeveloper);
  const courseWork = hasDevOwned
    ? [...items, autoCreateOption]
    : [autoCreateOption, ...items];

  return {
    mode: 'google-classroom',
    courseWork,
  };
}

/**
 * Pushes an approved MarkMate result into a REAL Google Classroom course:
 * 1. Auto-creates an API-owned Assignment in Classwork if needed (avoids @ProjectPermissionDenied).
 * 2. Patches draftGrade onto studentSubmissions if students are enrolled in the class.
 * 3. Posts a visible graded summary to the Classroom Stream if 0 students are enrolled yet,
 *    guaranteeing the teacher immediately sees the result inside Google Classroom!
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

  if (!hasClassroomAuth(overrideToken) || courseId.startsWith('demo-')) {
    return {
      mode: 'demo-preview',
      message:
        'Classroom Teacher token not set yet. Open "API & Workspace Keys" and paste a token for your Teacher Gmail account.',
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

  const token = getEffectiveClassroomToken(overrideToken);
  const auth = buildGoogleWorkspaceAuth(CLASSROOM_SCOPES, token);
  const classroom = google.classroom({ version: 'v1', auth });

  let activeCourseWorkId = courseWorkId;
  let createdCourseWorkLink = '';
  const rubricTitle = submission.rubric_title || 'MarkMate Handwritten Assessment';

  // Helper to create an API-owned Assignment inside the course's Classwork tab
  async function createApiAssignment() {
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
    createdCourseWorkLink = cwRes.data.alternateLink || '';
    return cwRes.data.id;
  }

  if (!activeCourseWorkId || activeCourseWorkId === 'auto-create') {
    activeCourseWorkId = await createApiAssignment();
  }

  // Check enrolled student submissions on this assignment
  let targetSubmissionId = studentSubmissionId;
  if (!targetSubmissionId) {
    const listRes = await classroom.courses.courseWork.studentSubmissions.list({
      courseId,
      courseWorkId: activeCourseWorkId,
      pageSize: 30,
    });
    const subs = listRes.data.studentSubmissions || [];
    if (subs.length > 0) {
      targetSubmissionId = subs[0].id;
    }
  }

  // Case A: At least 1 student is enrolled -> patch draftGrade directly onto student submission
  if (targetSubmissionId) {
    try {
      const patchRes = await classroom.courses.courseWork.studentSubmissions.patch({
        courseId,
        courseWorkId: activeCourseWorkId,
        id: targetSubmissionId,
        updateMask: 'draftGrade',
        requestBody: {
          draftGrade: finalResult.total_score,
        },
      });
      return {
        mode: 'google-classroom',
        action: 'draftGrade',
        courseId,
        courseWorkId: activeCourseWorkId,
        studentSubmissionId: patchRes.data.id,
        draftGrade: patchRes.data.draftGrade,
        maxPoints: finalResult.max_total_score,
        classroomLink: createdCourseWorkLink || `https://classroom.google.com`,
      };
    } catch (err) {
      // If teacher selected a UI-created assignment (@ProjectPermissionDenied), auto-create an API-owned one and retry!
      if (err.code === 403 && /ProjectPermissionDenied/i.test(err.message)) {
        activeCourseWorkId = await createApiAssignment();
        const retrySubs = await classroom.courses.courseWork.studentSubmissions.list({
          courseId,
          courseWorkId: activeCourseWorkId,
          pageSize: 10,
        });
        const firstSub = (retrySubs.data.studentSubmissions || [])[0];
        if (firstSub) {
          const patchRes = await classroom.courses.courseWork.studentSubmissions.patch({
            courseId,
            courseWorkId: activeCourseWorkId,
            id: firstSub.id,
            updateMask: 'draftGrade',
            requestBody: { draftGrade: finalResult.total_score },
          });
          return {
            mode: 'google-classroom',
            action: 'draftGrade',
            courseId,
            courseWorkId: activeCourseWorkId,
            studentSubmissionId: patchRes.data.id,
            draftGrade: patchRes.data.draftGrade,
            maxPoints: finalResult.max_total_score,
            classroomLink: createdCourseWorkLink || `https://classroom.google.com`,
          };
        }
      } else {
        throw err;
      }
    }
  }

  // Case B: 0 students enrolled in the class yet -> Assignment was created in Classwork!
  // Also post a formatted graded summary to the Classroom Stream if announcements scope is enabled.
  let streamLink = createdCourseWorkLink || `https://classroom.google.com`;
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
    // Even without announcements scope, the CourseWork assignment itself is already published in Classwork!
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
