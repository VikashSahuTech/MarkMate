import dotenv from 'dotenv';
import fs from 'node:fs/promises';
import path from 'node:path';

dotenv.config();

// Default shared gradebook. Override with GOOGLE_SHEETS_SPREADSHEET_ID (set it to empty to disable).
export const DEFAULT_SPREADSHEET_ID = '1nejhGhOh4gwWPC8F8jzvkw7EhC-uHGn6wa35HQF7Al8';

export const DEFAULT_OAUTH_CLIENT_ID =
  '4948181971-r30koldrvhcmpc5suing6jsa8910tb7a.apps.googleusercontent.com';

export const GEMINI_KEY_HELP =
  'Bring your own Gemini API key: open Setup (top-right), paste your free key from https://aistudio.google.com/apikey, and try again.';

export const config = {
  port: Number(process.env.PORT || 8080),
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-4-hydrogen',
  googleOAuthClientId: process.env.GOOGLE_OAUTH_CLIENT_ID || DEFAULT_OAUTH_CLIENT_ID,
  firestoreProjectId: process.env.FIRESTORE_PROJECT_ID || '',
  sheetsSpreadsheetId: process.env.GOOGLE_SHEETS_SPREADSHEET_ID === undefined ||
  (process.env.GOOGLE_SHEETS_SPREADSHEET_ID === '' && process.env.K_SERVICE)
    ? DEFAULT_SPREADSHEET_ID
    : process.env.GOOGLE_SHEETS_SPREADSHEET_ID,
  sheetsRange: process.env.GOOGLE_SHEETS_RANGE || 'Sheet1!A:I',
  workspaceAccessToken: process.env.GOOGLE_WORKSPACE_ACCESS_TOKEN || '',
  classroomAccessToken: process.env.GOOGLE_CLASSROOM_ACCESS_TOKEN || '',
  isCloudRun: Boolean(process.env.K_SERVICE),
  dataDir: process.env.DATA_DIR || './data',
};

export function isGeminiConfigured() {
  return Boolean(
    config.geminiApiKey && config.geminiApiKey !== 'your_google_ai_studio_api_key_here'
  );
}

export function extractSpreadsheetId(input) {
  const trimmed = (input || '').trim();
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  return match ? match[1] : trimmed;
}

/**
 * Updates runtime config and persists non-empty settings to .env (when running locally).
 */
export async function updateRuntimeSettings(updates) {
  if (typeof updates.geminiApiKey === 'string' && updates.geminiApiKey.trim()) {
    config.geminiApiKey = updates.geminiApiKey.trim();
  }
  if (typeof updates.geminiModel === 'string' && updates.geminiModel.trim()) {
    config.geminiModel = updates.geminiModel.trim();
  }
  if (typeof updates.googleOAuthClientId === 'string') {
    config.googleOAuthClientId = updates.googleOAuthClientId.trim();
  }
  if (typeof updates.sheetsSpreadsheetId === 'string') {
    config.sheetsSpreadsheetId = extractSpreadsheetId(updates.sheetsSpreadsheetId);
  }
  if (typeof updates.sheetsRange === 'string' && updates.sheetsRange.trim()) {
    config.sheetsRange = updates.sheetsRange.trim();
  }
  if (typeof updates.workspaceAccessToken === 'string' && updates.workspaceAccessToken.trim()) {
    config.workspaceAccessToken = updates.workspaceAccessToken.trim();
  }
  if (typeof updates.classroomAccessToken === 'string' && updates.classroomAccessToken.trim()) {
    config.classroomAccessToken = updates.classroomAccessToken.trim();
  }

  if (!config.isCloudRun) {
    const envPath = path.resolve(process.cwd(), '.env');
    const lines = [
      `PORT=${config.port}`,
      `GEMINI_API_KEY=${config.geminiApiKey}`,
      `GEMINI_MODEL=${config.geminiModel}`,
      `GOOGLE_OAUTH_CLIENT_ID=${config.googleOAuthClientId}`,
      `FIRESTORE_PROJECT_ID=${config.firestoreProjectId}`,
      `GOOGLE_SHEETS_SPREADSHEET_ID=${config.sheetsSpreadsheetId}`,
      `GOOGLE_SHEETS_RANGE=${config.sheetsRange}`,
      `GOOGLE_WORKSPACE_ACCESS_TOKEN=${config.workspaceAccessToken}`,
      `GOOGLE_CLASSROOM_ACCESS_TOKEN=${config.classroomAccessToken}`,
    ];
    await fs.writeFile(envPath, `${lines.join('\n')}\n`, 'utf8');
  }
}
