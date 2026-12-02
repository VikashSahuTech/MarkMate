import { google } from 'googleapis';
import { config, extractSpreadsheetId } from '../config.js';
import {
  assertSubmissionApproved,
  formatSubmissionCsv,
  formatSubmissionRow,
  SHEET_HEADERS,
} from '../domain/grading.js';
import { WorkspaceAuthError } from '../errors.js';
import { buildGoogleWorkspaceAuth } from './googleAuth.js';

export { formatSubmissionRow, SHEET_HEADERS };

const SHEETS_CONSENT_HINT =
  'Google Sheets permission wasn\'t ticked during sign-in. Click "✓ Google Teacher Connected" (top-right) and tick the "Select all" checkbox on Google\'s permission screen.';

async function exportViaAppsScript(webhookUrl, row, targetSheetId) {
  const res = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ row }),
  });
  if (!res.ok) {
    throw new WorkspaceAuthError(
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

async function createTeacherSheet(sheets) {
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

async function appendAndFormatResult(sheets, spreadsheetId, row, createdNewSheet) {
  const response = await sheets.spreadsheets.values.append({
    spreadsheetId,
    range: config.sheetsRange,
    valueInputOption: 'USER_ENTERED',
    requestBody: { values: [row] },
  });

  return {
    mode: 'google-sheets',
    createdNewSheet,
    spreadsheetId,
    spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
    updatedRange: response.data.updates?.updatedRange || config.sheetsRange,
    row,
  };
}

/**
 * Exports an approved submission to Google Sheets across supported strategies:
 * Apps Script webhook, Teacher OAuth (auto-creating a Sheet if none provided),
 * Cloud Run Service Account ADC, or local CSV preview.
 */
export async function exportSubmissionToSheet(
  submission,
  { workspaceToken = '', spreadsheetId = '', sheetsFactory } = {}
) {
  assertSubmissionApproved(submission, 'exporting to Google Sheets');

  const teacherToken = workspaceToken.trim();
  const effectiveToken = teacherToken || config.workspaceAccessToken;
  let targetSheetId = extractSpreadsheetId(spreadsheetId) || config.sheetsSpreadsheetId;
  const { row, csvHeader, csvRow } = formatSubmissionCsv(submission);

  if (!teacherToken && effectiveToken?.startsWith('https://script.google.com/')) {
    return exportViaAppsScript(effectiveToken, row, targetSheetId);
  }

  if (effectiveToken && (effectiveToken.startsWith('AIza') || effectiveToken.startsWith('AQ.'))) {
    throw new WorkspaceAuthError(
      'Invalid Workspace credential: pasted a Gemini API key instead of a Google OAuth token.'
    );
  }

  const hasAdc = Boolean(process.env.GOOGLE_APPLICATION_CREDENTIALS || config.isCloudRun);

  if (!teacherToken && !targetSheetId) {
    return {
      mode: 'local-preview',
      message:
        'Sign in with Google (top-right) to auto-create a live Google Sheet, or configure GOOGLE_SHEETS_SPREADSHEET_ID.',
      row,
      csvHeader,
      csvRow,
    };
  }

  if (!teacherToken && !effectiveToken && !hasAdc) {
    throw new WorkspaceAuthError(
      'Click "Sign in with Google" (top-right) to export in one click, or configure Cloud Run Service Account access.'
    );
  }

  const sheets = sheetsFactory
    ? sheetsFactory()
    : google.sheets({
        version: 'v4',
        auth: buildGoogleWorkspaceAuth(['https://www.googleapis.com/auth/spreadsheets'], teacherToken),
      });

  let createdNewSheet = false;
  try {
    if (teacherToken && !extractSpreadsheetId(spreadsheetId)) {
      targetSheetId = await createTeacherSheet(sheets);
      createdNewSheet = true;
    }
    return await appendAndFormatResult(sheets, targetSheetId, row, createdNewSheet);
  } catch (err) {
    // Recover from a stale spreadsheetId cached from another Google account by creating one in the active Drive
    if (teacherToken && !createdNewSheet && (err.code === 403 || err.code === 404)) {
      try {
        const freshSheetId = await createTeacherSheet(sheets);
        return await appendAndFormatResult(sheets, freshSheetId, row, true);
      } catch {
        throw new WorkspaceAuthError(SHEETS_CONSENT_HINT);
      }
    }
    if (err.code === 403 || /caller does not have permission/i.test(err.message)) {
      throw new WorkspaceAuthError(
        teacherToken
          ? SHEETS_CONSENT_HINT
          : 'Share your default Google Sheet as Editor with your Cloud Run service account, or click "Sign in with Google" at top-right.'
      );
    }
    throw err;
  }
}
