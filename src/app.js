import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import {
  config,
  isGeminiConfigured as defaultIsGeminiConfigured,
  updateRuntimeSettings as defaultUpdateRuntimeSettings,
} from './config.js';
import { AppError } from './errors.js';
import { createStore } from './repositories/store.js';
import { createClassroomRouter } from './routes/classroom.js';
import { createRubricsRouter } from './routes/rubrics.js';
import { createSettingsRouter } from './routes/settings.js';
import { createSubmissionsRouter } from './routes/submissions.js';
import * as defaultClassroomExporter from './services/classroomExporter.js';
import * as defaultGrader from './services/geminiGrader.js';
import * as defaultSheetsExporter from './services/sheetsExporter.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');

/**
 * Composition root for the MarkMate Express application.
 * Accepts optional dependency overrides for clean unit and integration testing.
 */
export function createApp({
  store = createStore({
    firestoreProjectId: process.env.FIRESTORE_PROJECT_ID ?? config.firestoreProjectId,
    dataDir: process.env.DATA_DIR ?? config.dataDir,
  }),
  grader = defaultGrader,
  sheetsExporter = defaultSheetsExporter,
  classroomExporter = defaultClassroomExporter,
  appConfig = config,
  isGeminiConfigured = defaultIsGeminiConfigured,
  updateRuntimeSettings = defaultUpdateRuntimeSettings,
} = {}) {
  const app = express();

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-Gemini-Key');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });

  app.use(express.json({ limit: '15mb' }));
  app.use(express.static(PUBLIC_DIR, { extensions: ['html'] }));

  app.use(
    '/api',
    createSettingsRouter({ store, appConfig, isGeminiConfigured, updateRuntimeSettings })
  );
  app.use('/api/rubrics', createRubricsRouter({ store }));
  app.use('/api/classroom', createClassroomRouter({ classroomExporter }));
  app.use(
    '/api',
    createSubmissionsRouter({ store, grader, sheetsExporter, classroomExporter })
  );

  app.use((req, res) => {
    if (req.path.startsWith('/api/')) {
      return res.status(404).json({ error: 'Not found' });
    }
    res.status(404).sendFile(path.join(PUBLIC_DIR, '404.html'));
  });

  app.use((err, _req, res, _next) => {
    if (err instanceof AppError) {
      return res.status(err.statusCode).json({ error: err.message, code: err.code });
    }
    if (err?.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: 'Image file exceeds 12 MB limit.', code: 'FILE_TOO_LARGE' });
    }
    console.error('[MarkMate Error]', err);
    res.status(500).json({ error: err?.message || 'Internal server error' });
  });

  return app;
}
