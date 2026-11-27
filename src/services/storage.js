import fs from 'node:fs/promises';
import path from 'node:path';
import { Firestore } from '@google-cloud/firestore';
import { config } from '../config.js';
import { DEFAULT_RUBRICS } from '../schemas.js';

let firestoreClient = null;
if (config.firestoreProjectId) {
  firestoreClient = new Firestore({ projectId: config.firestoreProjectId });
}

const DB_FILE = path.resolve(config.dataDir, 'db.json');

async function ensureLocalDb() {
  await fs.mkdir(path.dirname(DB_FILE), { recursive: true });
  try {
    const raw = await fs.readFile(DB_FILE, 'utf8');
    return JSON.parse(raw);
  } catch {
    const initial = {
      rubrics: DEFAULT_RUBRICS,
      submissions: [],
    };
    await fs.writeFile(DB_FILE, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }
}

async function writeLocalDb(data) {
  await fs.mkdir(path.dirname(DB_FILE), { recursive: true });
  await fs.writeFile(DB_FILE, JSON.stringify(data, null, 2), 'utf8');
}

export function getStorageMode() {
  return firestoreClient ? 'firestore' : 'local-json';
}

export async function listRubrics() {
  if (firestoreClient) {
    const snap = await firestoreClient.collection('rubrics').get();
    if (snap.empty) {
      for (const rubric of DEFAULT_RUBRICS) {
        await firestoreClient.collection('rubrics').doc(rubric.id).set(rubric);
      }
      return DEFAULT_RUBRICS;
    }
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  }

  const db = await ensureLocalDb();
  return db.rubrics;
}

export async function getRubric(rubricId) {
  const rubrics = await listRubrics();
  return rubrics.find((r) => r.id === rubricId) || null;
}

export async function createRubric(rubric) {
  if (firestoreClient) {
    await firestoreClient.collection('rubrics').doc(rubric.id).set(rubric);
    return rubric;
  }

  const db = await ensureLocalDb();
  db.rubrics.push(rubric);
  await writeLocalDb(db);
  return rubric;
}

export async function saveSubmission(submission) {
  if (firestoreClient) {
    await firestoreClient.collection('submissions').doc(submission.id).set(submission);
    return submission;
  }

  const db = await ensureLocalDb();
  const idx = db.submissions.findIndex((s) => s.id === submission.id);
  if (idx >= 0) {
    db.submissions[idx] = submission;
  } else {
    db.submissions.unshift(submission);
  }
  await writeLocalDb(db);
  return submission;
}

export async function getSubmission(submissionId) {
  if (firestoreClient) {
    const doc = await firestoreClient.collection('submissions').doc(submissionId).get();
    return doc.exists ? { id: doc.id, ...doc.data() } : null;
  }

  const db = await ensureLocalDb();
  return db.submissions.find((s) => s.id === submissionId) || null;
}

export async function listSubmissions() {
  if (firestoreClient) {
    const snap = await firestoreClient
      .collection('submissions')
      .orderBy('created_at', 'desc')
      .limit(50)
      .get();
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  }

  const db = await ensureLocalDb();
  return db.submissions;
}
