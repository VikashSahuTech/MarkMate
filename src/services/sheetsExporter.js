import { google } from 'googleapis';
import { config } from '../config.js';

/**
 * Builds Google Auth client using either a pasted OAuth2 Access Token
 * (quickest for Workspace APIs in sprints) or Application Default Credentials.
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
 * Exports an approved submission to Google Sheets if configured,
 * otherwise returns a CSV + structured preview for local testing.
 */
export async function exportSubmissionToSheet(submission, { workspaceToken = '' } = {}) {
  if (submission.status !== 'approved' && submission.status !== 'exported') {
    throw new Error('Teacher approval is required before exporting to Google Sheets.');
  }

  const row = formatSubmissionRow(submission);

  if (!config.sheetsSpreadsheetId) {
    return {
      mode: 'local-preview',
      message:
        'GOOGLE_SHEETS_SPREADSHEET_ID not set. Generated export row & CSV preview locally.',
      row,
      csvHeader:
        'Submission ID,Student,Rubric,Total Score,Max Score,Percentage,Weak Topics,Question Breakdown,Approved At',
      csvRow: row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','),
    };
  }

  const token = workspaceToken || config.workspaceAccessToken;
  if (!token && !process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    throw new Error(
      'Google Sheets ID is set, but Google Workspace OAuth Access Token is missing. Open "API & Workspace Keys" and paste your ya29... token from OAuth 2.0 Playground (or a Google Apps Script Web App URL).'
    );
  }

  // Support zero-expiry Google Apps Script Web App URL pasted into the Workspace Token field
  if (token && token.startsWith('https://script.google.com/')) {
    const res = await fetch(token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ row }),
    });
    if (!res.ok) {
      throw new Error(`Apps Script Web App returned HTTP ${res.status}. Make sure access is set to "Anyone".`);
    }
    return {
      mode: 'google-sheets',
      spreadsheetId: config.sheetsSpreadsheetId,
      updatedRange: 'Apps Script Web App (Sheet1)',
      row,
    };
  }

  if (token && (token.startsWith('AIza') || token.startsWith('AQ.'))) {
    throw new Error(
      'Invalid Workspace credential: you pasted a Gemini API key (AIza.../AQ...) instead of a Google OAuth Access Token (starts with ya29...) or an Apps Script Web App URL (https://script.google.com/...).'
    );
  }

  const auth = buildGoogleWorkspaceAuth(
    ['https://www.googleapis.com/auth/spreadsheets'],
    workspaceToken
  );
  const sheets = google.sheets({ version: 'v4', auth });

  const response = await sheets.spreadsheets.values.append({
    spreadsheetId: config.sheetsSpreadsheetId,
    range: config.sheetsRange,
    valueInputOption: 'USER_ENTERED',
    requestBody: {
      values: [row],
    },
  });

  return {
    mode: 'google-sheets',
    spreadsheetId: config.sheetsSpreadsheetId,
    updatedRange: response.data.updates?.updatedRange || config.sheetsRange,
    row,
  };
}
