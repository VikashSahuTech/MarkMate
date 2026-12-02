import { google } from 'googleapis';
import { config } from '../config.js';

/**
 * Builds a Google Auth client using an explicit OAuth2 token when provided,
 * falling back to configured workspace token or Application Default Credentials.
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
