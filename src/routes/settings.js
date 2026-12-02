import { Router } from 'express';
import { ForbiddenError } from '../errors.js';
import { asyncHandler, maskSecret } from '../http/utils.js';

export function createSettingsRouter({ store, appConfig, isGeminiConfigured, updateRuntimeSettings }) {
  const router = Router();

  function canModifyServerSettings(req) {
    if (!appConfig.isHostedEnv) return true;
    const provided = String(req.headers['x-admin-token'] || '');
    return Boolean(appConfig.adminSetupToken && provided === appConfig.adminSetupToken);
  }

  function buildStatusSnapshot() {
    const configured = isGeminiConfigured();
    return {
      geminiConfigured: configured,
      geminiKeyMasked: configured ? maskSecret(appConfig.geminiApiKey) : '',
      geminiModel: appConfig.geminiModel,
      googleOAuthClientId: appConfig.googleOAuthClientId,
      sheetsSpreadsheetId: appConfig.sheetsSpreadsheetId,
      sheetsRange: appConfig.sheetsRange,
      workspaceTokenConfigured: Boolean(appConfig.workspaceAccessToken),
      classroomTokenConfigured: Boolean(appConfig.classroomAccessToken),
      // The browser UI never holds the admin token, so it is editable from the UI only off-host.
      // Hosted deployments can still be changed via the API with an X-Admin-Token header.
      serverSettingsEditable: !appConfig.isHostedEnv,
    };
  }

  router.get('/health', (_req, res) => {
    const snap = buildStatusSnapshot();
    res.json({
      status: 'ok',
      service: 'MarkMate',
      geminiConfigured: snap.geminiConfigured,
      geminiKeyMasked: snap.geminiKeyMasked,
      geminiModel: snap.geminiModel,
      googleOAuthClientId: snap.googleOAuthClientId,
      storageMode: store.mode,
      sheetsConfigured: Boolean(appConfig.sheetsSpreadsheetId),
      workspaceTokenConfigured: snap.workspaceTokenConfigured,
      classroomTokenConfigured: snap.classroomTokenConfigured,
      serverSettingsEditable: snap.serverSettingsEditable,
    });
  });

  router.get('/settings', (_req, res) => {
    res.json(buildStatusSnapshot());
  });

  router.post(
    '/settings',
    asyncHandler(async (req, res) => {
      if (!canModifyServerSettings(req)) {
        throw new ForbiddenError(
          'Server settings cannot be modified publicly in hosted mode. Configure environment variables on your host instead.'
        );
      }
      await updateRuntimeSettings(req.body || {});
      res.json({ saved: true, ...buildStatusSnapshot() });
    })
  );

  return router;
}
