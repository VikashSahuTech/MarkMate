import { google } from 'googleapis';
import { config, extractSpreadsheetId } from '../config.js';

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

/**
 * Builds Google Auth client using either a signed-in Teacher OAuth2 token,
 * configured Workspace token, or Cloud Run / Service Account Application Default Credentials.
 */
export function buildGoogleWorkspaceAuth(scopes, overrideToken = '') {
  const token = overrideToken || config.workspaceAccessToken;
  if (token) {
    const oauth2Client = new google.auth.OAuth2();
    oauth2Client.setCredentials({ access_token: token });
    return oauth2Client;
  }
  return new google.auth.GoogleAuth({ scopes });
}

/**
 * Formats an approved submission into a flat row for Google Sheets.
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
    finalResult.student_identifier,
    submission.rubric_title,
    finalResult.total_score,
    finalResult.max_total_score,
    `${pct}%`,
    (finalResult.overall_weak_topics || []).join(', ') || 'None',
    questionSummary,
    submission.approved_at || new Date().toISOString(),
  ];
}

/**
 * Exports an approved submission to Google Sheets:
 * 1. If the teacher signed in via Google Popup (`workspaceToken`), appends to their `spreadsheetId`
 *    OR auto-creates a brand-new "MarkMate — Approved Student Grades" Sheet in their Google Drive!
 * 2. Otherwise uses the configured `GOOGLE_SHEETS_SPREADSHEET_ID` (via Cloud Run Service Account ADC,
 *    Apps Script Web App URL, or saved token).
 * 3. Falls back to CSV preview if running locally with no credentials configured.
 */
export async function exportSubmissionToSheet(
  submission,
  { workspaceToken = '', spreadsheetId = '' } = {}
) {
  if (submission.status !== 'approved' && submission.status !== 'exported') {
    throw new Error('Teacher approval is required before exporting to Google Sheets.');
  }

  const row = formatSubmissionRow(submission);
  const teacherToken = workspaceToken.trim();
  const effectiveToken = teacherToken || config.workspaceAccessToken;
  let targetSheetId = extractSpreadsheetId(spreadsheetId) || config.sheetsSpreadsheetId;

  // Support Apps Script Web App URL if configured
  if (!teacherToken && effectiveToken && effectiveToken.startsWith('https://script.google.com/')) {
    const res = await fetch(effectiveToken, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ row }),
    });
    if (!res.ok) {
      throw new Error(
        `Apps Script Web App returned HTTP ${res.status}. Make sure access is set to "Anyone".`
      );
    }
    return {
      mode: 'google-sheets',
      spreadsheetId: targetSheetId,
      spreadsheetUrl: targetSheetId
        ? `https://docs.google.com/spreadsheets/d/${targetSheetId}/edit`
        : '',
      updatedRange: 'Apps Script Web App (Sheet1)',
      row,
    };
  }

  if (effectiveToken && (effectiveToken.startsWith('AIza') || effectiveToken.startsWith('AQ.'))) {
    throw new Error(
      'Invalid Workspace credential: pasted a Gemini API key instead of a Google OAuth token.'
    );
  }

  const hasAdc = Boolean(process.env.GOOGLE_APPLICATION_CREDENTIALS || config.isCloudRun);

  // Local preview mode when neither a teacher token, server token, nor Sheet ID is configured
  if (!teacherToken && !targetSheetId) {
    return {
      mode: 'local-preview',
      message:
        'Sign in with Google (top-right) to auto-create a live Google Sheet, or configure GOOGLE_SHEETS_SPREADSHEET_ID.',
      row,
      csvHeader: SHEET_HEADERS.join(','),
      csvRow: row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','),
    };
  }

  if (!teacherToken && !effectiveToken && !hasAdc) {
    throw new Error(
      'Click "Sign in with Google" (top-right) to export in one click, or configure Cloud Run Service Account access.'
    );
  }

  const auth = buildGoogleWorkspaceAuth(
    ['https://www.googleapis.com/auth/spreadsheets'],
    teacherToken
  );
  const sheets = google.sheets({ version: 'v4', auth });

  // Helper to create a brand-new formatted Gradebook Sheet in the signed-in teacher's Drive
  async function createTeacherSheet() {
    const createRes = await sheets.spreadsheets.create({
      requestBody: {
        properties: {
          title: `MarkMate — Approved Student Grades (${new Date().toLocaleDateString('en-IN')})`,
        },
        sheets: [
          {
            properties: { title: 'Sheet1', gridProperties: { frozenRowCount: 1 } },
            data: [
              {
                startRow: 0,
                startColumn: 0,
                rowData: [
                  {
                    values: SHEET_HEADERS.map((h) => ({
                      userEnteredValue: { stringValue: h },
                      userEnteredFormat: { textFormat: { bold: true } },
                    })),
                  },
                ],
              },
            ],
          },
        ],
      },
    });
    return createRes.data.spreadsheetId;
  }

  let createdNewSheet = false;
  try {
    if (teacherToken && !extractSpreadsheetId(spreadsheetId)) {
      targetSheetId = await createTeacherSheet();
      createdNewSheet = true;
    }

    const response = await sheets.spreadsheets.values.append({
      spreadsheetId: targetSheetId,
      range: config.sheetsRange,
      valueInputOption: 'USER_ENTERED',
      requestBody: {
        values: [row],
      },
    });

    return {
      mode: 'google-sheets',
      createdNewSheet,
      spreadsheetId: targetSheetId,
      spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${targetSheetId}/edit`,
      updatedRange: response.data.updates?.updatedRange || config.sheetsRange,
      row,
    };
  } catch (err) {
    // If teacher had a stale sheet ID from another account, auto-create a fresh Sheet in their Drive!
    if (teacherToken && !createdNewSheet && (err.code === 403 || err.code === 404)) {
      try {
        targetSheetId = await createTeacherSheet();
        const retryRes = await sheets.spreadsheets.values.append({
          spreadsheetId: targetSheetId,
          range: config.sheetsRange,
          valueInputOption: 'USER_ENTERED',
          requestBody: { values: [row] },
        });
        return {
          mode: 'google-sheets',
          createdNewSheet: true,
          spreadsheetId: targetSheetId,
          spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${targetSheetId}/edit`,
          updatedRange: retryRes.data.updates?.updatedRange || config.sheetsRange,
          row,
        };
      } catch (innerErr) {
        throw new Error(
          'Google Sheets permission wasn\'t ticked during sign-in. Click "✓ Google Teacher Connected" (top-right) and tick the "Select all" checkbox on Google\'s permission screen.'
        );
      }
    }
    if (err.code === 403 || /caller does not have permission/i.test(err.message)) {
      throw new Error(
        teacherToken
          ? 'Google Sheets permission wasn\'t ticked during sign-in. Click "✓ Google Teacher Connected" (top-right) and tick the "Select all" checkbox on Google\'s permission screen.'
          : 'Share your default Google Sheet as Editor with 4948181971-compute@developer.gserviceaccount.com (or click "Sign in with Google" at top-right and tick "Select all").'
      );
    }
    throw err;
  }
}
